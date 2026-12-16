import { describe, expect, it } from 'vitest';
import { ValidationError } from '@wisdum/errors';
import { SECRET_PLACEHOLDER } from '@wisdum/domain';
import { SecretGuard } from './secret-guard.js';

// Built at run time so no key-shaped literal sits in the repository.
const googleKey = ['AIza', 'Sy', 'B7x2K9mQ4vR8tL1nP6wZ3cF5hJ0dG', 'eUaY'].join('');
const serverKey = ['wisdum-custom-', 'Q7p2Lx9Rv4Kd'].join('');

describe('SecretGuard', () => {
  it('lets clean text through', () => {
    const guard = new SecretGuard();
    expect(() => guard.ensureNoSecrets([{ name: 'body', text: 'Plain notes.' }])).not.toThrow();
  });

  it('refuses a save with the kind and line, and never the value', () => {
    const guard = new SecretGuard();
    const save = (): void =>
      guard.ensureNoSecrets([
        { name: 'title', text: 'Setup' },
        { name: 'body', text: `Step one\nkey: ${googleKey}` },
      ]);
    expect(save).toThrow(ValidationError);
    expect(save).toThrow(
      'This looks like a Google API key on line 2 of the body. Remove it and save again.',
    );
    try {
      save();
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain(googleKey);
      expect((error as ValidationError).message).not.toContain(googleKey);
    }
  });

  it('says "them" for several secrets and tells a publisher what to do', () => {
    const guard = new SecretGuard();
    const publish = (): void =>
      guard.ensureNoSecrets([{ name: 'body', text: `${googleKey}\n${googleKey}` }], 'publish');
    expect(publish).toThrow(/Remove them before publishing\.$/);
  });

  it('catches the keys this server is configured with, whatever their format', () => {
    const guard = new SecretGuard([serverKey]);
    expect(() => guard.ensureNoSecrets([{ name: 'sample', text: `uses ${serverKey}` }])).toThrow(
      'This looks like an API key this server uses on line 1 of the sample.',
    );
    expect(guard.redact(`uses ${serverKey}`).text).toBe(`uses ${SECRET_PLACEHOLDER}`);
  });
});
