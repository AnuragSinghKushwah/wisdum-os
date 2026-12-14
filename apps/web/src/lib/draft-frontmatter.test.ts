import { describe, expect, it } from 'vitest';
import { fieldLabel, fieldText, readDraftFrontmatter } from './draft-frontmatter';

describe('readDraftFrontmatter', () => {
  it('reads a Medium article: title, subtitle and tags written as a list', () => {
    const { fields, body } = readDraftFrontmatter(
      [
        '---',
        'title: Does Buying Pullbacks Work?',
        'subtitle: "A backtest on 40 stocks"',
        'tags:',
        '  - Trading',
        "  - 'Stock Market'",
        '---',
        '',
        'I wanted to know.',
      ].join('\n'),
    );

    expect(fields).toEqual([
      { key: 'title', value: 'Does Buying Pullbacks Work?' },
      { key: 'subtitle', value: 'A backtest on 40 stocks' },
      { key: 'tags', value: ['Trading', 'Stock Market'] },
    ]);
    expect(body).toBe('I wanted to know.');
  });

  it("reads a short video's YouTube title", () => {
    const { fields } = readDraftFrontmatter(
      '---\nyoutube_title: Backtest: The Look-Ahead Mistake\n---\n\n## Script',
    );

    expect(fields).toEqual([{ key: 'youtube_title', value: 'Backtest: The Look-Ahead Mistake' }]);
    expect(fieldLabel('youtube_title')).toBe('YouTube title');
  });

  it('reads a list written on one line', () => {
    const { fields } = readDraftFrontmatter('---\ntags: [a, "b c"]\n---\nText');

    expect(fields).toEqual([{ key: 'tags', value: ['a', 'b c'] }]);
    expect(fieldText(['a', 'b c'])).toBe('a, b c');
  });

  it('keeps a body that has no front matter, or a later --- line, as it is', () => {
    expect(readDraftFrontmatter('Just a post.\n---\nmore')).toEqual({
      fields: [],
      body: 'Just a post.\n---\nmore',
    });
    expect(readDraftFrontmatter('---\ntitle: T\n---\nOne\n\n---\n\nTwo').body).toBe(
      'One\n\n---\n\nTwo',
    );
  });

  it('leaves out empty fields and shows unknown ones under their own name', () => {
    const { fields } = readDraftFrontmatter('---\ntitle:\nreading_time: 3 min\n---\nText');

    expect(fields).toEqual([{ key: 'reading_time', value: '3 min' }]);
    expect(fieldLabel('reading_time')).toBe('reading time');
  });
});
