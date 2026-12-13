import { describe, expect, it } from 'vitest';
import { focusedExcerpt, termsFromConceptNames } from './focused-excerpt.js';

describe('termsFromConceptNames', () => {
  it('keeps the distinctive words, lowercased, once each', () => {
    expect(termsFromConceptNames(['Duplicate Resolution', 'the duplicate rows of Data'])).toEqual([
      'duplicate',
      'resolution',
      'rows',
      'data',
    ]);
  });

  it('drops short words, stop words and punctuation', () => {
    expect(termsFromConceptNames(['How to fix the ETL (nightly) job'])).toEqual(['nightly']);
  });
});

describe('focusedExcerpt', () => {
  const filler = (n: number): string =>
    `Unrelated paragraph ${String(n)} about something else entirely, long enough to take space. `
      .repeat(3)
      .trim();

  it('returns a source that fits the budget whole, trimmed', () => {
    expect(focusedExcerpt('  A short note about caching.  ', ['caching'], 500)).toBe(
      'A short note about caching.',
    );
  });

  it('picks the paragraphs about the terms out of a long source, and leaves the rest out', () => {
    const text = [
      filler(1),
      filler(2),
      'Retry storms: clients that retry without backoff turn a small outage into a large one.',
      filler(3),
      filler(4),
    ].join('\n\n');

    const excerpt = focusedExcerpt(text, ['retry', 'backoff'], 400);

    expect(excerpt).toContain('Retry storms: clients that retry without backoff');
    expect(excerpt).not.toContain('Unrelated paragraph 3');
    expect(excerpt.length).toBeLessThanOrEqual(400);
  });

  it('prefers the passages that mention more of the terms, and shows them in source order', () => {
    const text = [
      filler(1),
      'One mention of backoff only, in a middling paragraph that is still worth knowing about today.',
      filler(2),
      'Retry and backoff and jitter together: the paragraph that covers all three of the terms.',
      filler(3),
    ].join('\n\n');

    const excerpt = focusedExcerpt(text, ['retry', 'backoff', 'jitter'], 130);

    expect(excerpt).toContain('Retry and backoff and jitter together');
    expect(excerpt).not.toContain('One mention of backoff only');
  });

  it("marks where text was left out, and not at an end that is the source's own", () => {
    const text = [
      'Starts with the topic: caching decisions.',
      filler(1),
      filler(2),
      'Ends with the topic too: caching limits.',
    ].join('\n\n');

    const excerpt = focusedExcerpt(text, ['caching'], 160);

    expect(excerpt.startsWith('Starts with the topic')).toBe(true);
    expect(excerpt).toContain('\n\n[…]\n\n');
    expect(excerpt.endsWith('caching limits.')).toBe(true);
  });

  it('shows the start of a source that mentions none of the terms', () => {
    const text = `First sentence of the source. ${'More text goes here. '.repeat(100)}`;

    const excerpt = focusedExcerpt(text, ['absent'], 200);

    expect(excerpt.startsWith('First sentence of the source.')).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(200);
  });

  it('cuts a single huge paragraph at a sentence end inside the budget', () => {
    const text = `Caching is the topic. ${'A sentence about caching. '.repeat(200)}`;

    const excerpt = focusedExcerpt(text, ['caching'], 300);

    expect(excerpt.length).toBeLessThanOrEqual(300);
    expect(excerpt.endsWith('.')).toBe(true);
  });
});
