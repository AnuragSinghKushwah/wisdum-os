/**
 * Writes the Quora, Medium and short video formats with the AI provider that is configured, from a
 * made-up backtest note, and checks that each draft has its parts and stays within its platform's
 * limits. Skipped unless WISDUM_LIVE_FORMATS names the .env file to read the provider from:
 *
 *   WISDUM_LIVE_FORMATS=../wisdum-os/.env npx vitest run apps/api/src/container/draft-formats.live.test.ts
 *
 * It first asks the provider one tiny question, and stops with the models the key can use if the
 * configured model is gone. A REASONING_LLM_MODEL given on the command line wins over the file's, so
 * a model can be tried before .env is changed. Then it sends the made-up note to the provider, one
 * format at a time (one request per format, two with the source check), pausing between formats and
 * waiting longer before each new try when the provider refuses, is overloaded or does not answer.
 * It saves each draft in tmp/live-formats/ so a person can judge it. A draft already saved there is
 * kept and checked, not written again, so a rerun after a failure picks up where it stopped: delete
 * a draft's file to have it written again. A run on a free key can take 10 to 30 minutes.
 *
 * Prompts cannot be judged by a stub model; this is the check that they work on a real one.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DraftWriter } from '@wisdum/application';
import type { SourceExcerpt, SourceMaterialLoader } from '@wisdum/application';
import type { TenantId } from '@wisdum/types';
import { checkAiProvider } from './ai-check.js';
import { createLlmCompletionPort } from './llm-completion-adapter.js';
import { createLlmProvider } from './modules/core-module.js';

const envFile = process.env['WISDUM_LIVE_FORMATS'];
if (envFile !== undefined && envFile.length > 0) loadEnvFile(resolve(envFile));

/**
 * Every request sent to the provider, with how long its answer took and what it was, so a slow run
 * shows whether the time went on slow answers, refusals or requests that hung. Installed before the
 * provider is built, because the provider keeps the `fetch` it finds then. Only the host is logged:
 * keys travel in headers, never in the URL.
 */
const requestLog: string[] = [];
if (envFile !== undefined && envFile.length > 0) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const started = Date.now();
    const host = new URL(input instanceof Request ? input.url : String(input)).host;
    const took = (): string => `${String(Math.round((Date.now() - started) / 1000))}s`;
    const record = (line: string): void => {
      requestLog.push(line);
      progress(`  request to ${line}`);
    };
    try {
      const response = await realFetch(input, init);
      record(`${host}: answered ${String(response.status)} after ${took()}`);
      return response;
    } catch (error) {
      const cause = (error as { cause?: { code?: string; message?: string } }).cause;
      const detail = cause?.code ?? cause?.message ?? '';
      record(`${host}: failed after ${took()}: ${reasonOf(error)} ${detail}`.trim());
      throw error;
    }
  }) as typeof fetch;
}

const selection = envFile === undefined || envFile.length === 0 ? undefined : createLlmProvider();
if (envFile !== undefined && envFile.length > 0 && selection === undefined) {
  throw new Error(`No AI provider is configured in ${envFile}.`);
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const outputDir = resolve(repoRoot, 'tmp/live-formats');

/** Made up for this check; not anyone's real results. */
const EXAMPLE_NOTE: SourceExcerpt = {
  knowledgeId: 'example-note',
  title: 'breakout-backtest-notes.md',
  truncated: false,
  text: [
    'Backtest notes (example data). Rule: buy when a large-cap stock closes at a new 20-day high, sell',
    'at a 10-day low. Daily bars, 50 large-cap stocks, January 2018 to December 2024. Fees and',
    'slippage of 0.1% per side included.',
    '',
    'Result without a filter: 1,412 trades, 38% winners, average win 2.9%, average loss 1.4%,',
    'largest drop from a peak (max drawdown) 17%.',
    '',
    'With a volume filter (volume above 1.5 times its 20-day average on the breakout day): 611 trades,',
    '44% winners, max drawdown 11%. Fewer trades, but the losing streaks were shorter.',
    '',
    'Catch: the test period was mostly a rising market. In 2022, a flat year, the rule lost 6% even',
    'with the filter. I have not tested small caps or intraday bars. A backtest is not real money.',
  ].join('\n'),
};

const TENANT = 'live-check' as TenantId;

const FORMATS = ['quora_answer', 'medium_article', 'short_video'] as const;

/**
 * How long to wait before each new try when the provider refuses ("too many requests"), is overloaded
 * (a 5xx answer) or does not answer: a free key's limit resets within minutes, and a busy hosted model
 * frees up. Four tries after the first, 7.5 minutes at most.
 */
const RETRY_WAITS_MS = [30_000, 60_000, 120_000, 240_000];

/** A pause before each format after the first, so the next request does not land on a spent limit. */
const PAUSE_BETWEEN_FORMATS_MS = 20_000;

/** Slow replies, the pauses and every wait above, for all three formats. */
const LIVE_CHECK_TIMEOUT_MS = 60 * 60_000;

function worthRetrying(reason: string): boolean {
  // A 5xx answer is worded "503 status code" by NVIDIA and "error (503)" by Gemini.
  return /rate limited|Could not reach|timed out|high demand|\b5\d\d status code|\(5\d\d\)/i.test(
    reason,
  );
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function wait(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

/** Progress for the person watching: a run on a free key can take many minutes. */
function progress(line: string): void {
  process.stdout.write(`${new Date().toLocaleTimeString()} ${line}\n`);
}

async function withRetries(type: string, attempt: () => Promise<string>): Promise<string> {
  for (let tries = 0; ; tries += 1) {
    try {
      return await attempt();
    } catch (error) {
      const delay = RETRY_WAITS_MS[tries];
      if (delay === undefined || !worthRetrying(reasonOf(error))) throw error;
      progress(
        `${type}: ${reasonOf(error).slice(0, 90)}. Trying again in ${String(delay / 1000)}s.`,
      );
      await wait(delay);
    }
  }
}

function frontmatterValue(draft: string, key: string): string | undefined {
  const value = new RegExp(`^${key}\\s*:\\s*(.*)$`, 'm').exec(draft)?.[1]?.trim();
  return value?.replace(/^["']|["']$/g, '');
}

function tagCount(draft: string): number {
  const inline = frontmatterValue(draft, 'tags');
  if (inline !== undefined && inline.length > 0) {
    return inline
      .replace(/^\[|\]$/g, '')
      .split(',')
      .filter((tag) => tag.trim().length > 0).length;
  }
  const block = /^tags\s*:\s*\n((?:\s*-\s.*\n?)*)/m.exec(draft)?.[1] ?? '';
  return block.split('\n').filter((line) => /^\s*-\s/.test(line)).length;
}

function sectionOf(draft: string, heading: string): string {
  const after = draft.split(new RegExp(`^#{1,6}[ \\t]*${heading}[ \\t]*:?[ \\t]*$`, 'im'))[1] ?? '';
  return (after.split(/^#{1,6}[ \t]/m)[0] ?? '').trim();
}

function captionOf(draft: string): string {
  return sectionOf(draft, 'instagram caption');
}

/** The words a person would say: the script's lines without their [0-2s] timings. */
function spokenWords(draft: string): number {
  return sectionOf(draft, 'script')
    .replace(/\[[^\]]*\]/g, ' ')
    .split(/\s+/)
    .filter((word) => /\w/.test(word)).length;
}

/** The words of the script's first line, the hook, which the prompt holds to 6. */
function hookWords(draft: string): number {
  const first = sectionOf(draft, 'script').split('\n')[0] ?? '';
  return first
    .replace(/\[[^\]]*\]/g, ' ')
    .split(/\s+/)
    .filter((word) => /\w/.test(word)).length;
}

/** Script lines that carry a label such as "On screen:", which a narrator would read out. */
function labelledScriptLines(draft: string): readonly string[] {
  return sectionOf(draft, 'script')
    .split('\n')
    .filter((line) => /^\s*(\[[^\]]*\]\s*)?on[ -]screen\s*:/i.test(line));
}

/** About 2.5 spoken words a second: the prompt asks for 75 or fewer, and this allows a little over. */
const MAX_SPOKEN_WORDS = 85;

describe.skipIf(selection === undefined)('the new draft formats on the configured model', () => {
  it(
    'writes a Quora answer, a Medium article and a short video that fit their platforms',
    async () => {
      if (selection === undefined) return;
      // A retired or misspelt model, or a refused key, fails every draft the same way: say so once, with
      // the models to pick from. A slow reply is not stopped here, as the app does not stop it either.
      const check = await checkAiProvider(selection);
      if (check.status === 'failed' && /REASONING_LLM_MODEL|credentials/.test(check.message)) {
        throw new Error(check.message);
      }
      const sources = {
        load: () => Promise.resolve([EXAMPLE_NOTE]),
      } as unknown as SourceMaterialLoader;
      // A review that fails (a refused request, say) saves the draft unchecked; the summary says so.
      let skippedReview: string | undefined;
      const writer = new DraftWriter(
        createLlmCompletionPort(selection.provider, selection.model, selection.name),
        sources,
        {
          reviewDrafts: process.env['WISDUM_DRAFT_REVIEW'] !== 'false',
          onReviewSkipped: (reason) => {
            skippedReview = reason;
          },
        },
      );

      // One format at a time, each saved as soon as it is written: a free-tier key refuses requests sent
      // all at once (429), and a refusal should not throw away the drafts already written.
      mkdirSync(outputDir, { recursive: true });
      const drafts: { type: string; body: string; note: string }[] = [];
      let wroteOne = false;
      for (const type of FORMATS) {
        const file = resolve(outputDir, `${type}.md`);
        if (existsSync(file)) {
          drafts.push({
            type,
            body: readFileSync(file, 'utf8').trimEnd(),
            note: 'kept from an earlier run',
          });
          progress(`${type}: kept the draft an earlier run saved.`);
          continue;
        }
        if (wroteOne) await wait(PAUSE_BETWEEN_FORMATS_MS);
        wroteOne = true;
        progress(`${type}: writing.`);
        const started = Date.now();
        skippedReview = undefined;
        const body = await withRetries(type, () =>
          writer.write({
            tenantId: TENANT,
            title: EXAMPLE_NOTE.title,
            rationale: 'Share what the backtest found, including its limits.',
            type,
            insightSummary: undefined,
            sourceKnowledgeIds: [EXAMPLE_NOTE.knowledgeId],
            instructions:
              'Education only: no buy or sell calls. Say that a backtest is not real money.',
          }),
        ).catch((error: unknown) => {
          const done = drafts.map((draft) => draft.type).join(', ') || 'none';
          throw new Error(`${type} failed (drafts already saved: ${done}). ${reasonOf(error)}`);
        });
        writeFileSync(file, `${body}\n`);
        const seconds = Math.round((Date.now() - started) / 1000);
        const review =
          skippedReview === undefined
            ? 'checked against the source'
            : `not checked against the source (${skippedReview})`;
        drafts.push({ type, body, note: `written in ${String(seconds)}s, ${review}` });
        progress(`${type}: saved, written in ${String(seconds)}s, ${review}.`);
      }

      const summary = [
        `Model: ${selection.name} ${selection.model}`,
        ...drafts.map(
          (draft) => `${draft.type}: ${String(draft.body.length)} characters, ${draft.note}`,
        ),
        `short_video script: ${String(spokenWords(drafts[2]?.body ?? ''))} spoken words (asked for 75 or fewer), hook ${String(hookWords(drafts[2]?.body ?? ''))} words (asked for 6 or fewer)`,
        `Drafts saved in ${outputDir}`,
        '',
        `Requests (${String(requestLog.length)}):`,
        ...requestLog.map((line) => `  ${line}`),
      ];
      writeFileSync(resolve(outputDir, 'summary.txt'), `${summary.join('\n')}\n`);
      process.stdout.write(`\n${summary.join('\n')}\n\n`);

      const [quora, medium, short] = drafts.map((draft) => draft.body);

      expect(quora).toMatch(/^\W*Question:/);
      expect(quora?.split(/\s+/).length).toBeGreaterThan(100);

      expect(frontmatterValue(medium ?? '', 'title')).toBeTruthy();
      expect(frontmatterValue(medium ?? '', 'subtitle')).toBeTruthy();
      expect(tagCount(medium ?? '')).toBeLessThanOrEqual(5);

      const youtubeTitle = frontmatterValue(short ?? '', 'youtube_title') ?? '';
      const caption = captionOf(short ?? '');
      const hashtags = (caption.split('\n').at(-1) ?? '')
        .split(/\s+/)
        .filter((w) => w.startsWith('#'));
      expect(youtubeTitle.length).toBeGreaterThan(0);
      expect(youtubeTitle.length).toBeLessThanOrEqual(100);
      expect(youtubeTitle).not.toMatch(/[<>]/);
      expect(short).toMatch(/^#{1,6}\s*Script/im);
      expect(spokenWords(short ?? '')).toBeLessThanOrEqual(MAX_SPOKEN_WORDS);
      expect(labelledScriptLines(short ?? '')).toEqual([]);
      expect(caption.length).toBeGreaterThan(0);
      expect(caption.length).toBeLessThanOrEqual(2200);
      expect(hashtags.length).toBeLessThanOrEqual(5);
    },
    LIVE_CHECK_TIMEOUT_MS,
  );
});
