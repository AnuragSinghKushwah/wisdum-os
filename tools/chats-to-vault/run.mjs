#!/usr/bin/env node
// Summarizes your AI chats (Claude Code, ChatGPT, Claude, Gemini) into notes in an Obsidian vault.
// See README.md in this folder. Build first: `npm run build`.

import Anthropic from '@anthropic-ai/sdk';
import {
  AnthropicLlmProvider,
  estimateInputTokens,
  TranscriptSummarizer,
  TYPICAL_SUMMARY_OUTPUT_TOKENS,
} from '@wisdum/platform-ai';
import {
  CHAT_SOURCE_LABELS,
  loadChatSyncState,
  planChatSync,
  readChatExportDirectory,
  readClaudeCodeSessions,
  readGeminiTakeoutDirectory,
  syncChatsToVault,
} from '@wisdum/platform-inputs';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { homedir, platform, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const DEFAULT_MODEL = 'claude-haiku-5-5';
const SOURCES = ['claude-code', 'chatgpt', 'claude', 'gemini'];

// Dollars per million tokens (input, output). From Anthropic's price list, checked 2026-11-03.
// Use --price-input and --price-output for any other model.
const PRICES_PER_MILLION = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-opus-5-5': { input: 4, output: 20 },
};

const USAGE = `Usage: node tools/chats-to-vault/run.mjs --vault <folder> [where your chats are] [options]

Where your chats are (give at least one):
  --claude-code <folder>   Claude Code sessions, normally ~/.claude/projects
  --chatgpt <folder>       Folder with ChatGPT export zips or conversations.json files
  --claude <folder>        Folder with claude.ai export zips or conversations.json files
  --gemini <folder>        Folder with Google Takeout zips or unzipped folders (Gemini Apps activity, JSON)

Options:
  --vault <folder>         Your Obsidian vault. Notes go in its Chats/ folder.
  --dry-run                Show counts and a rough cost. Sends nothing, writes nothing.
  --source <name>          Only this source (claude-code, chatgpt, claude, gemini). Can be repeated.
  --limit <n>              Do at most n chats this run, newest first.
  --since <YYYY-MM-DD>     Ignore chats last changed before this day.
  --model <id>             Model for the summaries. Default ${DEFAULT_MODEL}.
  --max-cost <dollars>     Stop starting new summaries once this much is spent.
  --settle-minutes <n>     Skip Claude Code chats changed in the last n minutes (still in use). Default 0.
  --regrow-threshold <n>   Summarize a chat again only after n or more new messages. Default 10.
  --min-messages <n>       Skip Claude Code sessions with fewer messages. Default 4.
  --price-input <usd>      Dollars per million input tokens, for a model not in the built-in list.
  --price-output <usd>     Dollars per million output tokens, same.
  --notify                 Show a Mac notification when a run has a problem.
  -h, --help               Show this text.

Credentials: set ANTHROPIC_API_KEY, or sign in once with \`ant auth login\`.`;

function fail(message) {
  console.error(message);
  process.exit(2);
}

function expandHome(path) {
  if (path === undefined) return undefined;
  return path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(1)) : resolve(path);
}

function readNumber(name, text, fallback) {
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0)
    fail(`--${name} needs a number of 0 or more, not "${text}".`);
  return value;
}

function readOptions() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        vault: { type: 'string' },
        'claude-code': { type: 'string' },
        chatgpt: { type: 'string' },
        claude: { type: 'string' },
        gemini: { type: 'string' },
        source: { type: 'string', multiple: true },
        'dry-run': { type: 'boolean' },
        limit: { type: 'string' },
        since: { type: 'string' },
        model: { type: 'string' },
        'max-cost': { type: 'string' },
        'settle-minutes': { type: 'string' },
        'regrow-threshold': { type: 'string' },
        'min-messages': { type: 'string' },
        'price-input': { type: 'string' },
        'price-output': { type: 'string' },
        notify: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
      strict: true,
    }));
  } catch (error) {
    fail(`${error.message}\n\n${USAGE}`);
  }
  if (values.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (values.vault === undefined) fail(`--vault is needed.\n\n${USAGE}`);
  const sources = values.source ?? [];
  for (const source of sources) {
    if (!SOURCES.includes(source))
      fail(`--source must be one of ${SOURCES.join(', ')}, not "${source}".`);
  }
  let since;
  if (values.since !== undefined) {
    since = new Date(`${values.since}T00:00:00`);
    if (Number.isNaN(since.getTime()))
      fail(`--since needs a date like 2026-12-01, not "${values.since}".`);
  }
  const options = {
    vault: expandHome(values.vault),
    claudeCode: expandHome(values['claude-code']),
    chatgpt: expandHome(values.chatgpt),
    claude: expandHome(values.claude),
    gemini: expandHome(values.gemini),
    sources,
    dryRun: values['dry-run'] === true,
    limit: values.limit === undefined ? undefined : readNumber('limit', values.limit, undefined),
    since,
    model: values.model ?? DEFAULT_MODEL,
    maxCost:
      values['max-cost'] === undefined
        ? undefined
        : readNumber('max-cost', values['max-cost'], undefined),
    settleMinutes: readNumber('settle-minutes', values['settle-minutes'], 0),
    regrowThreshold: readNumber('regrow-threshold', values['regrow-threshold'], 10),
    minMessages: readNumber('min-messages', values['min-messages'], 4),
    priceInput:
      values['price-input'] === undefined
        ? undefined
        : readNumber('price-input', values['price-input'], undefined),
    priceOutput:
      values['price-output'] === undefined
        ? undefined
        : readNumber('price-output', values['price-output'], undefined),
    notify: values.notify === true,
  };
  if (!options.claudeCode && !options.chatgpt && !options.claude && !options.gemini) {
    fail(
      `Tell me where your chats are: --claude-code, --chatgpt, --claude or --gemini.\n\n${USAGE}`,
    );
  }
  return options;
}

function priceFor(options) {
  const known = PRICES_PER_MILLION[options.model];
  const input = options.priceInput ?? known?.input;
  const output = options.priceOutput ?? known?.output;
  return input === undefined || output === undefined ? undefined : { input, output };
}

function costOf(price, inputTokens, outputTokens) {
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

function money(value) {
  return `$${value.toFixed(value < 1 ? 4 : 2)}`;
}

async function notify(options, message) {
  if (!options.notify || platform() !== 'darwin') return;
  try {
    await execFileAsync('osascript', [
      '-e',
      `display notification ${JSON.stringify(message)} with title "Chats to vault"`,
    ]);
  } catch {
    // A missing notification is not worth failing the run.
  }
}

async function isDirectory(path) {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

/** Opens every zip in a folder into the work folder. Returns the folders it made. */
async function unzipAll(directory, workRoot, patterns) {
  const made = [];
  for (const name of (await readdir(directory))
    .filter((entry) => entry.toLowerCase().endsWith('.zip'))
    .sort()) {
    const target = join(workRoot, `${made.length}-${name}`);
    try {
      await execFileAsync('unzip', ['-q', '-o', join(directory, name), ...patterns, '-d', target], {
        maxBuffer: 16 * 1024 * 1024,
      });
      made.push(target);
    } catch (error) {
      console.warn(`Could not open ${name}: ${String(error.message).split('\n')[0]}`);
    }
  }
  return made;
}

/** Reads every chat from every place the person pointed at. */
async function gather(options, workRoot) {
  const wants = (source) => options.sources.length === 0 || options.sources.includes(source);
  const transcripts = [];
  const notes = [];

  if (options.claudeCode !== undefined && wants('claude-code')) {
    if (!(await isDirectory(options.claudeCode))) {
      notes.push(`Claude Code folder not found: ${options.claudeCode}`);
    } else {
      const result = await readClaudeCodeSessions(options.claudeCode, {
        minMessages: options.minMessages,
        skipModifiedWithinMs: options.settleMinutes * 60_000,
      });
      transcripts.push(...result.transcripts);
      notes.push(
        `Claude Code: ${result.transcripts.length} chats read, ${result.skippedShort} too short, ${result.skippedActive} still in use` +
          (result.unreadableFiles.length > 0
            ? `, ${result.unreadableFiles.length} unreadable`
            : ''),
      );
    }
  }

  for (const source of ['chatgpt', 'claude']) {
    const directory = options[source];
    if (directory === undefined || !wants(source)) continue;
    if (!(await isDirectory(directory))) {
      notes.push(`${CHAT_SOURCE_LABELS[source]} folder not found: ${directory}`);
      continue;
    }
    const unzipped = await unzipAll(directory, workRoot, ['*.json']);
    const result = await readChatExportDirectory([directory, ...unzipped], { sources: [source] });
    transcripts.push(...result.transcripts);
    notes.push(
      `${CHAT_SOURCE_LABELS[source]}: ${result.transcripts.length} chats read` +
        (result.unreadableFiles.length > 0
          ? `, ${result.unreadableFiles.length} unreadable files`
          : ''),
    );
  }

  if (options.gemini !== undefined && wants('gemini')) {
    if (!(await isDirectory(options.gemini))) {
      notes.push(`Gemini folder not found: ${options.gemini}`);
    } else {
      const unzipped = await unzipAll(options.gemini, workRoot, ['*.json', '*.html']);
      const result = await readGeminiTakeoutDirectory([options.gemini, ...unzipped]);
      transcripts.push(...result.transcripts);
      notes.push(
        `Gemini: ${result.transcripts.length} chats read (grouped from prompts that were close in time)`,
      );
      if (result.unsupportedFiles.length > 0) {
        notes.push(
          `Gemini: ${result.unsupportedFiles.length} MyActivity.html file(s) are not supported yet. Export again as JSON in Google Takeout.`,
        );
      }
    }
  }

  const recent =
    options.since === undefined
      ? transcripts
      : transcripts.filter((transcript) => {
          const time = transcript.updatedAt ?? transcript.startedAt;
          return time === undefined || new Date(time) >= options.since;
        });
  return { transcripts: recent, notes };
}

function countsBySource(transcripts) {
  const counts = {};
  for (const transcript of transcripts)
    counts[transcript.source] = (counts[transcript.source] ?? 0) + 1;
  return SOURCES.filter((source) => counts[source] !== undefined)
    .map((source) => `${CHAT_SOURCE_LABELS[source]} ${counts[source]}`)
    .join(', ');
}

function summarizerInput(transcript) {
  return { ...transcript, sourceLabel: CHAT_SOURCE_LABELS[transcript.source] };
}

function printPlan(plan) {
  const { counts } = plan;
  console.log(
    `Already done: ${counts.unchanged}. New: ${counts.new}. Grew enough to redo: ${counts.update}. Grew a little, kept as is: ${counts['grew-a-little']}.`,
  );
}

async function dryRun(options, plan) {
  const todo = options.limit === undefined ? plan.todo : plan.todo.slice(0, options.limit);
  let inputTokens = 0;
  for (const transcript of todo) inputTokens += estimateInputTokens(summarizerInput(transcript));
  const outputTokens = todo.length * TYPICAL_SUMMARY_OUTPUT_TOKENS;
  console.log(`\nDry run. Nothing is sent and nothing is written.`);
  console.log(`Would summarize ${todo.length} chats (${countsBySource(todo) || 'none'}).`);
  console.log(
    `Rough size: ${Math.round(inputTokens / 1000)}k tokens in, ${Math.round(outputTokens / 1000)}k tokens out.`,
  );
  const price = priceFor(options);
  if (price === undefined) {
    console.log(
      `No price known for ${options.model}. Add --price-input and --price-output to see a cost.`,
    );
  } else {
    console.log(
      `Rough cost with ${options.model}: ${money(costOf(price, inputTokens, outputTokens))} (an estimate, not a bill).`,
    );
  }
}

function isFatal(error) {
  const status = error?.status;
  const message = String(error?.message ?? '');
  return (
    status === 401 ||
    status === 403 ||
    message.includes('credit balance') ||
    message.includes('Could not resolve authentication')
  );
}

async function summarizeAndWrite(options, plan, transcripts) {
  const price = priceFor(options);
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.log('No ANTHROPIC_API_KEY set. Using your `ant auth login` sign-in, if you have one.');
  }

  const sdk = new Anthropic({ maxRetries: 5 });
  const usesEffort = /^claude-(haiku|sonnet|opus|fable)-5/.test(options.model);
  // Thinking models spend output tokens on thinking. Low effort keeps summaries cheap and quick.
  const client = {
    messages: {
      create: (params) =>
        sdk.messages.create(usesEffort ? { ...params, output_config: { effort: 'low' } } : params),
    },
  };
  const inner = new AnthropicLlmProvider(client);
  const usage = { inputTokens: 0, outputTokens: 0 };
  const provider = {
    async complete(request) {
      const result = await inner.complete(request);
      usage.inputTokens += result.inputTokens;
      usage.outputTokens += result.outputTokens;
      return result;
    },
  };
  const summarizer = new TranscriptSummarizer({ provider, model: options.model });
  const spent = () =>
    price === undefined ? 0 : costOf(price, usage.inputTokens, usage.outputTokens);

  let interrupted = false;
  process.on('SIGINT', () => {
    if (interrupted) process.exit(130);
    interrupted = true;
    console.log('\nStopping after this chat. Press Ctrl+C again to quit at once.');
  });

  console.log(
    `\nSending chat text to Anthropic (${options.model}). Secrets are hidden first, but only on a best-effort basis.`,
  );
  const batchSize =
    options.limit === undefined ? plan.todo.length : Math.min(plan.todo.length, options.limit);
  console.log(`Summarizing up to ${batchSize} chats, newest first.\n`);

  const result = await syncChatsToVault({
    vaultRoot: options.vault,
    transcripts,
    regrowThreshold: options.regrowThreshold,
    limit: options.limit,
    maxCostUsd: options.maxCost,
    spentUsd: price === undefined ? undefined : spent,
    isFatalError: isFatal,
    shouldStop: () => interrupted,
    summarize: async (transcript) => {
      const outcome = await summarizer.summarize(summarizerInput(transcript));
      return { summary: outcome.summary, model: options.model };
    },
    onProgress: (event) => {
      const title = event.transcript.title.replace(/\s+/g, ' ').slice(0, 60);
      const label = CHAT_SOURCE_LABELS[event.transcript.source].padEnd(11);
      const status =
        event.outcome === 'written' ? 'ok' : `FAILED: ${String(event.error).slice(0, 120)}`;
      const total = price === undefined ? '' : `  (${money(event.costUsd)} so far)`;
      console.log(`[${event.index + 1}/${event.total}] ${label} ${title}  ${status}${total}`);
    },
  });
  return result;
}

async function main() {
  const options = readOptions();
  if (!(await isDirectory(options.vault)))
    fail(`The vault folder does not exist: ${options.vault}`);
  if (!(await isDirectory(join(options.vault, '.obsidian')))) {
    console.warn(
      `Warning: ${options.vault} has no .obsidian folder, so it may not be an Obsidian vault. Continuing.`,
    );
  }

  if (options.maxCost !== undefined && priceFor(options) === undefined) {
    fail(
      `--max-cost needs a price. ${options.model} is not in the built-in list: add --price-input and --price-output.`,
    );
  }

  const workRoot = await mkdtemp(join(tmpdir(), 'chats-to-vault-'));
  let exitCode = 0;
  try {
    const { transcripts, notes } = await gather(options, workRoot);
    for (const note of notes) console.log(note);
    console.log(
      `Found ${transcripts.length} chats${transcripts.length > 0 ? ` (${countsBySource(transcripts)})` : ''}.`,
    );

    const state = await loadChatSyncState(options.vault);
    const plan = planChatSync(transcripts, state, options.regrowThreshold);
    printPlan(plan);

    if (options.dryRun) {
      await dryRun(options, plan);
      return;
    }
    if (plan.todo.length === 0) {
      console.log('\n0 new chats. Nothing to do.');
      return;
    }

    const result = await summarizeAndWrite(options, plan, transcripts);
    console.log(`\nDone. ${result.written} notes written, ${result.failed.length} failed.`);
    if (priceFor(options) !== undefined) console.log(`Spent about ${money(result.costUsd)}.`);
    for (const failure of result.failed.slice(0, 5)) {
      console.log(`  - ${failure.title.slice(0, 60)}: ${failure.error.slice(0, 160)}`);
    }
    if (result.failed.length > 5) console.log(`  ... and ${result.failed.length - 5} more.`);

    const reasons = {
      limit: 'Stopped at your --limit.',
      'cost-cap': 'Stopped: the spending cap was reached.',
      'too-many-failures': 'Stopped: too many failures in a row.',
      'fatal-error':
        'Stopped: the sign-in or the account has a problem (check your key and credit).',
      interrupted: 'Stopped by you.',
    };
    if (result.stoppedReason !== undefined) {
      console.log(
        `${reasons[result.stoppedReason]} ${result.remaining} chats are still waiting. Run it again to continue.`,
      );
    }
    console.log(`\nOpen "${join(options.vault, 'Chats', 'Chats Index.md')}" in Obsidian.`);

    if (
      result.failed.length > 0 ||
      result.stoppedReason === 'fatal-error' ||
      result.stoppedReason === 'too-many-failures'
    ) {
      exitCode = 1;
      await notify(options, `${result.failed.length} chats could not be summarized. See the log.`);
    } else if (result.stoppedReason === 'cost-cap') {
      await notify(options, `Spending cap reached. ${result.remaining} chats are waiting.`);
    }
  } catch (error) {
    console.error(`Failed: ${error?.message ?? error}`);
    exitCode = 1;
    await notify(options, 'The chats run failed. See the log.');
  } finally {
    await rm(workRoot, { recursive: true, force: true });
  }
  process.exitCode = exitCode;
}

await main();
