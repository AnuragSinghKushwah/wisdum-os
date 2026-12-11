import type {
  LlmCompletionRequest,
  LlmCompletionResult,
  LlmFinishReason,
  LlmProvider,
} from './llm-provider.js';

export interface GeminiLlmProviderOptions {
  readonly apiKey?: string;
  readonly baseUrl?: string;
  /** Injected in tests; defaults to the global `fetch`. */
  readonly fetch?: typeof fetch;
  /**
   * How long to wait before each new try when Google answers "too many requests" (429), is briefly
   * unavailable (500, 502, 503, 504: "high demand" is common on the free tier), or cannot be reached.
   * Two tries after the first by default, as the OpenAI and Anthropic clients do. Tests pass zeros.
   */
  readonly retryDelaysMs?: readonly number[];
}

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [2_000, 8_000];
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

function wait(ms: number): Promise<void> {
  return ms <= 0 ? Promise.resolve() : new Promise((done) => setTimeout(done, ms));
}

/**
 * The models this key can use for text generation, as ids like `gemini-3.1-flash-lite`.
 * Used to help someone pick a model when theirs is missing or has been retired.
 */
/** Builds an error carrying the HTTP status and Google's own message rather than the raw JSON body. */
async function geminiError(response: Response, context = ''): Promise<Error> {
  const raw = await response.text();
  let message = raw.slice(0, 300);
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (typeof parsed.error?.message === 'string') message = parsed.error.message;
  } catch {
    // Not JSON: keep the start of the body.
  }
  return Object.assign(new Error(`Gemini API error (${response.status})${context}: ${message}`), {
    status: response.status,
  });
}

export async function listGeminiModels(
  apiKey: string,
  options: { readonly baseUrl?: string; readonly fetch?: typeof fetch } = {},
): Promise<readonly string[]> {
  const response = await (options.fetch ?? fetch)(`${options.baseUrl ?? DEFAULT_BASE_URL}/models`, {
    headers: { 'x-goog-api-key': apiKey },
  });
  if (!response.ok) {
    throw await geminiError(response, ' while listing models');
  }
  const data = (await response.json()) as {
    models?: { name?: string; supportedGenerationMethods?: string[] }[];
  };
  return (data.models ?? [])
    .filter((model) => model.supportedGenerationMethods?.includes('generateContent') === true)
    .map((model) => (model.name ?? '').replace(/^models\//, ''))
    .filter((name) => name.startsWith('gemini'));
}

export class GeminiLlmProvider implements LlmProvider {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly retryDelaysMs: readonly number[];

  constructor(options: GeminiLlmProviderOptions = {}) {
    this.apiKey = options.apiKey ?? process.env.GEMINI_API_KEY ?? '';
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.fetchImpl = options.fetch ?? fetch;
    this.retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletionResult> {
    if (!this.apiKey) {
      throw new Error('GEMINI_API_KEY is not set, so Gemini cannot be used.');
    }

    // No default: Gemini retires models on a schedule, so a built-in name goes stale.
    const modelName = request.model.replace(/^gemini\//, '');
    if (!modelName) {
      throw new Error(
        'No Gemini model is set. Set REASONING_LLM_MODEL to a model your key can use (see ai.google.dev/gemini-api/docs/models).',
      );
    }
    const systemInstruction = request.messages.find((m) => m.role === 'system')?.content;
    const contents = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    // The key goes in a header, not the URL, so it cannot end up in logs or error messages.
    const url = `${this.baseUrl}/models/${modelName}:generateContent`;
    const payload: Record<string, unknown> = {
      contents,
      generationConfig: {
        maxOutputTokens: request.maxOutputTokens ?? 2048,
        temperature: request.temperature ?? 0.7,
      },
    };

    if (systemInstruction) {
      payload.systemInstruction = {
        parts: [{ text: systemInstruction }],
      };
    }

    const response = await this.send(url, JSON.stringify(payload));

    if (!response.ok) {
      throw await geminiError(response);
    }

    const data = (await response.json()) as {
      candidates?: {
        content?: { parts?: { text?: string }[] };
        finishReason?: string;
      }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };

    const firstCandidate = data.candidates?.[0];
    const textOutput = firstCandidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    const finishReason: LlmFinishReason =
      firstCandidate?.finishReason === 'MAX_TOKENS' ? 'length' : 'stop';

    return {
      content: textOutput,
      toolCalls: [],
      inputTokens: data.usageMetadata?.promptTokenCount ?? 100,
      outputTokens: data.usageMetadata?.candidatesTokenCount ?? 100,
      finishReason,
    };
  }

  /**
   * Sends one request, trying again after a short wait when Google is briefly overloaded or out of
   * reach. Returns the last answer, good or bad, once the tries run out or the error will not go away.
   */
  private async send(url: string, body: string): Promise<Response> {
    for (let attempt = 0; ; attempt += 1) {
      const delay = this.retryDelaysMs[attempt];
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
          body,
        });
      } catch (error) {
        if (delay === undefined) throw error;
        await wait(delay);
        continue;
      }
      if (response.ok || delay === undefined || !RETRYABLE_STATUSES.has(response.status)) {
        return response;
      }
      // Read the refused answer's body so its connection is freed before the next try.
      await response.text().catch(() => '');
      await wait(delay);
    }
  }
}
