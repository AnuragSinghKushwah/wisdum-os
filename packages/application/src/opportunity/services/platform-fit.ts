import { fitFrontmatterField, fitFrontmatterList } from './frontmatter.js';
import { fitThread } from './x-thread.js';

/** The most characters YouTube accepts in a video title. `<` and `>` are not allowed in one. */
export const YOUTUBE_TITLE_LIMIT = 100;

/** The most characters Instagram accepts in a caption. */
export const INSTAGRAM_CAPTION_LIMIT = 2200;

/** Hashtags kept on a short video's caption: the most its format asks for, well inside Instagram's cap. */
export const SHORT_VIDEO_HASHTAG_LIMIT = 5;

/** The most tags Medium accepts on a story. */
export const MEDIUM_TAG_LIMIT = 5;

const CAPTION_HEADING = /^#{1,6}[ \t]*instagram caption[ \t]*:?[ \t]*$/im;
const NEXT_HEADING = /^#{1,6}[ \t]/m;

/**
 * Fits a draft to the hard limits of the platform it is for: what the platform would reject or cut
 * off. Models break these limits even when the prompt states them, so this is done in code, as
 * ADR 0021 decided for X. A draft that already fits comes back exactly as written. Nothing is
 * reworded or added: text past a limit is dropped at a word or sentence break.
 */
export function fitToPlatform(type: string, draft: string): string {
  switch (type) {
    case 'x_thread':
      return fitThread(draft);
    case 'youtube_script':
      return fitFrontmatterField(draft, 'title', (title) => fitTitle(title, YOUTUBE_TITLE_LIMIT));
    case 'short_video':
      return fitInstagramCaption(
        fitFrontmatterField(draft, 'youtube_title', (title) =>
          fitTitle(title, YOUTUBE_TITLE_LIMIT),
        ),
      );
    case 'medium_article':
      return fitFrontmatterList(draft, 'tags', MEDIUM_TAG_LIMIT);
    default:
      return draft;
  }
}

/**
 * Shortens a title to `limit` characters at a word break, and takes out `<` and `>`, which YouTube
 * refuses. A title that already fits and has neither comes back unchanged.
 */
export function fitTitle(title: string, limit: number): string {
  if (!/[<>]/.test(title) && title.length <= limit) return title;
  const clean = title.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const head = clean.slice(0, limit + 1);
  const space = head.lastIndexOf(' ');
  const kept = space > 0 ? head.slice(0, space) : clean.slice(0, limit);
  return kept.replace(/[\s,;:.|/–—-]+$/u, '');
}

function isHashtagLine(line: string): boolean {
  const words = line.trim().split(/\s+/);
  return line.trim().length > 0 && words.every((word) => word.startsWith('#'));
}

/** Cuts text to `budget` characters, at the last sentence or line end that fits, else at a word. */
function cutToBudget(text: string, budget: number): string {
  if (text.length <= budget) return text;
  const head = text.slice(0, budget + 1);
  let end = -1;
  for (const match of head.matchAll(/[.!?](?=\s)|\n/g)) {
    const stop = match.index + (match[0] === '\n' ? 0 : 1);
    if (stop <= budget) end = stop;
  }
  if (end <= 0) {
    const space = head.lastIndexOf(' ', budget);
    end = space > 0 ? space : budget;
  }
  return text.slice(0, end).trimEnd();
}

/**
 * Keeps a caption within Instagram's limit and its closing hashtags to the first
 * `SHORT_VIDEO_HASHTAG_LIMIT`. The hashtag lines stay at the end; when the caption is too long, its
 * text is cut at a sentence break to make room for them.
 */
export function fitCaption(caption: string): string {
  const lines = caption.split('\n');
  let split = lines.length;
  while (split > 0) {
    const line = lines[split - 1] ?? '';
    if (!isHashtagLine(line) && line.trim().length > 0) break;
    split -= 1;
  }
  const body = lines.slice(0, split).join('\n').trimEnd();
  const tags = [
    ...new Set(
      lines
        .slice(split)
        .join(' ')
        .split(/\s+/)
        .filter((word) => word.startsWith('#')),
    ),
  ];
  if (tags.length <= SHORT_VIDEO_HASHTAG_LIMIT && caption.length <= INSTAGRAM_CAPTION_LIMIT) {
    return caption;
  }

  const tagLine = tags.slice(0, SHORT_VIDEO_HASHTAG_LIMIT).join(' ');
  if (tagLine.length === 0) return cutToBudget(body, INSTAGRAM_CAPTION_LIMIT);
  const budget = INSTAGRAM_CAPTION_LIMIT - tagLine.length - 2;
  return `${cutToBudget(body, budget)}\n\n${tagLine}`;
}

/** Fits the "Instagram caption" section of a short video draft; a draft without one is unchanged. */
export function fitInstagramCaption(draft: string): string {
  const heading = CAPTION_HEADING.exec(draft);
  if (heading === null) return draft;
  const start = heading.index + heading[0].length;
  const next = NEXT_HEADING.exec(draft.slice(start));
  const end = next === null ? draft.length : start + next.index;

  const section = draft.slice(start, end);
  const caption = section.trim();
  const fitted = fitCaption(caption);
  if (fitted === caption) return draft;

  const leading = /^\s*/.exec(section)?.[0] ?? '';
  const trailing = /\s*$/.exec(section)?.[0] ?? '';
  return `${draft.slice(0, start)}${leading}${fitted}${trailing}${draft.slice(end)}`;
}
