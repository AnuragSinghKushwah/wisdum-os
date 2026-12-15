import { describe, expect, it } from 'vitest';
import type {
  LlmCompletionRequest,
  LlmCompletionResult,
  LlmProvider,
} from '../providers/llm-provider.js';
import { redactSecrets } from './redact-secrets.js';
import {
  estimateInputTokens,
  parseSummaryReply,
  TranscriptSummarizer,
} from './transcript-summarizer.js';
import type { SummarizableTranscript } from './transcript-summarizer.js';

const GOOD_REPLY = JSON.stringify({
  summary: 'Fixed the cart total.',
  keyPoints: ['Tax was applied twice'],
  decisions: ['Remove the second tax call'],
  openQuestions: [],
  tags: ['cart', 'bug-fix'],
});

function reply(content: string, overrides: Partial<LlmCompletionResult> = {}): LlmCompletionResult {
  return {
    content,
    toolCalls: [],
    inputTokens: 100,
    outputTokens: 20,
    finishReason: 'stop',
    ...overrides,
  };
}

class FakeProvider implements LlmProvider {
  readonly requests: LlmCompletionRequest[] = [];
  constructor(private readonly replies: LlmCompletionResult[]) {}
  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResult> {
    this.requests.push(request);
    const next = this.replies.shift();
    if (next === undefined) throw new Error('no more replies');
    return next;
  }
}

const chat: SummarizableTranscript = {
  title: 'Cart bug',
  sourceLabel: 'Claude Code',
  project: 'shop',
  messages: [
    { role: 'user', text: 'Why does the cart total drop?' },
    { role: 'assistant', text: 'The tax is applied twice.' },
  ],
};

describe('redactSecrets', () => {
  it('hides well-known key shapes and secret-looking assignments', () => {
    const text = [
      'key sk-ant-api03-abcdefghijklmnop1234567890',
      'DHAN_ACCESS_TOKEN=abc123def456ghi789',
      '"api_key": "Zx91kd02mm33nn44"',
      'Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345',
      'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk',
      'db postgres://admin:hunter22xx@localhost:5432/app',
    ].join('\n');
    const { text: clean, count } = redactSecrets(text);
    expect(count).toBe(6);
    for (const secret of [
      'sk-ant',
      'abc123def456',
      'Zx91kd02',
      'abcdefghijklmnopqrstuvwxyz012345',
      'eyJhbGci',
      'hunter22xx',
    ]) {
      expect(clean).not.toContain(secret);
    }
    expect(clean).toContain('DHAN_ACCESS_TOKEN=[REDACTED]');
    expect(clean).toContain('postgres://admin:[REDACTED]@localhost');
  });

  it('leaves ordinary text and short values alone', () => {
    const text =
      'max_tokens: 4096 and the key idea is token: simple. See https://example.com/a?b=c';
    expect(redactSecrets(text)).toEqual({ text, count: 0 });
  });
});

describe('parseSummaryReply', () => {
  it('reads JSON inside a code fence and trims long lists', () => {
    const fenced = `Here you go:\n\`\`\`json\n${JSON.stringify({
      summary: ' Short. ',
      keyPoints: Array.from({ length: 12 }, (_, index) => `point ${index}`),
      decisions: 'not a list',
      tags: ['a'],
    })}\n\`\`\``;
    const parsed = parseSummaryReply(fenced);
    expect(parsed?.summary).toBe('Short.');
    expect(parsed?.keyPoints).toHaveLength(8);
    expect(parsed?.decisions).toEqual([]);
  });

  it('rejects replies with no summary', () => {
    expect(parseSummaryReply('no json here')).toBeUndefined();
    expect(parseSummaryReply('{"summary": ""}')).toBeUndefined();
    expect(parseSummaryReply('{ broken')).toBeUndefined();
  });
});

describe('TranscriptSummarizer', () => {
  it('summarizes a short chat in one request, without a temperature', async () => {
    const provider = new FakeProvider([reply(GOOD_REPLY)]);
    const summarizer = new TranscriptSummarizer({ provider, model: 'anthropic/claude-haiku-5-5' });
    const result = await summarizer.summarize(chat);
    expect(result.summary.tags).toEqual(['cart', 'bug-fix']);
    expect(result).toMatchObject({ inputTokens: 100, outputTokens: 20, redactions: 0 });
    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0]?.temperature).toBeUndefined();
    expect(provider.requests[0]?.messages[1]?.content).toContain('Project: shop');
  });

  it('never sends a secret to the model', async () => {
    const provider = new FakeProvider([reply(GOOD_REPLY)]);
    const summarizer = new TranscriptSummarizer({ provider, model: 'm' });
    const result = await summarizer.summarize({
      ...chat,
      messages: [{ role: 'user', text: 'my key is sk-ant-api03-abcdefghijklmnop1234567890 ok?' }],
    });
    expect(result.redactions).toBe(1);
    expect(JSON.stringify(provider.requests)).not.toContain('sk-ant-api03');
  });

  it('shortens one huge message to its start and end', async () => {
    const provider = new FakeProvider([reply(GOOD_REPLY)]);
    const summarizer = new TranscriptSummarizer({ provider, model: 'm', maxMessageChars: 100 });
    await summarizer.summarize({
      ...chat,
      messages: [{ role: 'user', text: `START${'x'.repeat(5_000)}END` }],
    });
    const sent = provider.requests[0]?.messages[1]?.content ?? '';
    expect(sent).toContain('START');
    expect(sent).toContain('END');
    expect(sent).toContain('characters left out');
    expect(sent.length).toBeLessThan(600);
  });

  it('summarizes a long chat in parts, then combines the notes', async () => {
    const provider = new FakeProvider([reply('notes one'), reply('notes two'), reply(GOOD_REPLY)]);
    const summarizer = new TranscriptSummarizer({ provider, model: 'm', maxChunkChars: 60 });
    const result = await summarizer.summarize({
      ...chat,
      messages: [
        { role: 'user', text: 'a'.repeat(40) },
        { role: 'assistant', text: 'b'.repeat(40) },
      ],
    });
    expect(provider.requests).toHaveLength(3);
    expect(provider.requests[2]?.messages[1]?.content).toContain(
      'Notes on part 1 of 2:\nnotes one',
    );
    expect(result.inputTokens).toBe(300);
  });

  it('tries once more when the JSON is broken, then gives up with an error', async () => {
    const retry = new FakeProvider([reply('not json'), reply(GOOD_REPLY)]);
    await expect(
      new TranscriptSummarizer({ provider: retry, model: 'm' }).summarize(chat),
    ).resolves.toBeDefined();

    const failing = new FakeProvider([reply('not json'), reply('still not json')]);
    await expect(
      new TranscriptSummarizer({ provider: failing, model: 'm' }).summarize(chat),
    ).rejects.toThrow('no note was written');
  });

  it('fails honestly when the model is cut off, empty or the chat has no text', async () => {
    const cut = new FakeProvider([reply(GOOD_REPLY, { finishReason: 'length' })]);
    await expect(
      new TranscriptSummarizer({ provider: cut, model: 'm' }).summarize(chat),
    ).rejects.toThrow('cut off');

    const empty = new FakeProvider([reply('  ')]);
    await expect(
      new TranscriptSummarizer({ provider: empty, model: 'm' }).summarize(chat),
    ).rejects.toThrow('no text');

    const none = new FakeProvider([]);
    await expect(
      new TranscriptSummarizer({ provider: none, model: 'm' }).summarize({ ...chat, messages: [] }),
    ).rejects.toThrow('no text to summarize');
  });
});

describe('estimateInputTokens', () => {
  it('grows with the size of the chat', () => {
    const small = estimateInputTokens(chat);
    const big = estimateInputTokens({
      ...chat,
      messages: [{ role: 'user', text: 'word '.repeat(2_000) }],
    });
    expect(big).toBeGreaterThan(small);
  });
});
