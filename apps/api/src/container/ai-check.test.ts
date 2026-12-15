import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LlmCompletionRequest, LlmCompletionResult, LlmProvider } from '@wisdum/platform-ai';
import {
  RECHECK_DELAYS_MS,
  checkAiProvider,
  describeAiFailure,
  isTemporaryAiFailure,
  watchAiProvider,
} from './ai-check.js';
import type { AiCheck } from './ai-check.js';

const ANSWER: LlmCompletionResult = {
  content: 'OK',
  toolCalls: [],
  inputTokens: 1,
  outputTokens: 1,
  finishReason: 'stop',
};

function provider(
  complete: (request: LlmCompletionRequest) => Promise<LlmCompletionResult>,
): LlmProvider {
  return { complete };
}

function failing(status: number | undefined, message: string): LlmProvider {
  return provider(() =>
    Promise.reject(Object.assign(new Error(message), status === undefined ? {} : { status })),
  );
}

const target = (llm: LlmProvider, extra: Record<string, unknown> = {}) => ({
  provider: llm,
  model: 'a-model',
  name: 'anthropic',
  ...extra,
});

describe('checkAiProvider', () => {
  it('is ok when the provider answers, and asks only one tiny question', async () => {
    const seen: LlmCompletionRequest[] = [];
    const result = await checkAiProvider(
      target(
        provider((request) => {
          seen.push(request);
          return Promise.resolve(ANSWER);
        }),
      ),
    );

    expect(result.status).toBe('ok');
    expect(seen).toHaveLength(1);
    expect(seen[0]?.model).toBe('a-model');
    expect(seen[0]?.maxOutputTokens).toBeLessThanOrEqual(256);
  });

  it('is ok even when the answer is empty, because the key and model were accepted', async () => {
    const result = await checkAiProvider(
      target(provider(() => Promise.resolve({ ...ANSWER, content: '', finishReason: 'length' }))),
    );

    expect(result.status).toBe('ok');
  });

  it('tells a rejected key which setting to fix', async () => {
    const result = await checkAiProvider(target(failing(401, 'invalid x-api-key')));

    expect(result).toEqual({
      status: 'failed',
      message: 'anthropic rejected the credentials. Check ANTHROPIC_API_KEY in .env, then restart.',
      temporary: false,
    });
  });

  it('lists the models the key can use when the configured one is not found', async () => {
    const result = await checkAiProvider(
      target(failing(404, 'model: a-model'), {
        listModels: () => Promise.resolve(['m-one', 'm-two']),
      }),
    );

    expect(result.status).toBe('failed');
    expect((result as { message: string }).message).toContain('no model called "a-model"');
    expect((result as { message: string }).message).toContain('REASONING_LLM_MODEL');
    expect((result as { message: string }).message).toContain('m-one, m-two');
  });

  it('still reports the missing model when listing models fails', async () => {
    const result = await checkAiProvider(
      target(failing(404, 'nope'), { listModels: () => Promise.reject(new Error('boom')) }),
    );

    expect((result as { message: string }).message).toContain('no model called');
  });

  it('asks for a model when none is configured, with the models available', async () => {
    const result = await checkAiProvider({
      provider: provider(() =>
        Promise.reject(
          new Error('No Gemini model is set. Set REASONING_LLM_MODEL to a model your key can use.'),
        ),
      ),
      model: '',
      name: 'gemini',
      listModels: () => Promise.resolve(['gemini-x']),
    });

    expect((result as { message: string }).message).toContain('REASONING_LLM_MODEL');
    expect((result as { message: string }).message).toContain('gemini-x');
  });

  it('explains a rate limit or an empty account', async () => {
    const result = await checkAiProvider(target(failing(429, 'rate limit exceeded')));

    expect((result as { message: string }).message).toContain(
      'rate limited, out of credit, or over its quota',
    );
  });

  it('calls a provider that has not answered in time slow, not failed', async () => {
    const result = await checkAiProvider(target(provider(() => new Promise(() => undefined))), 20);

    expect(result.status).toBe('slow');
    expect((result as { message: string }).message).toContain(
      'anthropic did not answer a one-word test within',
    );
  });

  it('still reports a refusal that arrives before the time is up as a failure', async () => {
    const result = await checkAiProvider(target(failing(401, 'invalid x-api-key')), 1_000);

    expect(result.status).toBe('failed');
  });

  it('explains an unreachable provider', async () => {
    const result = await checkAiProvider(
      target(failing(undefined, 'fetch failed: ECONNREFUSED 127.0.0.1:11434')),
    );

    expect((result as { message: string }).message).toContain('Could not reach anthropic');
  });

  it('says a retired model is gone, and lists what is available, when the provider answers 410', async () => {
    const result = await checkAiProvider({
      ...target(
        failing(
          410,
          "410 The model 'meta/llama-3.3-70b-instruct' has reached its end of life and is no longer available.",
        ),
        { name: 'nvidia-nim', model: 'meta/llama-3.3-70b-instruct' },
      ),
      listModels: () => Promise.resolve(['nvidia/nemotron-3-super-120b-a12b']),
    });

    const message = (result as { message: string }).message;
    expect(message).toContain('has retired the model "meta/llama-3.3-70b-instruct"');
    expect(message).toContain('REASONING_LLM_MODEL');
    expect(message).toContain('nvidia/nemotron-3-super-120b-a12b');
  });

  it('explains an unreachable server when the SDK reports only "Connection error."', async () => {
    const result = await checkAiProvider(target(failing(undefined, 'Connection error.')));

    expect((result as { message: string }).message).toContain('Could not reach anthropic');
  });

  it('recognises Gemini reporting a bad key as a 400 with a message', async () => {
    const result = await checkAiProvider(
      target(
        failing(400, 'Gemini API error (400): API key not valid. Please pass a valid API key.'),
      ),
    );

    expect((result as { message: string }).message).toContain('rejected the credentials');
  });

  it('reads the status out of a provider message when the error carries none', async () => {
    const result = await checkAiProvider(
      target(failing(undefined, 'Gemini API error (403): API key not valid')),
    );

    expect((result as { message: string }).message).toContain('rejected the credentials');
  });
});

describe('describeAiFailure', () => {
  it('names the setting for each provider', () => {
    expect(
      describeAiFailure(Object.assign(new Error('x'), { status: 401 }), {
        name: 'openai',
        model: 'm',
      }),
    ).toContain('OPENAI_API_KEY');
    expect(
      describeAiFailure(Object.assign(new Error('x'), { status: 401 }), {
        name: 'gemini',
        model: 'm',
      }),
    ).toContain('GEMINI_API_KEY');
    expect(
      describeAiFailure(Object.assign(new Error('Authorization failed'), { status: 403 }), {
        name: 'nvidia-nim',
        model: 'm',
      }),
    ).toContain('NVIDIA_API_KEY');
  });

  it('never returns an empty message', () => {
    expect(
      describeAiFailure(new Error(''), { name: 'anthropic', model: 'm' }).length,
    ).toBeGreaterThan(10);
  });
});

describe('isTemporaryAiFailure', () => {
  const error = (status: number | undefined, message: string): Error =>
    Object.assign(new Error(message), status === undefined ? {} : { status });

  it('treats a rate limit, a used-up quota, a busy server and no connection as temporary', () => {
    expect(isTemporaryAiFailure(error(429, 'You exceeded your current quota'))).toBe(true);
    expect(isTemporaryAiFailure(error(503, 'overloaded'))).toBe(true);
    expect(isTemporaryAiFailure(error(undefined, 'Gemini API error (503): high demand'))).toBe(
      true,
    );
    expect(
      isTemporaryAiFailure(error(undefined, 'fetch failed: ECONNREFUSED 127.0.0.1:11434')),
    ).toBe(true);
  });

  it('treats a rejected key, a missing or retired model and a bad request as needing a fix', () => {
    expect(isTemporaryAiFailure(error(401, 'invalid x-api-key'))).toBe(false);
    expect(isTemporaryAiFailure(error(404, 'model not found'))).toBe(false);
    expect(isTemporaryAiFailure(error(410, 'gone'))).toBe(false);
    expect(
      isTemporaryAiFailure(error(400, 'API key not valid. Please pass a valid API key.')),
    ).toBe(false);
    expect(
      isTemporaryAiFailure(error(undefined, 'No Gemini model is set. Set REASONING_LLM_MODEL')),
    ).toBe(false);
  });
});

describe('watchAiProvider', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A provider that gives each answer in turn, then keeps giving the last one: an error to throw, or OK. */
  function answering(answers: (Error | 'ok')[]): { llm: LlmProvider; calls: () => number } {
    let calls = 0;
    const llm = provider(() => {
      const answer = answers[Math.min(calls, answers.length - 1)];
      calls += 1;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(ANSWER);
    });
    return { llm, calls: () => calls };
  }

  const quota = (): Error =>
    Object.assign(new Error('You exceeded your current quota'), { status: 429 });
  const firstDelay = RECHECK_DELAYS_MS[0] ?? 0;

  it('checks a temporary failure again by itself, and stops once the provider answers', async () => {
    vi.useFakeTimers();
    const { llm, calls } = answering([quota(), 'ok']);
    const seen: AiCheck[] = [];
    const stop = watchAiProvider(target(llm), (check) => seen.push(check));

    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ status: 'failed', temporary: true });
    expect(Date.parse((seen[0] as { recheckAt: string }).recheckAt) - Date.now()).toBe(firstDelay);

    await vi.advanceTimersByTimeAsync(firstDelay);
    expect(calls()).toBe(2);
    expect(seen.at(-1)?.status).toBe('ok');

    await vi.advanceTimersByTimeAsync(60 * 60_000);
    stop();
    expect(calls()).toBe(2);
  });

  it('waits longer after each failure, up to the longest wait', async () => {
    vi.useFakeTimers();
    const { llm } = answering([quota()]);
    const waits: number[] = [];
    const stop = watchAiProvider(target(llm), (check) => {
      if (check.status === 'failed' && check.recheckAt !== undefined) {
        waits.push(Date.parse(check.recheckAt) - Date.now());
      }
    });

    for (const delay of [0, ...RECHECK_DELAYS_MS, 15 * 60_000])
      await vi.advanceTimersByTimeAsync(delay);
    stop();

    expect(waits).toEqual([...RECHECK_DELAYS_MS, 15 * 60_000, 15 * 60_000]);
  });

  it('does not ask again when a setting must be fixed', async () => {
    vi.useFakeTimers();
    const { llm, calls } = answering([
      Object.assign(new Error('invalid x-api-key'), { status: 401 }),
    ]);
    const seen: AiCheck[] = [];
    const stop = watchAiProvider(target(llm), (check) => seen.push(check));

    await vi.advanceTimersByTimeAsync(60 * 60_000);
    stop();

    expect(calls()).toBe(1);
    expect(seen).toEqual([expect.objectContaining({ status: 'failed', temporary: false })]);
    expect(seen[0]).not.toHaveProperty('recheckAt');
  });

  it('asks nothing more once stopped', async () => {
    vi.useFakeTimers();
    const { llm, calls } = answering([quota()]);
    const stop = watchAiProvider(target(llm), () => undefined);

    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(60 * 60_000);

    expect(calls()).toBe(1);
  });

  it('gives a slow provider five more minutes, as before', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const llm = provider(() => {
      calls += 1;
      return calls === 1
        ? new Promise<LlmCompletionResult>(() => undefined)
        : new Promise<LlmCompletionResult>((resolve) => setTimeout(() => resolve(ANSWER), 60_000));
    });
    const seen: string[] = [];
    const stop = watchAiProvider(target(llm), (check) => seen.push(check.status));

    await vi.advanceTimersByTimeAsync(30_000);
    expect(seen).toEqual(['slow']);
    await vi.advanceTimersByTimeAsync(60_000);
    stop();

    expect(seen).toEqual(['slow', 'ok']);
  });
});
