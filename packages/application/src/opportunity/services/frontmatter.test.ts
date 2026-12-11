import { describe, expect, it } from 'vitest';
import { fitFrontmatterField, fitFrontmatterList, splitFrontmatter } from './frontmatter.js';

const upper = (text: string): string => text.toUpperCase();

describe('splitFrontmatter', () => {
  it('finds the lines between the opening and closing "---" and keeps the rest', () => {
    expect(splitFrontmatter('---\ntitle: A\ntags: b\n---\n\nBody.')).toEqual({
      lines: ['title: A', 'tags: b'],
      rest: '\n\nBody.',
    });
  });

  it('finds none when the draft does not start with one', () => {
    expect(splitFrontmatter('Intro.\n---\ntitle: A\n---')).toBeUndefined();
    expect(splitFrontmatter('No frontmatter at all.')).toBeUndefined();
  });
});

describe('fitFrontmatterField', () => {
  it('changes only the named field, and keeps its quotes', () => {
    const draft = '---\ntitle: "a title"\nsubtitle: \'more\'\n---\nBody.';

    expect(fitFrontmatterField(draft, 'title', upper)).toBe(
      '---\ntitle: "A TITLE"\nsubtitle: \'more\'\n---\nBody.',
    );
    expect(fitFrontmatterField(draft, 'subtitle', upper)).toBe(
      '---\ntitle: "a title"\nsubtitle: \'MORE\'\n---\nBody.',
    );
  });

  it('reads escaped quotes inside a double-quoted value and writes them back', () => {
    const draft = '---\ntitle: "The \\"best\\" setup"\n---\n';

    expect(fitFrontmatterField(draft, 'title', (text) => `${text}!`)).toBe(
      '---\ntitle: "The \\"best\\" setup!"\n---\n',
    );
  });

  it('returns the draft exactly as written when nothing changes or the field is missing', () => {
    const draft = '---\ntitle:   spaced out  \n---\nBody.';

    expect(fitFrontmatterField(draft, 'title', (text) => text)).toBe(draft);
    expect(fitFrontmatterField(draft, 'youtube_title', upper)).toBe(draft);
    expect(fitFrontmatterField('Body only.', 'title', upper)).toBe('Body only.');
  });
});

describe('fitFrontmatterList', () => {
  it('keeps the first items of an inline list', () => {
    expect(fitFrontmatterList('---\ntags: [a, b, c, d]\n---\nBody.', 'tags', 2)).toBe(
      '---\ntags: [a, b]\n---\nBody.',
    );
  });

  it('keeps the first items of a comma-separated value, quoted or not', () => {
    expect(fitFrontmatterList('---\ntags: a, b, c\n---\n', 'tags', 2)).toBe(
      '---\ntags: a, b\n---\n',
    );
    expect(fitFrontmatterList('---\ntags: "a, b, c"\n---\n', 'tags', 2)).toBe(
      '---\ntags: "a, b"\n---\n',
    );
  });

  it('keeps the first items of a list written one per line, and the fields after it', () => {
    const draft = '---\ntags:\n  - a\n  - b\n  - c\nsubtitle: x\n---\nBody.';

    expect(fitFrontmatterList(draft, 'tags', 2)).toBe(
      '---\ntags:\n  - a\n  - b\nsubtitle: x\n---\nBody.',
    );
  });

  it('returns a list that fits exactly as written', () => {
    const draft = '---\ntags: [ a,b ]\n---\n';

    expect(fitFrontmatterList(draft, 'tags', 2)).toBe(draft);
    expect(fitFrontmatterList('---\ntags:\n- a\n- b\n---\n', 'tags', 2)).toBe(
      '---\ntags:\n- a\n- b\n---\n',
    );
  });
});
