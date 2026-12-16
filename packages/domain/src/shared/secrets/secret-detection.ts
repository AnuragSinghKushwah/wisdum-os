/**
 * Finds credentials in text: API keys, tokens, private keys and passwords (ADR 0026).
 *
 * Pure code, shared by the application layer (which refuses to save or publish content holding a
 * secret) and the AI runtime (which removes secrets from every request before it leaves the
 * server). A finding records what kind of secret it is and where, never the secret itself.
 */

export type SecretKind =
  | 'anthropic-key'
  | 'openai-key'
  | 'google-api-key'
  | 'github-token'
  | 'slack-token'
  | 'aws-access-key'
  | 'nvidia-key'
  | 'stripe-key'
  | 'wisdum-api-key'
  | 'private-key'
  | 'jwt'
  | 'url-password'
  | 'assigned-secret'
  | 'known-secret';

export interface SecretFinding {
  readonly kind: SecretKind;
  /** Plain name of the kind, for messages ("GitHub token"). */
  readonly label: string;
  /** 1-based line the secret starts on. */
  readonly line: number;
  /** Character offsets of the secret in the scanned text, end exclusive. */
  readonly start: number;
  readonly end: number;
}

export interface SecretScanOptions {
  /**
   * Exact secrets to look for whatever their format, such as the AI provider keys this server is
   * configured with. Values shorter than 8 characters are ignored.
   */
  readonly knownSecrets?: readonly string[];
}

export interface RedactionResult {
  readonly text: string;
  readonly findings: readonly SecretFinding[];
}

/** What a removed secret is replaced with. */
export const SECRET_PLACEHOLDER = '[secret removed]';

const LABELS: Readonly<Record<SecretKind, string>> = {
  'anthropic-key': 'Anthropic API key',
  'openai-key': 'OpenAI API key',
  'google-api-key': 'Google API key',
  'github-token': 'GitHub token',
  'slack-token': 'Slack token',
  'aws-access-key': 'AWS access key',
  'nvidia-key': 'NVIDIA API key',
  'stripe-key': 'Stripe key',
  'wisdum-api-key': 'Wisdum API key',
  'private-key': 'private key',
  jwt: 'access token (JWT)',
  'url-password': 'password inside a link',
  'assigned-secret': 'password or secret',
  'known-secret': 'API key this server uses',
};

interface KeyPattern {
  readonly kind: SecretKind;
  readonly pattern: RegExp;
  /** The part that must look random; defaults to the whole match. */
  readonly body?: (match: RegExpExecArray) => string;
  /**
   * Whether the body must mix letters and digits or cases. Off for fixed alphabets such as AWS key
   * ids, which are upper case and may by chance hold no digit.
   */
  readonly mixed?: boolean;
}

/**
 * Key formats with a fixed prefix. Order matters only for overlaps: the first pattern to claim a
 * range keeps it (Anthropic's `sk-ant-` before OpenAI's `sk-`).
 */
const KEY_PATTERNS: readonly KeyPattern[] = [
  {
    kind: 'private-key',
    pattern:
      /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----(?:[\s\S]*?-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|(?:\r?\n[A-Za-z0-9+/=]{16,})+)/g,
    body: () => 'private-key-block',
  },
  { kind: 'anthropic-key', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, body: (m) => m[0].slice(7) },
  {
    kind: 'openai-key',
    pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g,
    body: (m) => m[0].replace(/^sk-(?:proj-|svcacct-|admin-)?/, ''),
  },
  { kind: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g, body: (m) => m[0].slice(4) },
  {
    kind: 'github-token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/g,
    body: (m) => m[0].replace(/^(?:gh[pousr]_|github_pat_)/, ''),
  },
  { kind: 'slack-token', pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g, body: (m) => m[0].slice(5) },
  { kind: 'aws-access-key', pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, mixed: false },
  { kind: 'nvidia-key', pattern: /\bnvapi-[A-Za-z0-9_-]{20,}/g, body: (m) => m[0].slice(6) },
  {
    kind: 'stripe-key',
    pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g,
    body: (m) => m[0].replace(/^(?:sk|rk)_(?:live|test)_/, ''),
  },
  { kind: 'wisdum-api-key', pattern: /\bw_sk_[A-Za-z0-9]{16,}/g, body: (m) => m[0].slice(5) },
  {
    kind: 'jwt',
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  },
];

/** `scheme://user:password@host`: only the password is the secret. */
const URL_PASSWORD_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:([^\s@/'"]+)@/gi;

/**
 * A secret-sounding name assigned a value: `api_key = …`, `"token": "…"`, `password: …`.
 * Group 1 is the name, group 2 the value.
 */
const ASSIGNED_PATTERN =
  /\b([A-Za-z0-9_.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|auth[_-]?key|private[_-]?key)[A-Za-z0-9_.-]*)["']?\s*[:=]\s*["']?([^\s"'`,;)<>]+)/gi;

const PASSWORD_NAME = /(?:password|passwd|pwd)/i;

/** Words and shapes that mark a value as an example rather than a real secret. */
const PLACEHOLDER_MARKERS = [
  'xxxx',
  'example',
  'your_',
  'your-',
  'yourkey',
  'yourtoken',
  'yoursecret',
  'placeholder',
  'redacted',
  'dummy',
  'sample',
  'changeme',
  'change_me',
  'replace',
  'secret removed',
  '***',
  '...',
  '…',
  '${',
  '{{',
  '<',
  '>',
  '%s',
];

const PLACEHOLDER_WORDS = new Set([
  'password',
  'passwd',
  'pass',
  'pwd',
  'secret',
  'token',
  'apikey',
  'api_key',
  'key',
  'null',
  'none',
  'undefined',
  'true',
  'false',
  'required',
  'optional',
  'string',
  'hidden',
]);

/** Below this many bits per character a key body is too regular to be a real random key. */
const MIN_KEY_ENTROPY = 3.0;
/** A generic `token = …` value must be at least this long and this random. */
const MIN_ASSIGNED_LENGTH = 16;
const MIN_ASSIGNED_ENTROPY = 3.3;
const MIN_PASSWORD_LENGTH = 8;
const MIN_KNOWN_SECRET_LENGTH = 8;

/** Finds every secret in the text, in order of position. */
export function findSecrets(
  text: string,
  options: SecretScanOptions = {},
): readonly SecretFinding[] {
  const ranges: Omit<SecretFinding, 'line' | 'label'>[] = [];
  const claim = (kind: SecretKind, start: number, end: number): void => {
    if (end <= start) return;
    if (ranges.some((range) => start < range.end && range.start < end)) return;
    ranges.push({ kind, start, end });
  };

  for (const secret of options.knownSecrets ?? []) {
    const value = secret.trim();
    if (value.length < MIN_KNOWN_SECRET_LENGTH) continue;
    let from = text.indexOf(value);
    while (from !== -1) {
      claim('known-secret', from, from + value.length);
      from = text.indexOf(value, from + value.length);
    }
  }

  for (const { kind, pattern, body, mixed } of KEY_PATTERNS) {
    for (const match of text.matchAll(new RegExp(pattern.source, pattern.flags))) {
      const exec = match as RegExpExecArray;
      const value = body !== undefined ? body(exec) : exec[0];
      if (kind !== 'private-key' && looksLikePlaceholder(value, mixed !== false)) continue;
      claim(kind, exec.index, exec.index + exec[0].length);
    }
  }

  for (const match of text.matchAll(
    new RegExp(URL_PASSWORD_PATTERN.source, URL_PASSWORD_PATTERN.flags),
  )) {
    const password = match[1] ?? '';
    if (isPlaceholderValue(password)) continue;
    const end = match.index + match[0].length - 1; // the '@'
    claim('url-password', end - password.length, end);
  }

  for (const match of text.matchAll(new RegExp(ASSIGNED_PATTERN.source, ASSIGNED_PATTERN.flags))) {
    const name = match[1] ?? '';
    const value = match[2] ?? '';
    if (!isAssignedSecret(name, value)) continue;
    const end = match.index + match[0].length;
    claim('assigned-secret', end - value.length, end);
  }

  return ranges
    .sort((a, b) => a.start - b.start)
    .map((range) => ({ ...range, label: LABELS[range.kind], line: lineOf(text, range.start) }));
}

/** True when the text holds at least one secret. */
export function containsSecrets(text: string, options: SecretScanOptions = {}): boolean {
  return findSecrets(text, options).length > 0;
}

/** Replaces every secret with {@link SECRET_PLACEHOLDER}. */
export function redactSecrets(text: string, options: SecretScanOptions = {}): RedactionResult {
  const findings = findSecrets(text, options);
  if (findings.length === 0) return { text, findings };
  let redacted = '';
  let cursor = 0;
  for (const finding of findings) {
    redacted += text.slice(cursor, finding.start) + SECRET_PLACEHOLDER;
    cursor = finding.end;
  }
  redacted += text.slice(cursor);
  return { text: redacted, findings };
}

/**
 * A plain sentence naming what was found and where, never the value:
 * "Line 12 of the body looks like a GitHub token."
 */
export function describeSecretFindings(
  findings: readonly SecretFinding[],
  field: string | undefined = undefined,
): string {
  const where = (finding: SecretFinding): string =>
    field !== undefined ? `line ${finding.line} of the ${field}` : `line ${finding.line}`;
  const shown = findings
    .slice(0, 3)
    .map((finding) => `${article(finding.label)} on ${where(finding)}`);
  const more = findings.length > 3 ? `, and ${findings.length - 3} more` : '';
  const list =
    shown.length <= 1
      ? (shown[0] ?? '')
      : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
  return `This looks like ${list}${more}.`;
}

function article(label: string): string {
  return /^[aeiou]/i.test(label) ? `an ${label}` : `a ${label}`;
}

function lineOf(text: string, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset; index += 1) {
    if (text.charCodeAt(index) === 10) line += 1;
  }
  return line;
}

function isAssignedSecret(name: string, value: string): boolean {
  if (isPlaceholderValue(value)) return false;
  if (/^https?:\/\//i.test(value)) return false;
  if (PASSWORD_NAME.test(name)) {
    // A password needs only to be long enough and not a plain word: "hunter22!" is one, "required" is not.
    return value.length >= MIN_PASSWORD_LENGTH && /[0-9\W_]/.test(value) && /[A-Za-z]/.test(value);
  }
  return (
    value.length >= MIN_ASSIGNED_LENGTH &&
    characterClasses(value) >= 2 &&
    entropy(value) >= MIN_ASSIGNED_ENTROPY
  );
}

/**
 * A prefixed key's body is random: it mixes at least two of lower case, upper case and digits, and
 * is not too regular. That keeps hyphenated words such as "sk-learn-for-beginners" from counting.
 */
function looksLikePlaceholder(value: string, mixed: boolean): boolean {
  const alphanumericClasses = [/[a-z]/, /[A-Z]/, /[0-9]/].filter((pattern) =>
    pattern.test(value),
  ).length;
  return (
    isPlaceholderValue(value) ||
    (mixed && alphanumericClasses < 2) ||
    entropy(value) < MIN_KEY_ENTROPY
  );
}

function isPlaceholderValue(value: string): boolean {
  const lower = value.toLowerCase();
  if (PLACEHOLDER_WORDS.has(lower)) return true;
  if (/^(.)\1+$/.test(value)) return true;
  if (/^[A-Z][A-Z0-9_]*$/.test(value) && value.includes('_')) return true; // an env var name: API_KEY
  return PLACEHOLDER_MARKERS.some((marker) => lower.includes(marker));
}

function characterClasses(value: string): number {
  return [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((pattern) => pattern.test(value))
    .length;
}

/** Shannon entropy in bits per character. */
function entropy(value: string): number {
  if (value.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const character of value) counts.set(character, (counts.get(character) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const share = count / value.length;
    bits -= share * Math.log2(share);
  }
  return bits;
}
