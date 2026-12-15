import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseChatGptExport } from './chatgpt-export.js';
import { parseClaudeExport } from './claude-export.js';
import { readChatExportDirectory } from './export-directory.js';
import { renderTranscriptMarkdown } from './chat-transcript.js';

function node(
  id: string,
  parent: string | null,
  role: string,
  text: string,
  children: string[] = [],
) {
  return {
    id,
    parent,
    children,
    message: { author: { role }, content: { content_type: 'text', parts: [text] } },
  };
}

describe('parseChatGptExport', () => {
  it('follows current_node, so an abandoned branch is left out', () => {
    const conversation = {
      conversation_id: 'chat-1',
      title: 'Plan a trip',
      create_time: 1_700_000_000,
      update_time: 1_700_000_500,
      current_node: 'a2',
      mapping: {
        root: { id: 'root', parent: null, children: ['u1'] },
        u1: node('u1', 'root', 'user', 'Where should I go?', ['a1', 'a2']),
        a1: node('a1', 'u1', 'assistant', 'Old answer that was regenerated.'),
        a2: node('a2', 'u1', 'assistant', 'Try Lisbon.'),
      },
    };
    const [transcript] = parseChatGptExport([conversation]);
    expect(transcript?.id).toBe('chat-1');
    expect(transcript?.startedAt).toBe('2023-11-14T22:13:20.000Z');
    expect(transcript?.messages.map((m) => m.text)).toEqual(['Where should I go?', 'Try Lisbon.']);
  });

  it('skips hidden messages and parts that are not text', () => {
    const conversation = {
      title: 'Images',
      mapping: {
        root: { id: 'root', parent: null, children: ['s1'] },
        s1: {
          id: 's1',
          parent: 'root',
          children: ['u1'],
          message: {
            author: { role: 'system' },
            content: { parts: ['hidden setup'] },
            metadata: { is_visually_hidden_from_conversation: true },
          },
        },
        u1: {
          id: 'u1',
          parent: 's1',
          children: [],
          message: {
            author: { role: 'user' },
            content: { parts: [{ asset_pointer: 'file-service://x' }, 'What is in this picture?'] },
          },
        },
      },
    };
    const [transcript] = parseChatGptExport(conversation);
    expect(transcript?.messages).toEqual([{ role: 'user', text: 'What is in this picture?' }]);
  });

  it('gives a stable id when the export has none', () => {
    const conversation = {
      title: 'No id',
      mapping: {
        root: { id: 'root', parent: null, children: ['u1'] },
        u1: node('u1', 'root', 'user', 'hello'),
      },
    };
    expect(parseChatGptExport([conversation])[0]?.id).toBe(
      parseChatGptExport([conversation])[0]?.id,
    );
  });
});

describe('parseClaudeExport', () => {
  it('reads text, and falls back to content blocks when text is empty', () => {
    const [transcript] = parseClaudeExport([
      {
        uuid: 'abcdef12-0000',
        name: 'Budget help',
        created_at: '2026-03-01T10:00:00Z',
        chat_messages: [
          { sender: 'human', text: 'Help me plan a budget.' },
          {
            sender: 'assistant',
            text: '',
            content: [{ type: 'text', text: 'Start with fixed costs.' }],
          },
          { sender: 'assistant', text: '', content: [{ type: 'tool_use' }] },
        ],
      },
    ]);
    expect(transcript?.title).toBe('Budget help');
    expect(transcript?.startedAt).toBe('2026-03-01T10:00:00.000Z');
    expect(transcript?.messages).toEqual([
      { role: 'user', text: 'Help me plan a budget.' },
      { role: 'assistant', text: 'Start with fixed costs.' },
    ]);
  });

  it('names an untitled chat from its id', () => {
    const [transcript] = parseClaudeExport([
      { uuid: 'abcdef12-0000', chat_messages: [{ sender: 'human', text: 'hi' }] },
    ]);
    expect(transcript?.title).toBe('Claude Chat (abcdef12)');
  });
});

describe('renderTranscriptMarkdown', () => {
  it('labels each side with the app name', () => {
    const [transcript] = parseClaudeExport([
      {
        uuid: 'u',
        name: 'T',
        chat_messages: [
          { sender: 'human', text: 'q' },
          { sender: 'assistant', text: 'a' },
        ],
      },
    ]);
    const markdown = renderTranscriptMarkdown(transcript!);
    expect(markdown).toContain('### User:\nq');
    expect(markdown).toContain('### Claude:\na');
  });
});

describe('readChatExportDirectory', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'wisdum-chat-exports-'));
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('finds exports in sub folders and keeps the newest copy of a repeated chat', async () => {
    await mkdir(join(directory, 'export-jan'));
    await mkdir(join(directory, 'export-feb'));
    const chat = (updated: string, reply: string) => [
      {
        uuid: 'same-chat',
        name: 'Repeated',
        updated_at: updated,
        chat_messages: [
          { sender: 'human', text: 'question' },
          { sender: 'assistant', text: reply },
        ],
      },
    ];
    await writeFile(
      join(directory, 'export-jan', 'conversations.json'),
      JSON.stringify(chat('2026-01-01T00:00:00Z', 'old')),
    );
    await writeFile(
      join(directory, 'export-feb', 'conversations.json'),
      JSON.stringify(chat('2026-02-01T00:00:00Z', 'new')),
    );
    await writeFile(join(directory, 'export-feb', 'user.json'), JSON.stringify({ id: 'someone' }));

    const { transcripts, unreadableFiles } = await readChatExportDirectory(directory);
    expect(unreadableFiles).toEqual([]);
    expect(transcripts).toHaveLength(1);
    expect(transcripts[0]?.messages[1]?.text).toBe('new');
  });

  it('reports a broken file instead of failing, and treats a missing folder as empty', async () => {
    await writeFile(join(directory, 'broken.json'), '{ not json');
    const broken = await readChatExportDirectory(directory);
    expect(broken.unreadableFiles).toHaveLength(1);
    expect((await readChatExportDirectory(join(directory, 'nope'))).transcripts).toEqual([]);
  });

  it('reads several folders as one, and skips a folder that is missing', async () => {
    const other = await mkdtemp(join(tmpdir(), 'wisdum-chat-exports-other-'));
    try {
      const chat = (uuid: string) => [{ uuid, chat_messages: [{ sender: 'human', text: 'x' }] }];
      await writeFile(join(directory, 'a.json'), JSON.stringify(chat('first')));
      await writeFile(join(other, 'b.json'), JSON.stringify(chat('second')));
      const { transcripts } = await readChatExportDirectory([
        directory,
        join(directory, 'nope'),
        other,
      ]);
      expect(transcripts.map((transcript) => transcript.id).sort()).toEqual(['first', 'second']);
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  it('only reads the sources it was asked for', async () => {
    await writeFile(
      join(directory, 'claude.json'),
      JSON.stringify([{ uuid: 'c', chat_messages: [{ sender: 'human', text: 'x' }] }]),
    );
    expect(
      (await readChatExportDirectory(directory, { sources: ['chatgpt'] })).transcripts,
    ).toEqual([]);
    expect(
      (await readChatExportDirectory(directory, { sources: ['claude'] })).transcripts,
    ).toHaveLength(1);
  });
});
