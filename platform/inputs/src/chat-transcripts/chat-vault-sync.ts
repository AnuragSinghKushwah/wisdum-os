import { createHash } from 'node:crypto';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  CHATS_FOLDER,
  chatDate,
  chatNoteBaseName,
  chatNoteFolder,
  INDEX_NOTE_NAME,
  linkText,
  oneLineSummary,
  projectHubName,
  renderChatNote,
  sanitizeFileName,
} from './chat-note.js';
import type { ChatSummary } from './chat-note.js';
import { CHAT_SOURCE_LABELS } from './chat-transcript.js';
import type { ChatSource, ChatTranscript } from './chat-transcript.js';
import { shortHash } from './json-values.js';

/** What we remember about each chat that already has a note. */
export interface ChatStateEntry {
  readonly hash: string;
  readonly messageCount: number;
  /** Vault-relative, forward slashes, ends with .md. */
  readonly notePath: string;
  readonly title: string;
  readonly source: ChatSource;
  readonly project?: string;
  readonly date: string;
  readonly oneLine: string;
  readonly model: string;
  readonly summarizedAt: string;
}

export interface ChatSyncState {
  readonly version: 1;
  readonly chats: Record<string, ChatStateEntry>;
}

export type ChatSyncDecision = 'new' | 'update' | 'unchanged' | 'grew-a-little';

export const DEFAULT_REGROW_THRESHOLD = 10;
const DEFAULT_MAX_CONSECUTIVE_FAILURES = 5;
const STATE_FILE = `${CHATS_FOLDER}/.state.json`;

export function chatKey(transcript: ChatTranscript): string {
  return `${transcript.source}:${transcript.id}`;
}

export function transcriptHash(transcript: ChatTranscript): string {
  return createHash('sha256')
    .update(JSON.stringify(transcript.messages))
    .digest('hex')
    .slice(0, 32);
}

export function decideChatSync(
  entry: ChatStateEntry | undefined,
  transcript: ChatTranscript,
  regrowThreshold: number,
): ChatSyncDecision {
  if (entry === undefined) return 'new';
  if (entry.hash === transcriptHash(transcript)) return 'unchanged';
  return transcript.messages.length - entry.messageCount >= regrowThreshold
    ? 'update'
    : 'grew-a-little';
}

export interface ChatSyncPlan {
  /** Chats that need a (new) summary, newest first. */
  readonly todo: ChatTranscript[];
  readonly counts: Readonly<Record<ChatSyncDecision, number>>;
}

function recency(transcript: ChatTranscript): string {
  return transcript.updatedAt ?? transcript.startedAt ?? '';
}

export function planChatSync(
  transcripts: readonly ChatTranscript[],
  state: ChatSyncState,
  regrowThreshold = DEFAULT_REGROW_THRESHOLD,
): ChatSyncPlan {
  const counts: Record<ChatSyncDecision, number> = {
    new: 0,
    update: 0,
    unchanged: 0,
    'grew-a-little': 0,
  };
  const todo: ChatTranscript[] = [];
  for (const transcript of transcripts) {
    const decision = decideChatSync(state.chats[chatKey(transcript)], transcript, regrowThreshold);
    counts[decision] += 1;
    if (decision === 'new' || decision === 'update') todo.push(transcript);
  }
  todo.sort((a, b) => recency(b).localeCompare(recency(a)));
  return { todo, counts };
}

function emptyState(): ChatSyncState {
  return { version: 1, chats: {} };
}

export async function loadChatSyncState(vaultRoot: string): Promise<ChatSyncState> {
  try {
    const parsed: unknown = JSON.parse(await readFile(join(vaultRoot, STATE_FILE), 'utf-8'));
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      (parsed as { version?: unknown }).version === 1
    ) {
      return parsed as ChatSyncState;
    }
  } catch {
    // No state yet, or unreadable: start fresh. Existing notes are never overwritten blindly (see chooseNotePath).
  }
  return emptyState();
}

async function writeAtomic(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, content, 'utf-8');
  await rename(temporary, path);
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function chooseNotePath(
  vaultRoot: string,
  state: ChatSyncState,
  transcript: ChatTranscript,
): Promise<string> {
  const key = chatKey(transcript);
  const existing = state.chats[key];
  if (existing !== undefined) return existing.notePath;

  const folder = chatNoteFolder(transcript);
  const base = chatNoteBaseName(transcript);
  const taken = new Set(Object.values(state.chats).map((entry) => entry.notePath));
  const plain = `${folder}/${base}.md`;
  if (!taken.has(plain) && !(await fileExists(join(vaultRoot, plain)))) return plain;
  return `${folder}/${base} (${shortHash(key, 6)}).md`;
}

function withoutExtension(notePath: string): string {
  return notePath.replace(/\.md$/, '');
}

const SOURCE_ORDER: readonly ChatSource[] = ['claude-code', 'claude', 'chatgpt', 'gemini'];

function newestFirst(a: ChatStateEntry, b: ChatStateEntry): number {
  return b.date.localeCompare(a.date) || a.title.localeCompare(b.title);
}

function entryLine(entry: ChatStateEntry): string {
  return `- ${entry.date} · [[${withoutExtension(entry.notePath)}|${linkText(entry.title)}]] — ${entry.oneLine}`;
}

export function renderIndexNote(state: ChatSyncState): string {
  const entries = Object.values(state.chats);
  const lines = [
    '---',
    'tags:',
    '  - chat-index',
    '---',
    `# ${INDEX_NOTE_NAME}`,
    '',
    `${entries.length} summarized chats, newest first. This note is rewritten on every sync: do not edit it by hand.`,
    '',
  ];
  for (const source of SOURCE_ORDER) {
    const group = entries.filter((entry) => entry.source === source).sort(newestFirst);
    if (group.length === 0) continue;
    lines.push(`## ${CHAT_SOURCE_LABELS[source]} (${group.length})`, '');
    lines.push(...group.map(entryLine), '');
  }
  return lines.join('\n');
}

export function renderProjectHub(project: string, entries: readonly ChatStateEntry[]): string {
  return [
    '---',
    'tags:',
    '  - chat-index',
    `  - project/${sanitizeFileName(project)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}`,
    '---',
    `# ${linkText(project)} chats`,
    '',
    `Claude Code sessions in this project, newest first. Back to [[${INDEX_NOTE_NAME}]].`,
    '',
    ...[...entries].sort(newestFirst).map(entryLine),
    '',
  ].join('\n');
}

async function writeIndexNotes(vaultRoot: string, state: ChatSyncState): Promise<void> {
  await writeAtomic(join(vaultRoot, CHATS_FOLDER, `${INDEX_NOTE_NAME}.md`), renderIndexNote(state));
  const byProject = new Map<string, ChatStateEntry[]>();
  for (const entry of Object.values(state.chats)) {
    if (entry.source !== 'claude-code' || entry.project === undefined) continue;
    byProject.set(entry.project, [...(byProject.get(entry.project) ?? []), entry]);
  }
  for (const [project, entries] of byProject) {
    const hubPath = join(
      vaultRoot,
      CHATS_FOLDER,
      CHAT_SOURCE_LABELS['claude-code'],
      sanitizeFileName(project),
      `${projectHubName(project)}.md`,
    );
    await writeAtomic(hubPath, renderProjectHub(project, entries));
  }
}

export interface SummarizeOutcome {
  readonly summary: ChatSummary;
  readonly model: string;
  /** What this summary cost. Used for the spending cap. */
  readonly costUsd?: number;
}

export interface ChatSyncProgress {
  readonly index: number;
  readonly total: number;
  readonly transcript: ChatTranscript;
  readonly outcome: 'written' | 'failed';
  readonly costUsd: number;
  readonly error?: string;
}

export interface ChatSyncOptions {
  readonly vaultRoot: string;
  readonly transcripts: readonly ChatTranscript[];
  readonly summarize: (transcript: ChatTranscript) => Promise<SummarizeOutcome>;
  /** A chat that grew is summarized again only after this many new messages. Default 10. */
  readonly regrowThreshold?: number;
  /** Process at most this many chats (newest first). */
  readonly limit?: number;
  /** Stop starting new summaries once this much has been spent. */
  readonly maxCostUsd?: number;
  /**
   * Total spent so far, if the caller can measure it exactly (including attempts that failed).
   * Without it, the run adds up the `costUsd` of each summary that worked.
   */
  readonly spentUsd?: () => number;
  /** Stop after this many failures in a row. Default 5. */
  readonly maxConsecutiveFailures?: number;
  /** An error that makes every later call fail too (a bad key). Stops the run at once. */
  readonly isFatalError?: (error: unknown) => boolean;
  readonly onProgress?: (event: ChatSyncProgress) => void;
  /** Checked before each chat. Lets the caller stop cleanly, for example on Ctrl+C. */
  readonly shouldStop?: () => boolean;
  readonly now?: () => Date;
}

export interface ChatSyncFailure {
  readonly key: string;
  readonly title: string;
  readonly error: string;
}

export interface ChatSyncResult {
  readonly written: number;
  readonly failed: readonly ChatSyncFailure[];
  readonly counts: Readonly<Record<ChatSyncDecision, number>>;
  readonly costUsd: number;
  /** Chats that still need a summary because the run stopped early. */
  readonly remaining: number;
  readonly stoppedReason?:
    'limit' | 'cost-cap' | 'too-many-failures' | 'fatal-error' | 'interrupted';
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Writes one summary note per chat into the vault, and keeps an index. Safe to stop and run again:
 * progress is saved after every chat, and chats that are already done are skipped. A chat whose
 * summary fails gets no note (nothing is invented) and is retried next time.
 */
export async function syncChatsToVault(options: ChatSyncOptions): Promise<ChatSyncResult> {
  const now = options.now ?? (() => new Date());
  const maxFailures = options.maxConsecutiveFailures ?? DEFAULT_MAX_CONSECUTIVE_FAILURES;
  const state = await loadChatSyncState(options.vaultRoot);
  const chats: Record<string, ChatStateEntry> = { ...state.chats };
  const working: ChatSyncState = { version: 1, chats };

  const plan = planChatSync(
    options.transcripts,
    working,
    options.regrowThreshold ?? DEFAULT_REGROW_THRESHOLD,
  );
  const batch = options.limit === undefined ? plan.todo : plan.todo.slice(0, options.limit);

  const failed: ChatSyncFailure[] = [];
  let written = 0;
  let summedCostUsd = 0;
  const spent = (): number => options.spentUsd?.() ?? summedCostUsd;
  let consecutiveFailures = 0;
  let stoppedReason: ChatSyncResult['stoppedReason'];

  try {
    for (const [index, transcript] of batch.entries()) {
      if (options.shouldStop?.() === true) {
        stoppedReason = 'interrupted';
        break;
      }
      if (options.maxCostUsd !== undefined && spent() >= options.maxCostUsd) {
        stoppedReason = 'cost-cap';
        break;
      }
      const key = chatKey(transcript);
      let outcome: SummarizeOutcome;
      try {
        outcome = await options.summarize(transcript);
      } catch (error) {
        const message = describeError(error);
        failed.push({ key, title: transcript.title, error: message });
        options.onProgress?.({
          index,
          total: batch.length,
          transcript,
          outcome: 'failed',
          costUsd: spent(),
          error: message,
        });
        consecutiveFailures += 1;
        if (options.isFatalError?.(error) === true) {
          stoppedReason = 'fatal-error';
          break;
        }
        if (consecutiveFailures >= maxFailures) {
          stoppedReason = 'too-many-failures';
          break;
        }
        continue;
      }
      consecutiveFailures = 0;
      summedCostUsd += outcome.costUsd ?? 0;

      const notePath = await chooseNotePath(options.vaultRoot, working, transcript);
      const summarizedAt = now().toISOString();
      await writeAtomic(
        join(options.vaultRoot, notePath),
        renderChatNote({
          transcript,
          summary: outcome.summary,
          model: outcome.model,
          summarizedAt,
        }),
      );
      chats[key] = {
        hash: transcriptHash(transcript),
        messageCount: transcript.messages.length,
        notePath,
        title: transcript.title,
        source: transcript.source,
        ...(transcript.project === undefined ? {} : { project: transcript.project }),
        date: chatDate(transcript),
        oneLine: oneLineSummary(outcome.summary.summary),
        model: outcome.model,
        summarizedAt,
      };
      await writeAtomic(join(options.vaultRoot, STATE_FILE), JSON.stringify(working, null, 2));
      written += 1;
      options.onProgress?.({
        index,
        total: batch.length,
        transcript,
        outcome: 'written',
        costUsd: spent(),
      });
    }
  } finally {
    if (Object.keys(chats).length > 0) await writeIndexNotes(options.vaultRoot, working);
  }

  if (
    stoppedReason === undefined &&
    options.limit !== undefined &&
    plan.todo.length > batch.length
  ) {
    stoppedReason = 'limit';
  }
  return {
    written,
    failed,
    counts: plan.counts,
    costUsd: spent(),
    remaining: plan.todo.length - written - failed.length,
    ...(stoppedReason === undefined ? {} : { stoppedReason }),
  };
}
