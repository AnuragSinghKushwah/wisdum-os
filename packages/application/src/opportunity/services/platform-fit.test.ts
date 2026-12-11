import { describe, expect, it } from 'vitest';
import {
  INSTAGRAM_CAPTION_LIMIT,
  YOUTUBE_TITLE_LIMIT,
  fitCaption,
  fitInstagramCaption,
  fitTitle,
  fitToPlatform,
} from './platform-fit.js';

const sentence = 'This sentence says one specific thing about the chart.';
const tags = (count: number): string =>
  Array.from({ length: count }, (_, index) => `#tag${String(index + 1)}`).join(' ');

describe('fitTitle', () => {
  it('returns a title that fits exactly as written', () => {
    const title = `  ${'a'.repeat(YOUTUBE_TITLE_LIMIT - 4)}  `;
    expect(fitTitle(title, YOUTUBE_TITLE_LIMIT)).toBe(title);
  });

  it('cuts a long title at a word break, without a dangling separator', () => {
    const title = `${'word '.repeat(19)}tail: and some more words here`;
    const fitted = fitTitle(title, YOUTUBE_TITLE_LIMIT);

    expect(fitted.length).toBeLessThanOrEqual(YOUTUBE_TITLE_LIMIT);
    expect(title.startsWith(fitted)).toBe(true);
    expect(fitted).not.toMatch(/[\s:]$/);
  });

  it('cuts a title with no spaces at the limit', () => {
    expect(fitTitle('x'.repeat(150), YOUTUBE_TITLE_LIMIT)).toBe('x'.repeat(YOUTUBE_TITLE_LIMIT));
  });

  it('takes out < and >, which YouTube refuses, even from a short title', () => {
    expect(fitTitle('Price <then> value', YOUTUBE_TITLE_LIMIT)).toBe('Price then value');
  });
});

describe('fitCaption', () => {
  it('returns a caption that fits exactly as written', () => {
    const caption = `${sentence}\n\n${tags(5)}`;
    expect(fitCaption(caption)).toBe(caption);
  });

  it('keeps the first five hashtags, even when they run over several lines', () => {
    expect(fitCaption(`${sentence}\n#a #b #c\n#d #e #f #g`)).toBe(`${sentence}\n\n#a #b #c #d #e`);
  });

  it('cuts a long caption at a sentence break and keeps its hashtags at the end', () => {
    const body = Array.from({ length: 60 }, () => sentence).join(' ');
    const fitted = fitCaption(`${body}\n\n${tags(3)}`);

    expect(fitted.length).toBeLessThanOrEqual(INSTAGRAM_CAPTION_LIMIT);
    expect(fitted.endsWith(`.\n\n${tags(3)}`)).toBe(true);
    expect(body.startsWith(fitted.split('\n\n')[0] ?? '')).toBe(true);
  });

  it('cuts a long caption with no hashtags to the limit', () => {
    const body = Array.from({ length: 60 }, () => sentence).join(' ');
    expect(fitCaption(body).length).toBeLessThanOrEqual(INSTAGRAM_CAPTION_LIMIT);
  });
});

describe('fitInstagramCaption', () => {
  it('fits only the caption section, and leaves the sections around it alone', () => {
    const draft = `## Script\n#not a tag line\n\n## Instagram caption\n${sentence}\n${tags(7)}\n\n## Notes\nKeep.`;

    expect(fitInstagramCaption(draft)).toBe(
      `## Script\n#not a tag line\n\n## Instagram caption\n${sentence}\n\n${tags(5)}\n\n## Notes\nKeep.`,
    );
  });

  it('returns a draft with no caption section exactly as written', () => {
    const draft = `## Script\n${sentence}\n${tags(9)}`;
    expect(fitInstagramCaption(draft)).toBe(draft);
  });
});

describe('fitToPlatform', () => {
  const longTitle = `${'word '.repeat(30)}end`;

  it('fits the title of a YouTube script and the tags of a Medium article', () => {
    const script = fitToPlatform('youtube_script', `---\ntitle: ${longTitle}\n---\nBody.`);
    const article = fitToPlatform('medium_article', '---\ntags: [a, b, c, d, e, f]\n---\nBody.');

    expect(/^title: (.*)$/m.exec(script)?.[1]?.length).toBeLessThanOrEqual(YOUTUBE_TITLE_LIMIT);
    expect(article).toBe('---\ntags: [a, b, c, d, e]\n---\nBody.');
  });

  it('still splits an X thread', () => {
    const thread = fitToPlatform('x_thread', `1/ Hook.\n\n2/ ${'Long sentence here. '.repeat(30)}`);
    expect(thread.split('\n\n').every((post) => post.length <= 280)).toBe(true);
  });

  it('leaves formats with no hard limit as they are', () => {
    const draft = `---\ntitle: ${longTitle}\ntags: [a, b, c, d, e, f]\n---\n${'x'.repeat(5000)}`;

    expect(fitToPlatform('blog_post', draft)).toBe(draft);
    expect(fitToPlatform('quora_answer', draft)).toBe(draft);
  });
});
