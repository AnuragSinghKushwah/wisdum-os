import { describe, expect, it } from 'vitest';
import { SECRET_PLACEHOLDER } from '@wisdum/domain';
import type { EmbeddingProvider, EmbeddingRequest } from './embedding-provider.js';
import type { LlmCompletionRequest, LlmCompletionResult, LlmProvider } from './llm-provider.js';
import { SecretGuardEmbeddingProvider, SecretGuardLlmProvider } from './secret-guard-provider.js';
import type { SecretRedactionEvent } from './secret-guard-provider.js';

// Built at run time so no key-shaped literal sits in the repository.
const nvidiaKey = ['nvapi-', 'Xq7Lm2Rv9Kp4Td8Wz1Nc6Hb3Fs5Jg0YeUa'].join('');
const serverKey = ['local-', 'secret-', '9fK2xQ7mL4pR'].join('');

class RecordingLlm implements LlmProvider {
  readonly requests: LlmCompletionRequest[] = [];
  constructor(private readonly reply: Partial<LlmCompletionResult> = {}) {}
  complete(request: LlmCompletionRequest): Promise<LlmCompletionResult> {
    this.requests.push(request);
    return Promise.resolve({
      content: 'ok',
      toolCalls: [],
      inputTokens: 1,
      outputTokens: 1,
      finishReason: 'stop',
      ...this.reply,
    });
  }
}

const request = (content: string): LlmCompletionRequest => ({
  model: 'test-model',
  messages: [
    { role: 'system', content: 'You write drafts.' },
    { role: 'user', content },
  ],
});

describe('SecretGuardLlmProvider', () => {
  it('removes secrets from every message before the provider sees them', async () => {
    const inner = new RecordingLlm();
    const events: SecretRedactionEvent[] = [];
    const guard = new SecretGuardLlmProvider(inner, {
      knownSecrets: [serverKey],
      onRedacted: (event) => events.push(event),
    });

    await guard.complete(request(`notes: ${nvidiaKey}\nand ${serverKey}`));

    const sent = inner.requests[0]?.messages[1]?.content ?? '';
    expect(sent).toBe(`notes: ${SECRET_PLACEHOLDER}\nand ${SECRET_PLACEHOLDER}`);
    expect(JSON.stringify(inner.requests)).not.toContain(nvidiaKey);
    expect(JSON.stringify(inner.requests)).not.toContain(serverKey);
    expect(events).toEqual([
      { direction: 'request', count: 2, kinds: ['nvidia-key', 'known-secret'] },
    ]);
    expect(JSON.stringify(events)).not.toContain(nvidiaKey);
  });

  it('passes a clean request through untouched', async () => {
    const inner = new RecordingLlm();
    const clean = request('Nothing secret.');
    await new SecretGuardLlmProvider(inner).complete(clean);
    expect(inner.requests[0]).toBe(clean);
  });

  it('removes secrets from the reply text and tool-call arguments', async () => {
    const inner = new RecordingLlm({
      content: `Use ${nvidiaKey} to start.`,
      toolCalls: [{ toolName: 'save', argumentsJson: JSON.stringify({ key: nvidiaKey }) }],
    });
    const events: SecretRedactionEvent[] = [];
    const result = await new SecretGuardLlmProvider(inner, {
      onRedacted: (event) => events.push(event),
    }).complete(request('Write a draft.'));

    expect(result.content).toBe(`Use ${SECRET_PLACEHOLDER} to start.`);
    expect(JSON.parse(result.toolCalls[0]?.argumentsJson ?? '{}')).toEqual({
      key: SECRET_PLACEHOLDER,
    });
    expect(events.map((event) => event.direction)).toEqual(['response']);
  });
});

describe('SecretGuardEmbeddingProvider', () => {
  it('removes secrets from text before it is embedded', async () => {
    const seen: EmbeddingRequest[] = [];
    const inner: EmbeddingProvider = {
      embed: (embedRequest) => {
        seen.push(embedRequest);
        return Promise.resolve({ vectors: [[0]], dimensions: 1, tokensUsed: 1 });
      },
    };
    await new SecretGuardEmbeddingProvider(inner).embed({
      model: 'm',
      input: [`chunk with ${nvidiaKey}`, 'clean chunk'],
    });
    expect(seen[0]?.input).toEqual([`chunk with ${SECRET_PLACEHOLDER}`, 'clean chunk']);
  });
});
