import { describe, expect, it } from 'vitest';
import { configuredSecrets } from './configured-secrets.js';

describe('configuredSecrets', () => {
  it('collects credential-named values and passwords inside URLs', () => {
    const secrets = configuredSecrets({
      GEMINI_API_KEY: 'gemini-value-0123456789',
      JWT_SECRET: 'jwt-value-abcdefghijkl',
      SLACK_BOT_TOKEN: 'slack-value-0123456789',
      DATABASE_URL: 'postgres://wisdum:db-pass-9x7@localhost:5432/wisdum',
      REDIS_URL: 'redis://localhost:6379',
    });
    expect([...secrets].sort()).toEqual(
      [
        'db-pass-9x7',
        'gemini-value-0123456789',
        'jwt-value-abcdefghijkl',
        'slack-value-0123456789',
      ].sort(),
    );
  });

  it('skips short, empty, spaced and non-secret values', () => {
    expect(
      configuredSecrets({
        NVIDIA_API_KEY: 'not-required',
        OPENAI_API_KEY: '',
        SOME_TOKEN: 'has a space in it here',
        NODE_ENV: 'development-environment',
        DATABASE_URL: 'postgres://user:pw@localhost/db',
        BROKEN_URL: 'not a url',
      }),
    ).toEqual([]);
  });
});
