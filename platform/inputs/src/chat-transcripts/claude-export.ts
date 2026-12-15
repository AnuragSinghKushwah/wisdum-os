import type { ChatMessage, ChatTranscript } from './chat-transcript.js';
import { isoFromString, isRecord, stringOrUndefined } from './json-values.js';

interface ClaudeConversation {
  readonly uuid: string;
  readonly chat_messages: readonly unknown[];
  readonly name?: unknown;
  readonly created_at?: unknown;
  readonly updated_at?: unknown;
}

/** A claude.ai export entry has a `uuid` and a list of `chat_messages`. */
export function isClaudeConversation(entry: unknown): entry is ClaudeConversation {
  return isRecord(entry) && typeof entry.uuid === 'string' && Array.isArray(entry.chat_messages);
}

function messageText(raw: Record<string, unknown>): string {
  const direct = typeof raw.text === 'string' ? raw.text.trim() : '';
  if (direct.length > 0) return direct;
  // Newer exports keep the text in content blocks and may leave `text` empty.
  if (!Array.isArray(raw.content)) return '';
  return raw.content
    .map((block) => (isRecord(block) && block.type === 'text' ? block.text : undefined))
    .filter((piece): piece is string => typeof piece === 'string')
    .join('\n')
    .trim();
}

function toMessage(raw: unknown): ChatMessage | undefined {
  if (!isRecord(raw)) return undefined;
  const role =
    raw.sender === 'human' ? 'user' : raw.sender === 'assistant' ? 'assistant' : undefined;
  if (role === undefined) return undefined;
  const text = messageText(raw);
  return text.length === 0 ? undefined : { role, text };
}

export function parseClaudeConversation(entry: ClaudeConversation): ChatTranscript | undefined {
  const messages = entry.chat_messages
    .map(toMessage)
    .filter((message): message is ChatMessage => message !== undefined);
  if (messages.length === 0) return undefined;

  const startedAt = isoFromString(entry.created_at);
  const updatedAt = isoFromString(entry.updated_at);
  return {
    source: 'claude',
    id: entry.uuid,
    title: stringOrUndefined(entry.name) ?? `Claude Chat (${entry.uuid.slice(0, 8)})`,
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(updatedAt === undefined ? {} : { updatedAt }),
    messages,
  };
}

/** Reads one parsed claude.ai `conversations.json` (an array of conversations, or a single one). */
export function parseClaudeExport(json: unknown): ChatTranscript[] {
  const entries = Array.isArray(json) ? json : [json];
  const transcripts: ChatTranscript[] = [];
  for (const entry of entries) {
    if (!isClaudeConversation(entry)) continue;
    const transcript = parseClaudeConversation(entry);
    if (transcript !== undefined) transcripts.push(transcript);
  }
  return transcripts;
}
