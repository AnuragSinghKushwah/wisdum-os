import type { LlmProvider } from '@wisdum/platform-ai';

/** The outcome of asking the configured AI provider one tiny question. */
export type AiCheck =
  | { status: 'pending' }
  | { status: 'ok'; latencyMs: number }
  /**
   * No answer in the time allowed. A wrong key or model is refused at once, so this usually means a
   * busy provider: drafts can still work, slowly. Not a failure.
   */
  | { status: 'slow'; message: string }
  /**
   * The provider refused or could not be reached. `temporary` is true for a rate limit, a used-up quota or
   * credit, an overloaded provider or a network problem: those clear without a change to the settings, so
   * the API asks again by itself at `recheckAt`. A wrong key or model is not temporary and is not asked again.
   */
  | { status: 'failed'; message: string; temporary: boolean; recheckAt?: string }
  /** The provider was supplied by the caller (a test), so nothing was asked of it. */
  | { status: 'skipped' };

export interface AiCheckTarget {
  readonly provider: LlmProvider;
  readonly model: string;
  /** Short provider name: `anthropic`, `openai`, `gemini`, `nvidia-nim` or `ollama`. */
  readonly name: string;
  /** Lists the models this account can use, to help when the configured one is missing. */
  readonly listModels?: () => Promise<readonly string[]>;
}

const SETTING_FOR_PROVIDER: Readonly<Record<string, string>> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  gemini: 'GEMINI_API_KEY',
  'nvidia-nim': 'NVIDIA_API_KEY',
  ollama: 'OLLAMA_HOST',
};

/** How long the start-up check waits before calling the provider slow. */
export const CHECK_TIMEOUT_MS = 30_000;
/** How long a second check waits after a slow first one, before the provider stays marked slow. */
export const LATE_CHECK_TIMEOUT_MS = 5 * 60_000;
/**
 * How long to wait before each new check after a temporary failure: a minute at first, for a per-minute
 * limit, then longer, and every 15 minutes from then on, for a daily quota that resets hours later.
 */
export const RECHECK_DELAYS_MS: readonly number[] = [
  60_000,
  2 * 60_000,
  5 * 60_000,
  10 * 60_000,
  15 * 60_000,
];
const MAX_LISTED_MODELS = 10;

function statusOf(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as { status?: unknown }).status;
    return typeof status === 'number' ? status : undefined;
  }
  return undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : String(error);
}

/** The HTTP status of a provider failure, from the error or, when it carries none, from its message. */
function httpStatusOf(error: unknown, raw: string): number | undefined {
  const found =
    statusOf(error) ??
    Number(/\((\d{3})\)|\b(?:status|answered)\s+(\d{3})\b/i.exec(raw)?.slice(1).find(Boolean));
  return Number.isNaN(found) ? undefined : found;
}

/**
 * Whether a provider failure clears by itself: a rate limit or used-up quota (429), a busy or broken
 * server (5xx, 408), or no connection. A rejected key, a missing or retired model, or a bad request
 * needs someone to change a setting, so it is not temporary.
 */
export function isTemporaryAiFailure(error: unknown): boolean {
  const raw = messageOf(error);
  const status = httpStatusOf(error, raw);
  if (status !== undefined) return status === 408 || status === 429 || status >= 500;
  return /quota|rate limit|overloaded|high demand|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|fetch failed|timed out|Could not reach|connection error/i.test(
    raw,
  );
}

/**
 * Turns a provider failure into something a person can act on: which setting
 * to fix, or what is wrong with the account, instead of a raw status code.
 */
export function describeAiFailure(
  error: unknown,
  target: Pick<AiCheckTarget, 'name' | 'model'>,
  availableModels: readonly string[] = [],
): string {
  const setting = SETTING_FOR_PROVIDER[target.name] ?? 'the provider settings';
  const raw = messageOf(error);
  const status = httpStatusOf(error, raw);
  const models =
    availableModels.length > 0
      ? ` Models this key can use include: ${availableModels.slice(0, MAX_LISTED_MODELS).join(', ')}.`
      : '';

  if (/REASONING_LLM_MODEL/.test(raw)) {
    return `${raw}${models}`;
  }
  if (
    status === 401 ||
    status === 403 ||
    /api key not valid|invalid api key|incorrect api key|invalid x-api-key/i.test(raw)
  ) {
    return `${target.name} rejected the credentials. Check ${setting} in .env, then restart.`;
  }
  if (status === 404) {
    return (
      `${target.name} has no model called "${target.model}" for this account. ` +
      `Set REASONING_LLM_MODEL in .env to one you can use, then restart.${models}`
    );
  }
  // 410 Gone: the model existed and has been switched off (NVIDIA's hosted catalog answers this way).
  if (status === 410) {
    return (
      `${target.name} has retired the model "${target.model}" and no longer serves it. ` +
      `Set REASONING_LLM_MODEL in .env to a current one, then restart.${models}`
    );
  }
  if (status === 429 || /quota|credit|billing|insufficient/i.test(raw)) {
    return `${target.name} refused the request: the account is rate limited, out of credit, or over its quota. (${raw.slice(0, 160)})`;
  }
  if (
    /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|timed out|Could not reach|connection error/i.test(
      raw,
    )
  ) {
    return `Could not reach ${target.name}: ${raw.slice(0, 200)}`;
  }
  return `${target.name} returned an error: ${raw.slice(0, 240)}${models}`;
}

/**
 * Asks the provider one tiny question to confirm the key and the model
 * actually work, so a problem shows up at start-up instead of on the first
 * draft. No answer within `timeoutMs` is reported as `slow`, not as a
 * failure. Never throws: every outcome is returned as an `AiCheck`.
 */
export async function checkAiProvider(
  target: AiCheckTarget,
  timeoutMs: number = CHECK_TIMEOUT_MS,
): Promise<AiCheck> {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  try {
    await Promise.race([
      target.provider.complete({
        model: target.model,
        messages: [{ role: 'user', content: 'Reply with the single word OK.' }],
        maxOutputTokens: 256,
      }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          reject(new Error('timed out waiting for a reply'));
        }, timeoutMs);
      }),
    ]);
    return { status: 'ok', latencyMs: Date.now() - started };
  } catch (error) {
    if (timedOut) {
      return {
        status: 'slow',
        message: `${target.name} did not answer a one-word test within ${String(Math.round(timeoutMs / 1000))} seconds.`,
      };
    }
    let available: readonly string[] = [];
    const missingModel =
      statusOf(error) === 404 ||
      statusOf(error) === 410 ||
      /REASONING_LLM_MODEL/.test(messageOf(error));
    if (missingModel && target.listModels !== undefined) {
      available = await target.listModels().catch(() => []);
    }
    return {
      status: 'failed',
      message: describeAiFailure(error, target, available),
      temporary: isTemporaryAiFailure(error),
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Checks the provider now and keeps the result up to date, passing every new result to `record`:
 * - no answer in 30 seconds is `slow`, and it is asked once more with five minutes to answer;
 * - a temporary failure (see `isTemporaryAiFailure`) is asked again after `RECHECK_DELAYS_MS`, until it
 *   answers or fails for a reason a setting must fix. The failure carries `recheckAt`, so a page can say
 *   when, and knows to look again.
 * Returns a function that stops any check still to come.
 */
export function watchAiProvider(
  target: AiCheckTarget,
  record: (check: AiCheck) => void,
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  const run = (timeoutMs: number): void => {
    void checkAiProvider(target, timeoutMs).then((result) => {
      if (stopped) return;
      if (result.status === 'slow' && timeoutMs < LATE_CHECK_TIMEOUT_MS) {
        record(result);
        run(LATE_CHECK_TIMEOUT_MS);
        return;
      }
      if (result.status === 'failed' && result.temporary) {
        const delay =
          RECHECK_DELAYS_MS[Math.min(failures, RECHECK_DELAYS_MS.length - 1)] ?? 15 * 60_000;
        failures += 1;
        record({ ...result, recheckAt: new Date(Date.now() + delay).toISOString() });
        timer = setTimeout(() => {
          run(CHECK_TIMEOUT_MS);
        }, delay);
        timer.unref();
        return;
      }
      record(result);
    });
  };
  run(CHECK_TIMEOUT_MS);
  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}
