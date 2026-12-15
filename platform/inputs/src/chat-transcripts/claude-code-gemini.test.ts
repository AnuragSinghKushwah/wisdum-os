import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectNameFromCwd, readClaudeCodeSessions } from './claude-code-sessions.js';
import { htmlToText, parseGeminiActivity, readGeminiTakeoutDirectory } from './gemini-takeout.js';

function line(value: unknown): string {
  return JSON.stringify(value);
}

function userLine(text: unknown, time: string, extra: Record<string, unknown> = {}) {
  return line({
    type: 'user',
    timestamp: time,
    cwd: '/Users/someone/code/shop',
    message: { content: text },
    ...extra,
  });
}

function assistantLine(blocks: unknown[], time: string) {
  return line({
    type: 'assistant',
    timestamp: time,
    cwd: '/Users/someone/code/shop',
    message: { content: blocks },
  });
}

describe('readClaudeCodeSessions', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'wisdum-claude-code-'));
    await mkdir(join(root, '-Users-someone-code-shop'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const sessionFile = () => join(root, '-Users-someone-code-shop', 'session-1.jsonl');

  it('keeps what was said, drops tool calls, thinking, reminders and side-agent work', async () => {
    const lines = [
      line({ type: 'custom-title', customTitle: 'Fix the cart bug' }),
      userLine(
        'Why does the cart total drop?<system-reminder>internal note</system-reminder>',
        '2026-12-01T10:00:00Z',
      ),
      assistantLine([{ type: 'thinking', thinking: 'secret reasoning' }], '2026-12-01T10:00:01Z'),
      assistantLine(
        [
          { type: 'text', text: 'Let me look.' },
          { type: 'tool_use', name: 'Read' },
        ],
        '2026-12-01T10:00:02Z',
      ),
      userLine([{ type: 'tool_result', content: 'file contents' }], '2026-12-01T10:00:03Z'),
      assistantLine([{ type: 'text', text: 'The tax is applied twice.' }], '2026-12-01T10:00:04Z'),
      userLine(
        'Please fix it. <pasted_content id="1">error: boom</pasted_content>',
        '2026-12-01T10:01:00Z',
      ),
      userLine('side agent chatter', '2026-12-01T10:01:30Z', { isSidechain: true }),
      userLine('<command-name>/clear</command-name>', '2026-12-01T10:01:40Z'),
      userLine(
        '<task-notification>a background job finished</task-notification>',
        '2026-12-01T10:01:45Z',
      ),
      assistantLine([{ type: 'text', text: 'Done.' }], '2026-12-01T10:02:00Z'),
      line({ type: 'file-history-snapshot', snapshot: {} }),
      '{ broken line "user"',
    ];
    await writeFile(sessionFile(), lines.join('\n'));

    const { transcripts, skippedShort } = await readClaudeCodeSessions(root);
    expect(skippedShort).toBe(0);
    const [transcript] = transcripts;
    expect(transcript?.title).toBe('Fix the cart bug');
    expect(transcript?.project).toBe('shop');
    expect(transcript?.id).toBe('session-1');
    expect(transcript?.startedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(transcript?.updatedAt).toBe('2026-12-01T10:02:00.000Z');
    expect(transcript?.messages).toEqual([
      { role: 'user', text: 'Why does the cart total drop?' },
      { role: 'assistant', text: 'Let me look.\n\nThe tax is applied twice.' },
      { role: 'user', text: 'Please fix it. error: boom' },
      { role: 'assistant', text: 'Done.' },
    ]);
  });

  it('skips short sessions and ones changed a moment ago', async () => {
    await writeFile(
      sessionFile(),
      [
        userLine('hi', '2026-12-01T10:00:00Z'),
        assistantLine([{ type: 'text', text: 'hello' }], '2026-12-01T10:00:01Z'),
      ].join('\n'),
    );
    const short = await readClaudeCodeSessions(root);
    expect(short.transcripts).toEqual([]);
    expect(short.skippedShort).toBe(1);

    const full = [
      userLine('one', '2026-12-01T10:00:00Z'),
      assistantLine([{ type: 'text', text: 'two' }], '2026-12-01T10:00:01Z'),
      userLine('three', '2026-12-01T10:00:02Z'),
      assistantLine([{ type: 'text', text: 'four' }], '2026-12-01T10:00:03Z'),
    ].join('\n');
    await writeFile(sessionFile(), full);
    const now = Date.now();
    await utimes(sessionFile(), new Date(now - 60_000), new Date(now - 60_000));

    const active = await readClaudeCodeSessions(root, {
      skipModifiedWithinMs: 30 * 60_000,
      now: () => now,
    });
    expect(active.skippedActive).toBe(1);
    expect(active.transcripts).toEqual([]);

    const settled = await readClaudeCodeSessions(root, {
      skipModifiedWithinMs: 30_000,
      now: () => now,
    });
    expect(settled.transcripts).toHaveLength(1);
  });

  it('does not read side-agent sub folders and treats a missing root as empty', async () => {
    await mkdir(join(root, '-Users-someone-code-shop', 'subagents'));
    await writeFile(
      join(root, '-Users-someone-code-shop', 'subagents', 'agent.jsonl'),
      userLine('x', '2026-12-01T10:00:00Z'),
    );
    expect((await readClaudeCodeSessions(root, { minMessages: 1 })).transcripts).toEqual([]);
    expect((await readClaudeCodeSessions(join(root, 'missing'))).transcripts).toEqual([]);
  });
});

describe('projectNameFromCwd', () => {
  it('names the repo, not the worktree or the scratch folder', () => {
    expect(projectNameFromCwd('/Users/a/code/shop', 'x')).toBe('shop');
    expect(projectNameFromCwd('/Users/a/code/shop/.claude/worktrees/calm-fox-1a2b', 'x')).toBe(
      'shop',
    );
    expect(
      projectNameFromCwd('/Users/a/Library/Application Support/Claude/scratch/2026-09-21', 'x'),
    ).toBe('Claude desktop scratch');
    expect(projectNameFromCwd(undefined, '-Users-a-code-shop')).toBe('code-shop');
  });
});

describe('Gemini activity', () => {
  const entry = (time: string, prompt: string, html?: string) => ({
    header: 'Gemini Apps',
    title: `Prompted ${prompt}`,
    time,
    products: ['Gemini Apps'],
    ...(html === undefined ? {} : { safeHtmlItem: [{ html }] }),
  });

  it('groups prompts that are close in time into one chat', () => {
    const transcripts = parseGeminiActivity([
      entry('2026-05-01T10:20:00Z', 'And in Spanish?', '<p>Hola</p>'),
      entry('2026-05-01T10:00:00Z', 'Say hello', '<p>Hello &amp; welcome</p>'),
      entry('2026-05-01T15:00:00Z', 'A new topic'),
      { header: 'Gemini Apps', title: 'Used Gemini Apps', time: '2026-05-01T10:05:00Z' },
    ]);
    expect(transcripts).toHaveLength(2);
    expect(transcripts[0]?.title).toBe('Say hello');
    expect(transcripts[0]?.messages.map((m) => m.text)).toEqual([
      'Say hello',
      'Hello & welcome',
      'And in Spanish?',
      'Hola',
    ]);
    expect(transcripts[1]?.messages).toEqual([{ role: 'user', text: 'A new topic' }]);
  });

  it('turns answer HTML into plain text', () => {
    expect(htmlToText('<p>One</p><ul><li>a &lt;b&gt;</li><li>c</li></ul>')).toBe(
      'One\n- a <b>\n- c',
    );
  });

  describe('from a folder', () => {
    let directory: string;
    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), 'wisdum-gemini-'));
    });
    afterEach(async () => {
      await rm(directory, { recursive: true, force: true });
    });

    it('reads JSON, drops repeated prompts across exports, and reports HTML as unsupported', async () => {
      await mkdir(join(directory, 'Takeout', 'My Activity', 'Gemini Apps'), { recursive: true });
      const same = [entry('2026-05-01T10:00:00Z', 'Say hello', '<p>Hi</p>')];
      await writeFile(
        join(directory, 'Takeout', 'My Activity', 'Gemini Apps', 'MyActivity.json'),
        JSON.stringify(same),
      );
      await writeFile(join(directory, 'again.json'), JSON.stringify(same));
      await writeFile(
        join(directory, 'Takeout', 'My Activity', 'Gemini Apps', 'MyActivity.html'),
        '<html></html>',
      );

      const result = await readGeminiTakeoutDirectory(directory);
      expect(result.transcripts).toHaveLength(1);
      expect(result.transcripts[0]?.messages).toHaveLength(2);
      expect(result.unsupportedFiles).toHaveLength(1);
    });
  });
});
