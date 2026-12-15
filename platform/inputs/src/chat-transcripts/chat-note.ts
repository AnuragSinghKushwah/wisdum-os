import { CHAT_SOURCE_LABELS } from './chat-transcript.js';
import type { ChatTranscript } from './chat-transcript.js';

/** What the summarizer hands back. The vault only needs this shape, not the summarizer itself. */
export interface ChatSummary {
  readonly summary: string;
  readonly keyPoints: readonly string[];
  readonly decisions: readonly string[];
  readonly openQuestions: readonly string[];
  readonly tags: readonly string[];
}

export const CHATS_FOLDER = 'Chats';
export const INDEX_NOTE_NAME = 'Chats Index';

const MAX_TAGS = 6;
const FILE_NAME_LENGTH = 80;
const ONE_LINE_LENGTH = 160;

/** A name that is safe as a file name and as an Obsidian link target. */
export function sanitizeFileName(name: string, maxLength = FILE_NAME_LENGTH): string {
  const withoutControls = Array.from(name)
    .map((character) => (character.charCodeAt(0) < 32 ? ' ' : character))
    .join('');
  const cleaned = withoutControls
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .trim();
  const cut = cleaned.length > maxLength ? cleaned.slice(0, maxLength).trim() : cleaned;
  return cut.replace(/[. ]+$/, '') || 'Untitled';
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** The chat's day in the computer's own time zone, as YYYY-MM-DD. */
export function chatDate(transcript: ChatTranscript): string {
  const iso = transcript.startedAt ?? transcript.updatedAt;
  if (iso === undefined) return 'undated';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'undated';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Vault-relative folder for a chat, with forward slashes. */
export function chatNoteFolder(transcript: ChatTranscript): string {
  const label = CHAT_SOURCE_LABELS[transcript.source];
  if (transcript.source === 'claude-code' && transcript.project !== undefined) {
    return `${CHATS_FOLDER}/${label}/${sanitizeFileName(transcript.project)}`;
  }
  return `${CHATS_FOLDER}/${label}`;
}

export function chatNoteBaseName(transcript: ChatTranscript): string {
  return `${chatDate(transcript)} ${sanitizeFileName(transcript.title)}`;
}

/** The note that lists every chat of one Claude Code project. */
export function projectHubName(project: string): string {
  return `${sanitizeFileName(project)} chats`;
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Obsidian tags: no spaces, not only digits, no duplicates. */
export function normalizeTags(tags: readonly string[], max = MAX_TAGS): string[] {
  const result: string[] = [];
  for (const tag of tags) {
    const clean = slug(tag.replace(/^#/, ''));
    if (clean.length === 0 || /^\d+$/.test(clean) || result.includes(clean)) continue;
    result.push(clean);
    if (result.length >= max) break;
  }
  return result;
}

function yamlText(value: string): string {
  // A JSON string is also a valid YAML double-quoted string.
  return JSON.stringify(value);
}

export function oneLineSummary(summary: string, maxLength = ONE_LINE_LENGTH): string {
  const flat = summary.replace(/\s+/g, ' ').trim();
  const sentenceEnd = flat.search(/[.!?](\s|$)/);
  const sentence = sentenceEnd === -1 ? flat : flat.slice(0, sentenceEnd + 1);
  return sentence.length > maxLength ? `${sentence.slice(0, maxLength - 1).trim()}…` : sentence;
}

/** Link text that cannot break a wikilink. */
export function linkText(text: string): string {
  return text
    .replace(/[|[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface RenderChatNoteInput {
  readonly transcript: ChatTranscript;
  readonly summary: ChatSummary;
  readonly model: string;
  readonly summarizedAt: string;
}

function section(heading: string, items: readonly string[]): string[] {
  if (items.length === 0) return [];
  return [`## ${heading}`, ...items.map((item) => `- ${item.replace(/\s+/g, ' ').trim()}`), ''];
}

export function renderChatNote(input: RenderChatNoteInput): string {
  const { transcript, summary, model, summarizedAt } = input;
  const tags = [
    'chat',
    `source/${transcript.source}`,
    ...(transcript.project === undefined ? [] : [`project/${slug(transcript.project)}`]),
    ...normalizeTags(summary.tags),
  ];

  const front: string[] = [
    '---',
    `source: ${yamlText(transcript.source)}`,
    `chat_id: ${yamlText(transcript.id)}`,
    `title: ${yamlText(transcript.title)}`,
    `date: ${chatDate(transcript)}`,
  ];
  if (transcript.updatedAt !== undefined) front.push(`updated: ${yamlText(transcript.updatedAt)}`);
  if (transcript.project !== undefined) front.push(`project: ${yamlText(transcript.project)}`);
  front.push(
    `messages: ${transcript.messages.length}`,
    'tags:',
    ...tags.map((tag) => `  - ${tag}`),
    `summarized_with: ${yamlText(model)}`,
    `summarized_at: ${yamlText(summarizedAt)}`,
    '---',
    '',
  );

  const links = [`[[${INDEX_NOTE_NAME}]]`];
  if (transcript.source === 'claude-code' && transcript.project !== undefined) {
    links.push(`[[${projectHubName(transcript.project)}]]`);
  }

  return [
    ...front,
    `# ${linkText(transcript.title)}`,
    '',
    `> ${summary.summary.replace(/\s+/g, ' ').trim()}`,
    '',
    ...section('Key points', summary.keyPoints),
    ...section('Decisions', summary.decisions),
    ...section('Open questions and next steps', summary.openQuestions),
    '---',
    `Part of ${links.join(' · ')}`,
    '',
  ].join('\n');
}
