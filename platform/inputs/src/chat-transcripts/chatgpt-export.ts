import type { ChatMessage, ChatTranscript } from './chat-transcript.js';
import { isoFromUnixSeconds, isRecord, shortHash, stringOrUndefined } from './json-values.js';

interface ChatGptNode {
  readonly parent?: unknown;
  readonly children?: unknown;
  readonly message?: unknown;
}

interface ChatGptConversation {
  readonly mapping: Record<string, unknown>;
  readonly title?: unknown;
  readonly id?: unknown;
  readonly conversation_id?: unknown;
  readonly create_time?: unknown;
  readonly update_time?: unknown;
  readonly current_node?: unknown;
}

/** A ChatGPT export entry is a tree of messages stored under `mapping`. */
export function isChatGptConversation(entry: unknown): entry is ChatGptConversation {
  return isRecord(entry) && isRecord(entry.mapping);
}

function nodeAt(mapping: Record<string, unknown>, id: unknown): ChatGptNode | undefined {
  if (typeof id !== 'string') return undefined;
  const node = mapping[id];
  return isRecord(node) ? node : undefined;
}

/**
 * The messages the person actually saw. When the export names the last node (`current_node`) we walk
 * up from it, which is exact. Older exports do not, so we walk down from the root and follow the
 * newest child at each branch (the latest edit or regenerated answer).
 */
function pathNodes(conversation: ChatGptConversation): ChatGptNode[] {
  const mapping = conversation.mapping;
  const seen = new Set<string>();
  const nodes: ChatGptNode[] = [];

  const lastId = conversation.current_node;
  if (typeof lastId === 'string' && nodeAt(mapping, lastId) !== undefined) {
    let id: unknown = lastId;
    while (typeof id === 'string' && !seen.has(id)) {
      seen.add(id);
      const node = nodeAt(mapping, id);
      if (node === undefined) break;
      nodes.push(node);
      id = node.parent;
    }
    return nodes.reverse();
  }

  const root = Object.entries(mapping).find(
    ([, node]) => isRecord(node) && (node.parent === null || node.parent === undefined),
  );
  let currentId: string | undefined = root?.[0];
  while (currentId !== undefined && !seen.has(currentId)) {
    seen.add(currentId);
    const node = nodeAt(mapping, currentId);
    if (node === undefined) break;
    nodes.push(node);
    const children = Array.isArray(node.children) ? node.children : [];
    const next: unknown = children[children.length - 1];
    currentId = typeof next === 'string' ? next : undefined;
  }
  return nodes;
}

function partText(part: unknown): string | undefined {
  if (typeof part === 'string') return part;
  // Images and files arrive as objects. Only keep a part if it carries real text.
  if (isRecord(part) && typeof part.text === 'string') return part.text;
  return undefined;
}

function toMessage(raw: unknown): ChatMessage | undefined {
  if (!isRecord(raw)) return undefined;
  const author = isRecord(raw.author) ? raw.author : undefined;
  const role = author?.role;
  if (role !== 'user' && role !== 'assistant' && role !== 'system') return undefined;
  const metadata = isRecord(raw.metadata) ? raw.metadata : undefined;
  if (metadata?.is_visually_hidden_from_conversation === true) return undefined;
  const content = isRecord(raw.content) ? raw.content : undefined;
  const parts = content?.parts;
  if (!Array.isArray(parts)) return undefined;
  const text = parts
    .map(partText)
    .filter((piece): piece is string => piece !== undefined)
    .join('\n')
    .trim();
  return text.length === 0 ? undefined : { role, text };
}

export function parseChatGptConversation(entry: ChatGptConversation): ChatTranscript | undefined {
  const messages = pathNodes(entry)
    .map((node) => toMessage(node.message))
    .filter((message): message is ChatMessage => message !== undefined);
  if (messages.length === 0) return undefined;

  const title = stringOrUndefined(entry.title) ?? 'ChatGPT Chat';
  const id =
    stringOrUndefined(entry.conversation_id) ??
    stringOrUndefined(entry.id) ??
    shortHash(`${title}\n${messages[0]?.text ?? ''}`);
  const startedAt = isoFromUnixSeconds(entry.create_time);
  const updatedAt = isoFromUnixSeconds(entry.update_time);
  return {
    source: 'chatgpt',
    id,
    title,
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(updatedAt === undefined ? {} : { updatedAt }),
    messages,
  };
}

/** Reads one parsed `conversations.json` (an array of conversations, or a single one). */
export function parseChatGptExport(json: unknown): ChatTranscript[] {
  const entries = Array.isArray(json) ? json : [json];
  const transcripts: ChatTranscript[] = [];
  for (const entry of entries) {
    if (!isChatGptConversation(entry)) continue;
    const transcript = parseChatGptConversation(entry);
    if (transcript !== undefined) transcripts.push(transcript);
  }
  return transcripts;
}
