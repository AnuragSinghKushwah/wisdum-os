/** Where a chat came from. */
export type ChatSource = 'chatgpt' | 'claude' | 'gemini' | 'claude-code';

export type ChatRole = 'user' | 'assistant' | 'system';

/** One turn of a chat, reduced to plain text. Tool calls, thinking and attachments are left out. */
export interface ChatMessage {
  readonly role: ChatRole;
  readonly text: string;
}

/**
 * A whole chat in one shape, whatever app it came from. Readers produce it; the vault sync and the
 * summarizer consume it. Dates are ISO-8601 strings so the value survives JSON round trips.
 */
export interface ChatTranscript {
  readonly source: ChatSource;
  /** Stable id inside its source. Re-reading the same chat must give the same id. */
  readonly id: string;
  readonly title: string;
  readonly startedAt?: string;
  readonly updatedAt?: string;
  /** Claude Code only: the folder the work happened in. */
  readonly project?: string;
  readonly messages: readonly ChatMessage[];
}

export const CHAT_SOURCE_LABELS: Readonly<Record<ChatSource, string>> = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  gemini: 'Gemini',
  'claude-code': 'Claude Code',
};

const EXPORT_LABELS: Readonly<Record<ChatSource, string>> = {
  chatgpt: 'ChatGPT Conversation Export',
  claude: 'Claude Conversation Export',
  gemini: 'Gemini Conversation Export',
  'claude-code': 'Claude Code Session',
};

/** Plain markdown transcript of a chat. This is the text the Wisdum export connector captures. */
export function renderTranscriptMarkdown(transcript: ChatTranscript): string {
  const label = CHAT_SOURCE_LABELS[transcript.source];
  const lines: string[] = [
    `# ${transcript.title}`,
    `*Source: ${EXPORT_LABELS[transcript.source]}*`,
    '',
  ];
  for (const message of transcript.messages) {
    if (message.role === 'user') {
      lines.push(`### User:\n${message.text}\n`);
    } else if (message.role === 'assistant') {
      lines.push(`### ${label}:\n${message.text}\n`);
    } else {
      lines.push(`*System: ${message.text}*\n`);
    }
  }
  return lines.join('\n');
}
