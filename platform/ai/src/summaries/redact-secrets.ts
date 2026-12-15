export interface RedactionResult {
  readonly text: string;
  /** How many secrets were replaced. */
  readonly count: number;
}

export const REDACTION_MARKER = '[REDACTED]';

type Replacer = (match: string, ...groups: string[]) => string;

interface Rule {
  readonly pattern: RegExp;
  readonly replace: Replacer;
}

const whole: Replacer = () => REDACTION_MARKER;

/** Keys that look like a name followed by a secret value. The value must look like a secret. */
const NAMED_SECRET =
  /\b([A-Za-z0-9_.-]*(?:key|secret|token|password|passwd|pwd|credential)[A-Za-z0-9_.-]*)(["']?\s*[:=]\s*)(["']?)([A-Za-z0-9_\-./+=]{8,})\3/gi;

const RULES: readonly Rule[] = [
  {
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    replace: whole,
  },
  { pattern: /\bsk-[A-Za-z0-9_-]{16,}/g, replace: whole },
  { pattern: /\bnvapi-[A-Za-z0-9_-]{16,}/g, replace: whole },
  { pattern: /\bAIza[0-9A-Za-z_-]{30,}/g, replace: whole },
  { pattern: /\bgh[pousr]_[A-Za-z0-9]{30,}/g, replace: whole },
  { pattern: /\bgithub_pat_[A-Za-z0-9_]{30,}/g, replace: whole },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/g, replace: whole },
  { pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, replace: whole },
  // JSON web tokens (broker and login tokens are usually these).
  { pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, replace: whole },
  {
    pattern: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{20,}/gi,
    replace: (matched, prefix = '') => `${prefix}${REDACTION_MARKER}`,
  },
  // Passwords inside web addresses: scheme://user:password@host
  {
    pattern: /(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:)([^\s/@]+)(@)/gi,
    replace: (matched, start = '', password, at = '') => `${start}${REDACTION_MARKER}${at}`,
  },
  {
    pattern: NAMED_SECRET,
    replace: (match, name = '', separator = '', quote = '', value = '') =>
      /\d/.test(value) || value.length >= 20
        ? `${name}${separator}${quote}${REDACTION_MARKER}${quote}`
        : match,
  },
];

/**
 * Best effort removal of secrets before text leaves the machine. It catches well-known key shapes
 * and `name = value` pairs, not everything. It is a safety net, not a promise.
 */
export function redactSecrets(text: string): RedactionResult {
  let count = 0;
  let current = text;
  for (const rule of RULES) {
    current = current.replace(rule.pattern, (...args: unknown[]) => {
      const groups = args.slice(0, -2).map((part) => (typeof part === 'string' ? part : ''));
      const [match = '', ...rest] = groups;
      const replaced = rule.replace(match, ...rest);
      if (replaced !== match) count += 1;
      return replaced;
    });
  }
  return { text: current, count };
}
