import { redactSecrets } from '@wisdum/domain';
import type { SecretKind, SecretScanOptions } from '@wisdum/domain';
import type { EmbeddingProvider, EmbeddingRequest, EmbeddingResult } from './embedding-provider.js';
import type { LlmCompletionRequest, LlmCompletionResult, LlmProvider } from './llm-provider.js';

/** What was removed, without the values: for the log. */
export interface SecretRedactionEvent {
  /** `request` is text on its way to the provider; `response` is what came back. */
  readonly direction: 'request' | 'response';
  readonly count: number;
  readonly kinds: readonly SecretKind[];
}

export interface SecretGuardOptions {
  /** Exact secrets to remove whatever their format, such as this server's own provider keys. */
  readonly knownSecrets?: readonly string[];
  /** Told each time something was removed. Never given the removed values. */
  readonly onRedacted?: (event: SecretRedactionEvent) => void;
}

/**
 * Wraps the configured model so no credential leaves the server in a prompt, and none comes back
 * in a reply (ADR 0026). Every message is redacted before the request is sent; the reply's text
 * and tool-call arguments are redacted before anyone reads them.
 */
export class SecretGuardLlmProvider implements LlmProvider {
  constructor(
    private readonly inner: LlmProvider,
    private readonly options: SecretGuardOptions = {},
  ) {}

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResult> {
    const scan = scanOptions(this.options);
    const sentKinds: SecretKind[] = [];
    const messages = request.messages.map((message) => {
      const redacted = redactSecrets(message.content, scan);
      if (redacted.findings.length === 0) return message;
      sentKinds.push(...redacted.findings.map((finding) => finding.kind));
      return { ...message, content: redacted.text };
    });
    report(this.options, 'request', sentKinds);

    const result = await this.inner.complete(
      sentKinds.length > 0 ? { ...request, messages } : request,
    );

    const receivedKinds: SecretKind[] = [];
    const clean = (text: string): string => {
      const redacted = redactSecrets(text, scan);
      receivedKinds.push(...redacted.findings.map((finding) => finding.kind));
      return redacted.text;
    };
    const content = clean(result.content);
    const toolCalls = result.toolCalls.map((call) => ({
      ...call,
      argumentsJson: clean(call.argumentsJson),
    }));
    report(this.options, 'response', receivedKinds);
    return receivedKinds.length > 0 ? { ...result, content, toolCalls } : result;
  }
}

/**
 * Wraps an embedding model that runs at a vendor, so text sent to be embedded carries no
 * credential either.
 */
export class SecretGuardEmbeddingProvider implements EmbeddingProvider {
  constructor(
    private readonly inner: EmbeddingProvider,
    private readonly options: SecretGuardOptions = {},
  ) {}

  embed(request: EmbeddingRequest): Promise<EmbeddingResult> {
    const scan = scanOptions(this.options);
    const kinds: SecretKind[] = [];
    const input = request.input.map((text) => {
      const redacted = redactSecrets(text, scan);
      kinds.push(...redacted.findings.map((finding) => finding.kind));
      return redacted.text;
    });
    report(this.options, 'request', kinds);
    return this.inner.embed(kinds.length > 0 ? { ...request, input } : request);
  }
}

function scanOptions(options: SecretGuardOptions): SecretScanOptions {
  return { knownSecrets: options.knownSecrets ?? [] };
}

function report(
  options: SecretGuardOptions,
  direction: SecretRedactionEvent['direction'],
  kinds: readonly SecretKind[],
): void {
  if (kinds.length > 0) options.onRedacted?.({ direction, count: kinds.length, kinds });
}
