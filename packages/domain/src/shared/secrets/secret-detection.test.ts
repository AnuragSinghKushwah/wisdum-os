import { describe, expect, it } from 'vitest';
import {
  SECRET_PLACEHOLDER,
  containsSecrets,
  describeSecretFindings,
  findSecrets,
  redactSecrets,
} from './secret-detection.js';

/**
 * Test keys are built at run time from a seeded generator, so no key-shaped literal sits in the
 * repository for secret scanners to flag.
 */
function randomBody(length: number, seed: number, charset = ALPHANUMERIC): string {
  let state = seed;
  let out = '';
  for (let index = 0; index < length; index += 1) {
    state = (state * 1103515245 + 12345) % 2147483648;
    // The high bits: a power-of-two LCG's low bits repeat on short cycles.
    out += charset[Math.floor(state / 65536) % charset.length];
  }
  return out;
}
const ALPHANUMERIC = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const UPPER_DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const HEX = '0123456789abcdef';

const keys = {
  anthropic: `sk-ant-api03-${randomBody(60, 1)}`,
  openai: `sk-proj-${randomBody(48, 2)}`,
  google: `AIza${randomBody(35, 3)}`,
  github: `ghp_${randomBody(36, 4)}`,
  githubFineGrained: `github_pat_${randomBody(60, 5)}`,
  slack: `xoxb-${randomBody(12, 6, '0123456789')}-${randomBody(24, 7)}`,
  aws: `AKIA${randomBody(16, 8, UPPER_DIGITS)}`,
  nvidia: `nvapi-${randomBody(64, 9)}`,
  stripe: `sk_live_${randomBody(32, 10)}`,
  wisdum: `w_sk_${randomBody(48, 11, HEX)}`,
  jwt: `eyJ${randomBody(30, 12)}.eyJ${randomBody(60, 13)}.${randomBody(43, 14)}`,
};

describe('findSecrets', () => {
  it.each([
    ['anthropic-key', keys.anthropic],
    ['openai-key', keys.openai],
    ['google-api-key', keys.google],
    ['github-token', keys.github],
    ['github-token', keys.githubFineGrained],
    ['slack-token', keys.slack],
    ['aws-access-key', keys.aws],
    ['nvidia-key', keys.nvidia],
    ['stripe-key', keys.stripe],
    ['wisdum-api-key', keys.wisdum],
    ['jwt', keys.jwt],
  ])('finds a %s inside prose', (kind, key) => {
    const findings = findSecrets(`My notes for today.\nThe key is ${key} and it works.`);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind, line: 2 });
  });

  it('finds an AWS key id even when it holds no digit', () => {
    const letters = `AKIA${randomBody(16, 40, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')}`;
    expect(findSecrets(letters).map((finding) => finding.kind)).toEqual(['aws-access-key']);
  });

  it('reads an Anthropic key as Anthropic, not OpenAI', () => {
    expect(findSecrets(keys.anthropic).map((finding) => finding.kind)).toEqual(['anthropic-key']);
  });

  it('finds a private key block', () => {
    const block = [
      '-----BEGIN RSA PRIVATE KEY-----',
      randomBody(64, 20, `${ALPHANUMERIC}+/`),
      randomBody(64, 21, `${ALPHANUMERIC}+/`),
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');
    const findings = findSecrets(`deploy key:\n${block}\ndone`);
    expect(findings).toEqual([expect.objectContaining({ kind: 'private-key', line: 2 })]);
    expect(redactSecrets(`deploy key:\n${block}\ndone`).text).toBe(
      `deploy key:\n${SECRET_PLACEHOLDER}\ndone`,
    );
  });

  it('finds the password inside a connection string and removes only the password', () => {
    const password = randomBody(14, 22);
    const text = `DATABASE_URL=postgres://wisdum:${password}@db.internal:5432/wisdum`;
    const result = redactSecrets(text);
    expect(result.findings.map((finding) => finding.kind)).toEqual(['url-password']);
    expect(result.text).toBe(
      `DATABASE_URL=postgres://wisdum:${SECRET_PLACEHOLDER}@db.internal:5432/wisdum`,
    );
  });

  it('finds a random value given a secret-sounding name, and keeps the name', () => {
    const value = randomBody(32, 23);
    const result = redactSecrets(`DHAN_ACCESS_TOKEN=${value}\nclient_secret: "${value}x"`);
    expect(result.findings.map((finding) => finding.kind)).toEqual([
      'assigned-secret',
      'assigned-secret',
    ]);
    expect(result.text).toBe(
      `DHAN_ACCESS_TOKEN=${SECRET_PLACEHOLDER}\nclient_secret: "${SECRET_PLACEHOLDER}"`,
    );
  });

  it('finds a password written in a note', () => {
    expect(findSecrets('broker login\npassword: Trading@2026').map((f) => f.kind)).toEqual([
      'assigned-secret',
    ]);
  });

  it('finds a configured key whatever its format', () => {
    const configured = `custom-${randomBody(20, 24)}`;
    const findings = findSecrets(`use ${configured} here`, { knownSecrets: [configured] });
    expect(findings).toEqual([expect.objectContaining({ kind: 'known-secret' })]);
  });

  it('ignores configured values too short to be a key', () => {
    expect(findSecrets('the word abc appears', { knownSecrets: ['abc', ''] })).toEqual([]);
  });

  it('reports every secret, in order, with its line', () => {
    const text = `first ${keys.github}\nsecond\nthird ${keys.google}`;
    expect(findSecrets(text).map((finding) => [finding.kind, finding.line])).toEqual([
      ['github-token', 1],
      ['google-api-key', 3],
    ]);
  });
});

describe('findSecrets leaves examples and ordinary writing alone', () => {
  it.each([
    ['an OpenAI placeholder', 'Set OPENAI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxx in your .env'],
    ['a truncated key', 'It starts with sk-abc...xyz and is long.'],
    ['a named placeholder', 'api_key: YOUR_API_KEY'],
    ['an angle-bracket placeholder', 'Authorization: Bearer <token>'],
    ['an env reference', 'token: ${GITHUB_TOKEN}'],
    ['a template variable', 'secret = {{client_secret}}'],
    ['an env var name as a value', 'api_key = GEMINI_API_KEY'],
    ['the AWS documentation key', 'aws_access_key_id = AKIAIOSFODNN7EXAMPLE'],
    ['a connection string with a placeholder password', 'postgres://user:password@localhost/db'],
    ['a connection string without a password', 'postgres://localhost:5432/wisdum'],
    ['a plain link', 'Read https://example.com/docs/api-keys for details.'],
    ['a hyphenated phrase after sk-', 'I use sk-learn-for-beginners-and-traders as a tag.'],
    ['prose about tokens', 'The token: it expires after a day, so refresh it.'],
    ['prose about secrets', 'The secret: consistency beats intensity in trading.'],
    ['a password rule', 'password: at least eight characters'],
    ['Hinglish prose', 'Yaar, token: 5000rs ka loss hua, matlab risk management zaroori hai.'],
    ['a removed secret', `api_key=${SECRET_PLACEHOLDER}`],
  ])('ignores %s', (label, text) => {
    expect(findSecrets(text), label).toEqual([]);
  });
});

describe('redactSecrets', () => {
  it('returns the text unchanged when nothing is found', () => {
    const text = 'Nothing secret here.';
    expect(redactSecrets(text)).toEqual({ text, findings: [] });
  });

  it('replaces each secret and never leaves its value in the text', () => {
    const text = `a ${keys.openai} b ${keys.nvidia} c`;
    const result = redactSecrets(text);
    expect(result.text).toBe(`a ${SECRET_PLACEHOLDER} b ${SECRET_PLACEHOLDER} c`);
    expect(result.text).not.toContain(keys.openai);
    expect(result.text).not.toContain(keys.nvidia);
  });

  it('finds nothing in text it has already redacted', () => {
    const once = redactSecrets(`token=${randomBody(30, 30)} and ${keys.jwt}`).text;
    expect(containsSecrets(once)).toBe(false);
  });

  it('never puts the secret value in a finding', () => {
    for (const finding of findSecrets(`x ${keys.stripe} y`)) {
      expect(JSON.stringify(finding)).not.toContain(keys.stripe);
    }
  });
});

describe('describeSecretFindings', () => {
  it('names the kind and line, not the value', () => {
    const findings = findSecrets(`line one\n${keys.github}`);
    const message = describeSecretFindings(findings, 'body');
    expect(message).toBe('This looks like a GitHub token on line 2 of the body.');
    expect(message).not.toContain(keys.github);
  });

  it('lists up to three findings and counts the rest', () => {
    const text = [keys.github, keys.google, keys.aws, keys.slack, keys.nvidia].join('\n');
    expect(describeSecretFindings(findSecrets(text))).toBe(
      'This looks like a GitHub token on line 1, a Google API key on line 2 and an AWS access key on line 3, and 2 more.',
    );
  });
});
