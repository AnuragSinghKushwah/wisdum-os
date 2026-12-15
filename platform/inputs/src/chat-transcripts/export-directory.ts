import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChatTranscript } from './chat-transcript.js';
import { isChatGptConversation, parseChatGptExport } from './chatgpt-export.js';
import { isClaudeConversation, parseClaudeExport } from './claude-export.js';
import { isRecord } from './json-values.js';

export type ExportSource = 'chatgpt' | 'claude';

export interface ReadExportOptions {
  /** Which apps to read. Default: both. Each file is recognized by its shape, not its name. */
  readonly sources?: readonly ExportSource[];
  /** Look inside folders too (an unzipped export sits in a sub folder). Default: true. */
  readonly recursive?: boolean;
}

export interface ReadExportResult {
  readonly transcripts: ChatTranscript[];
  /** JSON files that exist but could not be read or parsed. */
  readonly unreadableFiles: string[];
}

async function listJsonFiles(directory: string, recursive: boolean): Promise<string[]> {
  const files: string[] = [];
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (recursive) files.push(...(await listJsonFiles(full, true)));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) {
      files.push(full);
    }
  }
  return files.sort();
}

function firstEntry(json: unknown): unknown {
  return Array.isArray(json) ? json[0] : json;
}

/** The same chat can sit in several monthly exports. Keep the newest copy, or the longest one. */
function newest(a: ChatTranscript, b: ChatTranscript): ChatTranscript {
  const aTime = a.updatedAt ?? a.startedAt ?? '';
  const bTime = b.updatedAt ?? b.startedAt ?? '';
  if (aTime !== bTime) return aTime > bTime ? a : b;
  return a.messages.length >= b.messages.length ? a : b;
}

/**
 * Reads ChatGPT and claude.ai conversation exports from one folder or several. A missing folder
 * gives nothing (no export yet is normal), and a bad file is reported, not fatal.
 */
export async function readChatExportDirectory(
  directory: string | readonly string[],
  options: ReadExportOptions = {},
): Promise<ReadExportResult> {
  const wanted = new Set<ExportSource>(options.sources ?? ['chatgpt', 'claude']);
  const unreadableFiles: string[] = [];
  const files: string[] = [];
  for (const root of typeof directory === 'string' ? [directory] : directory) {
    try {
      files.push(...(await listJsonFiles(root, options.recursive ?? true)));
    } catch {
      // This folder is missing or unreadable: carry on with the others.
    }
  }

  const byKey = new Map<string, ChatTranscript>();
  for (const file of files) {
    let json: unknown;
    try {
      json = JSON.parse(await readFile(file, 'utf-8'));
    } catch {
      unreadableFiles.push(file);
      continue;
    }
    const sample = firstEntry(json);
    if (!isRecord(sample)) continue;

    const found: ChatTranscript[] = [];
    if (wanted.has('claude') && isClaudeConversation(sample))
      found.push(...parseClaudeExport(json));
    if (wanted.has('chatgpt') && isChatGptConversation(sample))
      found.push(...parseChatGptExport(json));

    for (const transcript of found) {
      const key = `${transcript.source}:${transcript.id}`;
      const existing = byKey.get(key);
      byKey.set(key, existing === undefined ? transcript : newest(existing, transcript));
    }
  }
  return { transcripts: [...byKey.values()], unreadableFiles };
}
