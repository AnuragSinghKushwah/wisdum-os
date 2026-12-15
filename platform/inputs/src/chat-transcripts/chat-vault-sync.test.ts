import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  chatNoteBaseName,
  normalizeTags,
  oneLineSummary,
  renderChatNote,
  sanitizeFileName,
  type ChatSummary,
} from './chat-note.js';
import type { ChatTranscript } from './chat-transcript.js';
import { chatKey, loadChatSyncState, planChatSync, syncChatsToVault } from './chat-vault-sync.js';
import type { SummarizeOutcome } from './chat-vault-sync.js';

const SUMMARY: ChatSummary = {
  summary: 'Fixed the cart total. The tax was applied twice.',
  keyPoints: ['Tax was applied twice'],
  decisions: ['Remove the second call'],
  openQuestions: [],
  tags: ['Cart Bug', '2026', 'bug-fix', '#checkout'],
};

function chat(
  id: string,
  overrides: Partial<ChatTranscript> = {},
  extraMessages = 0,
): ChatTranscript {
  const messages = [
    { role: 'user' as const, text: `question ${id}` },
    { role: 'assistant' as const, text: `answer ${id}` },
    ...Array.from({ length: extraMessages }, (_, index) => ({
      role: 'user' as const,
      text: `more ${index}`,
    })),
  ];
  return {
    source: 'claude-code',
    id,
    title: `Chat ${id}`,
    startedAt: `2026-12-0${id.length}T12:00:00.000Z`,
    updatedAt: `2026-12-0${id.length}T12:30:00.000Z`,
    project: 'shop',
    messages,
    ...overrides,
  };
}

function outcome(costUsd = 0.01): SummarizeOutcome {
  return { summary: SUMMARY, model: 'claude-haiku-5-5', costUsd };
}

describe('chat notes', () => {
  it('makes safe file names', () => {
    expect(sanitizeFileName('How to: fix [[links]] / paths? #1')).toBe('How to fix links paths 1');
    expect(sanitizeFileName('...')).toBe('Untitled');
    expect(sanitizeFileName('a'.repeat(200))).toHaveLength(80);
  });

  it('cleans tags for Obsidian', () => {
    expect(
      normalizeTags(['Cart Bug', '2026', 'bug-fix', '#checkout', 'cart bug', 'x'.repeat(3)]),
    ).toEqual(['cart-bug', 'bug-fix', 'checkout', 'xxx']);
  });

  it('shortens a summary to one sentence', () => {
    expect(oneLineSummary('First sentence. Second sentence.')).toBe('First sentence.');
    expect(oneLineSummary('word '.repeat(100), 20)).toHaveLength(20);
  });

  it('renders front matter, summary sections and links, leaving out empty sections', () => {
    const note = renderChatNote({
      transcript: chat('a'),
      summary: SUMMARY,
      model: 'claude-haiku-5-5',
      summarizedAt: '2026-12-15T09:00:00.000Z',
    });
    expect(note).toContain('source: "claude-code"');
    expect(note).toContain('chat_id: "a"');
    expect(note).toContain('project: "shop"');
    expect(note).toContain('  - source/claude-code');
    expect(note).toContain('  - project/shop');
    expect(note).toContain('  - cart-bug');
    expect(note).not.toContain('  - 2026');
    expect(note).toContain('> Fixed the cart total. The tax was applied twice.');
    expect(note).toContain('## Key points\n- Tax was applied twice');
    expect(note).toContain('## Decisions\n- Remove the second call');
    expect(note).not.toContain('Open questions');
    expect(note).toContain('Part of [[Chats Index]] · [[shop chats]]');
  });

  it('names a note by date and title', () => {
    expect(chatNoteBaseName(chat('a'))).toBe('2026-12-01 Chat a');
    expect(chatNoteBaseName(chat('a', { startedAt: undefined, updatedAt: undefined }))).toBe(
      'undated Chat a',
    );
  });
});

describe('planChatSync', () => {
  it('skips unchanged chats and chats that only grew a little', async () => {
    const vault = await mkdtemp(join(tmpdir(), 'wisdum-vault-'));
    try {
      const first = chat('a');
      await syncChatsToVault({
        vaultRoot: vault,
        transcripts: [first],
        summarize: async () => outcome(),
      });
      const state = await loadChatSyncState(vault);

      const small = planChatSync([chat('a', {}, 3)], state, 10);
      expect(small.counts['grew-a-little']).toBe(1);
      expect(small.todo).toHaveLength(0);

      const big = planChatSync([chat('a', {}, 12)], state, 10);
      expect(big.counts.update).toBe(1);

      const same = planChatSync([first, chat('bb')], state, 10);
      expect(same.counts).toMatchObject({ unchanged: 1, new: 1 });
    } finally {
      await rm(vault, { recursive: true, force: true });
    }
  });
});

describe('syncChatsToVault', () => {
  let vault: string;
  beforeEach(async () => {
    vault = await mkdtemp(join(tmpdir(), 'wisdum-vault-'));
  });
  afterEach(async () => {
    await rm(vault, { recursive: true, force: true });
  });

  it('writes a note, an index and a project hub, and a second run does nothing', async () => {
    const transcripts = [chat('a'), chat('bb', { source: 'chatgpt', project: undefined })];
    let calls = 0;
    const summarize = async () => {
      calls += 1;
      return outcome();
    };

    const first = await syncChatsToVault({ vaultRoot: vault, transcripts, summarize });
    expect(first).toMatchObject({ written: 2, failed: [], remaining: 0 });
    expect(first.costUsd).toBeCloseTo(0.02);

    const note = await readFile(
      join(vault, 'Chats/Claude Code/shop/2026-12-01 Chat a.md'),
      'utf-8',
    );
    expect(note).toContain('# Chat a');
    await expect(
      readFile(join(vault, 'Chats/ChatGPT/2026-12-02 Chat bb.md'), 'utf-8'),
    ).resolves.toContain('source: "chatgpt"');

    const index = await readFile(join(vault, 'Chats/Chats Index.md'), 'utf-8');
    expect(index).toContain('## Claude Code (1)');
    expect(index).toContain(
      '[[Chats/Claude Code/shop/2026-12-01 Chat a|Chat a]] — Fixed the cart total.',
    );
    const hub = await readFile(join(vault, 'Chats/Claude Code/shop/shop chats.md'), 'utf-8');
    expect(hub).toContain('[[Chats/Claude Code/shop/2026-12-01 Chat a|Chat a]]');

    const second = await syncChatsToVault({ vaultRoot: vault, transcripts, summarize });
    expect(second.written).toBe(0);
    expect(second.counts.unchanged).toBe(2);
    expect(calls).toBe(2);
  });

  it('writes no note for a chat that fails, retries it next time, and records the error', async () => {
    const transcripts = [chat('a')];
    const failing = await syncChatsToVault({
      vaultRoot: vault,
      transcripts,
      summarize: async () => {
        throw new Error('model said no');
      },
    });
    expect(failing.written).toBe(0);
    expect(failing.failed).toEqual([
      { key: chatKey(chat('a')), title: 'Chat a', error: 'model said no' },
    ]);
    await expect(
      readFile(join(vault, 'Chats/Claude Code/shop/2026-12-01 Chat a.md'), 'utf-8'),
    ).rejects.toThrow();

    const retry = await syncChatsToVault({
      vaultRoot: vault,
      transcripts,
      summarize: async () => outcome(),
    });
    expect(retry.written).toBe(1);
  });

  it('stops at the spending cap and keeps what is done', async () => {
    const transcripts = [chat('a'), chat('bb'), chat('ccc')];
    const result = await syncChatsToVault({
      vaultRoot: vault,
      transcripts,
      maxCostUsd: 0.015,
      summarize: async () => outcome(0.01),
    });
    expect(result).toMatchObject({ written: 2, stoppedReason: 'cost-cap', remaining: 1 });
  });

  it('uses the exact spending figure when the caller has one, even for failed attempts', async () => {
    let spent = 0;
    const result = await syncChatsToVault({
      vaultRoot: vault,
      transcripts: [chat('a'), chat('bb'), chat('ccc')],
      maxCostUsd: 0.05,
      spentUsd: () => spent,
      summarize: async () => {
        spent += 0.03;
        throw new Error('failed after spending');
      },
    });
    expect(result.stoppedReason).toBe('cost-cap');
    expect(result.failed).toHaveLength(2);
    expect(result.costUsd).toBeCloseTo(0.06);
  });

  it('respects the limit, newest first', async () => {
    const transcripts = [chat('a'), chat('bb'), chat('ccc')];
    const seen: string[] = [];
    const result = await syncChatsToVault({
      vaultRoot: vault,
      transcripts,
      limit: 2,
      summarize: async (transcript) => {
        seen.push(transcript.id);
        return outcome();
      },
    });
    expect(seen).toEqual(['ccc', 'bb']);
    expect(result).toMatchObject({ written: 2, stoppedReason: 'limit', remaining: 1 });
  });

  it('stops after repeated failures, and at once on a fatal error', async () => {
    const transcripts = [chat('a'), chat('bb'), chat('ccc'), chat('dddd')];
    let calls = 0;
    const repeated = await syncChatsToVault({
      vaultRoot: vault,
      transcripts,
      maxConsecutiveFailures: 2,
      summarize: async () => {
        calls += 1;
        throw new Error('busy');
      },
    });
    expect(calls).toBe(2);
    expect(repeated.stoppedReason).toBe('too-many-failures');

    calls = 0;
    const fatal = await syncChatsToVault({
      vaultRoot: vault,
      transcripts,
      isFatalError: (error) => error instanceof Error && error.message === 'bad key',
      summarize: async () => {
        calls += 1;
        throw new Error('bad key');
      },
    });
    expect(calls).toBe(1);
    expect(fatal.stoppedReason).toBe('fatal-error');
  });

  it('stops cleanly when asked to', async () => {
    let stop = false;
    const result = await syncChatsToVault({
      vaultRoot: vault,
      transcripts: [chat('a'), chat('bb')],
      shouldStop: () => stop,
      summarize: async () => {
        stop = true;
        return outcome();
      },
    });
    expect(result).toMatchObject({ written: 1, stoppedReason: 'interrupted' });
  });

  it('never overwrites a note it did not write, and gives same-name chats their own notes', async () => {
    await mkdir(join(vault, 'Chats/Claude Code/shop'), { recursive: true });
    await writeFile(join(vault, 'Chats/Claude Code/shop/2026-12-01 Chat a.md'), 'my own note');
    const sameName = chat('x1', { title: 'Same' });
    const sameNameToo = chat('x2', { title: 'Same' });
    await syncChatsToVault({
      vaultRoot: vault,
      transcripts: [chat('a'), sameName, sameNameToo],
      summarize: async () => outcome(),
    });

    expect(
      await readFile(join(vault, 'Chats/Claude Code/shop/2026-12-01 Chat a.md'), 'utf-8'),
    ).toBe('my own note');
    const state = await loadChatSyncState(vault);
    const paths = Object.values(state.chats).map((entry) => entry.notePath);
    expect(new Set(paths).size).toBe(3);
  });

  it('re-summarizes a grown chat into the same note', async () => {
    await syncChatsToVault({
      vaultRoot: vault,
      transcripts: [chat('a')],
      summarize: async () => outcome(),
    });
    const grown = await syncChatsToVault({
      vaultRoot: vault,
      transcripts: [chat('a', {}, 12)],
      summarize: async () => ({
        ...outcome(),
        summary: { ...SUMMARY, summary: 'Updated summary.' },
      }),
    });
    expect(grown.written).toBe(1);
    const state = await loadChatSyncState(vault);
    expect(Object.keys(state.chats)).toHaveLength(1);
    expect(
      await readFile(join(vault, 'Chats/Claude Code/shop/2026-12-01 Chat a.md'), 'utf-8'),
    ).toContain('Updated summary.');
  });
});
