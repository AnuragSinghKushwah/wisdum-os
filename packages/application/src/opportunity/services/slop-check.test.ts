import { describe, expect, it } from 'vitest';
import { findSlop } from './slop-check.js';

const labels = (text: string, options = {}): string[] =>
  findSlop(text, options).map((hit) => hit.label);

describe('findSlop', () => {
  it('finds stock AI phrases in their other forms, with the line they are on', () => {
    const hits = findSlop('First line.\nLet us delve into it. This is a Game-Changer.');
    expect(hits.map((hit) => [hit.label, hit.text, hit.line])).toEqual([
      ['delve', 'delve', 2],
      ['game-changer', 'Game-Changer', 2],
    ]);
  });

  it('leaves plain words alone outside their stock phrases', () => {
    expect(labels('I unlock my phone and look at the landscape.')).toEqual([]);
    expect(labels("In today's fast-paced world, unlock the power of charts.")).toEqual([
      "in today's fast-paced world",
      'unlock the power',
    ]);
  });

  it("finds the author's own never-use words, in Hindi too", () => {
    const hits = findSlop('Ye ekdum zabardast setup hai. Zabardast!', {
      neverUse: ['zabardast', ' '],
    });
    expect(hits.map((hit) => hit.text)).toEqual(['zabardast', 'Zabardast']);
    expect(hits.every((hit) => hit.kind === 'author')).toBe(true);
  });

  it("reports a never-use word that is also a stock phrase once, as the author's", () => {
    const hits = findSlop("Let's delve in. It is a game-changer.", {
      neverUse: ['delve', 'game-changer'],
    });
    expect(hits.map((hit) => [hit.kind, hit.text])).toEqual([
      ['author', 'delve'],
      ['author', 'game-changer'],
    ]);
  });

  it('skips a stock phrase that the author or the source uses', () => {
    const text = 'Use leverage carefully. It is a robust rule.';
    expect(labels(text)).toEqual(['leverage', 'robust']);
    expect(labels(text, { allowedText: 'The source says leverage can wipe you out.' })).toEqual([
      'robust',
    ]);
  });

  it('does not check front matter keys, links or code', () => {
    const draft = [
      '---',
      'robust: true',
      'description: A seamless guide',
      '---',
      'See https://example.com/delve-into-it and `leverage()`.',
      '```',
      'const pivotal = 1;',
      '```',
    ].join('\n');
    expect(labels(draft)).toEqual(['seamless']);
  });

  it('finds "it\'s not just X, it\'s Y"', () => {
    expect(labels("It's not just a chart, it's a way of thinking.")).toEqual([
      '"it\'s not just X, it\'s Y"',
    ]);
  });

  it('flags many em dashes, unless the author writes that many', () => {
    const text = 'Plan first — always. Size small — always. Exit fast — always. Done.';
    expect(labels(text)).toEqual(['too many em dashes (3)']);
    expect(
      labels(text, {
        habits: { emDashesPer100Words: 15, emojisPer100Words: 0, hashtagsPer100Words: 0 },
      }),
    ).toEqual([]);
  });

  it('flags emoji bullets for an author who does not use emojis', () => {
    const text = '✅ Plan first\n- 🚀 Size small';
    expect(labels(text)).toEqual(['emoji bullet', 'emoji bullet']);
    expect(
      labels(text, {
        habits: { emDashesPer100Words: 0, emojisPer100Words: 3, hashtagsPer100Words: 1 },
      }),
    ).toEqual([]);
  });

  it('flags hashtags only for an author whose samples have none', () => {
    const text = 'Plan first. #trading #discipline';
    expect(labels(text)).toEqual([]);
    expect(
      labels(text, {
        habits: { emDashesPer100Words: 0, emojisPer100Words: 0, hashtagsPer100Words: 0 },
      }),
    ).toEqual(['hashtag', 'hashtag']);
  });

  it('flags three or more questions in a row', () => {
    expect(labels('Why trade? Why now? Why you? Here is why.')).toEqual(['3 questions in a row']);
    expect(labels('Why trade? Here is why. Why now?')).toEqual([]);
  });
});
