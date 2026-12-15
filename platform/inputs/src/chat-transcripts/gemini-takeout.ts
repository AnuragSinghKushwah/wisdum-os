import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChatMessage, ChatTranscript } from './chat-transcript.js';
import { isoFromString, isRecord } from './json-values.js';

/**
 * Google Takeout "My Activity" for Gemini Apps.
 *
 * NOT VERIFIED AGAINST A REAL EXPORT. This follows the documented activity shape (one entry per
 * prompt: `title` "Prompted ...", `time`, and the answer as HTML in `safeHtmlItem`). Takeout gives
 * single prompts, not threads, so prompts that are close in time are grouped into one chat.
 * The HTML flavour (MyActivity.html) is not read yet and is reported as unsupported.
 */

export interface GeminiReadOptions {
  /** Prompts closer together than this belong to one chat. Default 30 minutes. */
  readonly gapMs?: number;
}

export interface GeminiReadResult {
  readonly transcripts: ChatTranscript[];
  /** MyActivity.html files that were found but not read. */
  readonly unsupportedFiles: string[];
  readonly unreadableFiles: string[];
}

const DEFAULT_GAP_MS = 30 * 60 * 1000;
const PROMPT_PREFIX = 'Prompted ';
const TITLE_LENGTH = 80;

export function htmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface GeminiTurn {
  readonly time: string;
  readonly prompt: string;
  readonly answer: string;
}

function isGeminiEntry(entry: Record<string, unknown>): boolean {
  if (typeof entry.header === 'string' && entry.header.includes('Gemini')) return true;
  return (
    Array.isArray(entry.products) &&
    entry.products.some((product) => String(product).includes('Gemini'))
  );
}

function toTurn(entry: unknown): GeminiTurn | undefined {
  if (!isRecord(entry) || !isGeminiEntry(entry)) return undefined;
  const title = typeof entry.title === 'string' ? entry.title : '';
  if (!title.startsWith(PROMPT_PREFIX)) return undefined;
  const time = isoFromString(entry.time);
  if (time === undefined) return undefined;
  const prompt = title.slice(PROMPT_PREFIX.length).trim();
  if (prompt.length === 0) return undefined;
  const items = Array.isArray(entry.safeHtmlItem) ? entry.safeHtmlItem : [];
  const answer = items
    .map((item) => (isRecord(item) && typeof item.html === 'string' ? htmlToText(item.html) : ''))
    .filter((text) => text.length > 0)
    .join('\n\n');
  return { time, prompt, answer };
}

function titleFrom(prompt: string): string {
  const line = prompt.split('\n')[0]?.trim() ?? prompt;
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH - 1)}…` : line;
}

/** Groups activity entries into chats and turns them into transcripts. */
export function parseGeminiActivity(
  entries: readonly unknown[],
  options: GeminiReadOptions = {},
): ChatTranscript[] {
  const gapMs = options.gapMs ?? DEFAULT_GAP_MS;
  const turns = entries
    .map(toTurn)
    .filter((turn): turn is GeminiTurn => turn !== undefined)
    .sort((a, b) => a.time.localeCompare(b.time));

  const groups: GeminiTurn[][] = [];
  for (const turn of turns) {
    const group = groups[groups.length - 1];
    const previous = group?.[group.length - 1];
    if (
      group !== undefined &&
      previous !== undefined &&
      Date.parse(turn.time) - Date.parse(previous.time) <= gapMs
    ) {
      group.push(turn);
    } else {
      groups.push([turn]);
    }
  }

  return groups.map((group) => {
    const first = group[0] as GeminiTurn;
    const last = group[group.length - 1] as GeminiTurn;
    const messages: ChatMessage[] = [];
    for (const turn of group) {
      messages.push({ role: 'user', text: turn.prompt });
      if (turn.answer.length > 0) messages.push({ role: 'assistant', text: turn.answer });
    }
    return {
      source: 'gemini' as const,
      id: `gemini-${first.time}`,
      title: titleFrom(first.prompt),
      startedAt: first.time,
      updatedAt: last.time,
      messages,
    };
  });
}

async function walk(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (entry.isFile()) files.push(full);
  }
  return files.sort();
}

/** Reads unzipped Takeout folders (or any folders holding the activity JSON). */
export async function readGeminiTakeoutDirectory(
  directory: string | readonly string[],
  options: GeminiReadOptions = {},
): Promise<GeminiReadResult> {
  const result: GeminiReadResult = { transcripts: [], unsupportedFiles: [], unreadableFiles: [] };
  const files: string[] = [];
  for (const root of typeof directory === 'string' ? [directory] : directory) {
    try {
      files.push(...(await walk(root)));
    } catch {
      // This folder is missing or unreadable: carry on with the others.
    }
  }

  const entries: unknown[] = [];
  for (const file of files) {
    const lower = file.toLowerCase();
    if (lower.endsWith('.html') && lower.includes('myactivity') && lower.includes('gemini')) {
      result.unsupportedFiles.push(file);
      continue;
    }
    if (!lower.endsWith('.json')) continue;
    try {
      const json: unknown = JSON.parse(await readFile(file, 'utf-8'));
      if (Array.isArray(json)) entries.push(...json);
    } catch {
      result.unreadableFiles.push(file);
    }
  }

  // The same prompt can sit in several exports. Keep one copy per timestamp and prompt.
  const seen = new Set<string>();
  const unique = entries.filter((entry) => {
    if (!isRecord(entry)) return false;
    const key = `${String(entry.time)}|${String(entry.title)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  result.transcripts.push(...parseGeminiActivity(unique, options));
  return result;
}
