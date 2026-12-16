import { describeSecretFindings, findSecrets, redactSecrets } from '@wisdum/domain';
import type { RedactionResult } from '@wisdum/domain';
import { ValidationError } from '@wisdum/errors';

/** A piece of text to check, named the way the author sees it ("body", "title", "sample"). */
export interface GuardedField {
  readonly name: string;
  readonly text: string;
}

/** What the author was doing, so the refusal tells them what to do next. */
export type GuardedAction = 'save' | 'publish';

/**
 * Keeps credentials out of content (ADR 0026). Refuses to save or publish text that holds an API
 * key, token, private key or password, naming the kind and line but never the value. Built with
 * the exact secrets the server is configured with, so those are caught whatever their format.
 */
export class SecretGuard {
  constructor(private readonly knownSecrets: readonly string[] = []) {}

  /** Throws a `ValidationError` for the first field that holds a secret. */
  ensureNoSecrets(fields: readonly GuardedField[], action: GuardedAction = 'save'): void {
    for (const field of fields) {
      const findings = findSecrets(field.text, { knownSecrets: this.knownSecrets });
      if (findings.length === 0) continue;
      const pronoun = findings.length > 1 ? 'them' : 'it';
      const next =
        action === 'publish'
          ? `Remove ${pronoun} before publishing.`
          : `Remove ${pronoun} and save again.`;
      throw new ValidationError(`${describeSecretFindings(findings, field.name)} ${next}`, {
        reason: 'secret_detected',
        field: field.name,
        findings: findings.map((finding) => ({ kind: finding.kind, line: finding.line })),
      });
    }
  }

  /** Replaces every secret in the text with a placeholder. */
  redact(text: string): RedactionResult {
    return redactSecrets(text, { knownSecrets: this.knownSecrets });
  }
}
