import type { VoiceHabits } from '../ports/author-voice-reader.js';
import { splitFrontmatter } from './frontmatter.js';
import { SLOP_PHRASES } from './slop-phrases.js';

/**
 * Finds what makes a draft sound machine-made (ADR 0024): stock AI phrases, the author's own
 * "never use" words, and patterns such as "it's not just X, it's Y", too many em dashes, emoji
 * bullets and hashtags the author does not use, and questions stacked one after another.
 *
 * Pure code, no model: the same draft always gets the same answer. Front matter keys, links, inline
 * code and code blocks are not checked, because they are not prose.
 */

export type SlopKind = 'phrase' | 'author' | 'pattern';

export interface SlopHit {
  readonly kind: SlopKind;
  /** What was found, for the author: "delve", "too many em dashes". */
  readonly label: string;
  /** The text as written in the draft. */
  readonly text: string;
  /** 1-based line of the draft. */
  readonly line: number;
  readonly start: number;
  readonly end: number;
}

export interface SlopCheckOptions {
  /** The author's own "never use" words and phrases. */
  readonly neverUse?: readonly string[];
  /** The author's measured habits; without them the defaults below apply. */
  readonly habits?: VoiceHabits;
  /**
   * Text whose wording is never slop: the author's own samples and the draft's source. A stock
   * phrase that appears here is left alone.
   */
  readonly allowedText?: string;
}

/** Em dashes are a slop sign past this many per 100 words, unless the author writes more of them. */
const EM_DASHES_PER_100_WORDS = 1;
const MIN_EM_DASHES = 3;
/** Below this many emojis per 100 words in their samples, the author is treated as not using them. */
const EMOJI_HABIT = 0.5;
const STACKED_QUESTIONS = 3;

const URL = /\b(?:https?:\/\/|www\.)[^\s)\]>]+/giu;
const CODE_BLOCK = /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\1[ \t]*$/gmu;
const INLINE_CODE = /`[^`\n]+`/gu;
const NOT_JUST =
  /\b(?:it['’]?s|this is|that['’]?s)\s+not\s+(?:just|only|merely|about)\b[^.!?\n]{1,80}?(?:,|;|—|–|\.)\s*(?:it['’]?s|but|this is)\b/giu;
const EM_DASH = /—/gu;
const EMOJI_BULLET = /^[ \t]*(?:[-*][ \t]+)?\p{Extended_Pictographic}️?[ \t]+\S/gmu;
const HASHTAG = /(?<=^|\s)#[\p{L}\p{N}_]+/gu;
const WORD = /[\p{L}\p{M}\p{N}'’]+/gu;

export function findSlop(draft: string, options: SlopCheckOptions = {}): SlopHit[] {
  const prose = maskNonProse(draft);
  const allowed = options.allowedText ?? '';
  const hits: SlopHit[] = [];
  const at = (kind: SlopKind, label: string, start: number, end: number): void => {
    hits.push({
      kind,
      label,
      text: draft.slice(start, end),
      line: lineOf(draft, start),
      start,
      end,
    });
  };

  for (const { label, pattern } of SLOP_PHRASES) {
    if (allowed.length > 0 && new RegExp(pattern.source, pattern.flags).test(allowed)) continue;
    for (const match of prose.matchAll(new RegExp(pattern.source, pattern.flags))) {
      at('phrase', label, match.index, match.index + match[0].length);
    }
  }

  for (const word of options.neverUse ?? []) {
    const pattern = wordPattern(word);
    if (pattern === undefined) continue;
    for (const match of prose.matchAll(pattern)) {
      at('author', word.trim(), match.index, match.index + match[0].length);
    }
  }

  for (const match of prose.matchAll(NOT_JUST)) {
    at('pattern', '"it\'s not just X, it\'s Y"', match.index, match.index + match[0].length);
  }

  const words = (prose.match(WORD) ?? []).length;
  const dashes = [...prose.matchAll(EM_DASH)];
  const dashLimit = Math.max(
    EM_DASHES_PER_100_WORDS,
    2 * (options.habits?.emDashesPer100Words ?? 0),
  );
  if (dashes.length >= MIN_EM_DASHES && words > 0 && (dashes.length * 100) / words > dashLimit) {
    const first = dashes[0]?.index ?? 0;
    at('pattern', `too many em dashes (${dashes.length})`, first, first + 1);
  }

  if ((options.habits?.emojisPer100Words ?? 0) < EMOJI_HABIT) {
    for (const match of prose.matchAll(EMOJI_BULLET)) {
      at('pattern', 'emoji bullet', match.index, match.index + match[0].length);
    }
  }

  // Hashtags are only flagged for an author whose samples have none; a format may ask for them.
  if (options.habits !== undefined && options.habits.hashtagsPer100Words === 0) {
    for (const match of prose.matchAll(HASHTAG)) {
      at('pattern', 'hashtag', match.index, match.index + match[0].length);
    }
  }

  for (const run of stackedQuestions(prose)) {
    at('pattern', `${run.count} questions in a row`, run.start, run.end);
  }

  // A word the author never uses may also be on the general list: report it once, as their rule.
  const own = hits.filter((hit) => hit.kind === 'author');
  return hits
    .filter(
      (hit) =>
        hit.kind !== 'phrase' || !own.some((mine) => mine.start < hit.end && hit.start < mine.end),
    )
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Replaces what is not prose with spaces, keeping every other character where it was, so a match
 * in the masked text points at the same place in the draft.
 */
function maskNonProse(draft: string): string {
  let text = draft;
  const blank = (match: string): string => match.replace(/[^\n]/g, ' ');
  const front = splitFrontmatter(text);
  if (front !== undefined) {
    const head = text.slice(0, text.length - front.rest.length);
    // Keys are names, not prose: "description:" is masked, its value is checked.
    const maskedHead = head
      .split('\n')
      .map((line) => line.replace(/^(\s*[\w-]+\s*:)/, blank))
      .join('\n');
    text = maskedHead + front.rest;
  }
  return text.replace(CODE_BLOCK, blank).replace(INLINE_CODE, blank).replace(URL, blank);
}

function wordPattern(word: string): RegExp | undefined {
  const trimmed = word.trim();
  if (trimmed.length < 2) return undefined;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'giu');
}

function stackedQuestions(prose: string): { count: number; start: number; end: number }[] {
  const runs: { count: number; start: number; end: number }[] = [];
  let count = 0;
  let start = 0;
  for (const match of prose.matchAll(/[^.!?\n]+[.!?]+|[^.!?\n]+$/gmu)) {
    const sentence = match[0];
    if (sentence.trim().length === 0) continue;
    if (sentence.trimEnd().endsWith('?')) {
      if (count === 0) start = match.index + (sentence.length - sentence.trimStart().length);
      count += 1;
      continue;
    }
    if (count >= STACKED_QUESTIONS) runs.push({ count, start, end: match.index });
    count = 0;
  }
  if (count >= STACKED_QUESTIONS) runs.push({ count, start, end: prose.length });
  return runs.map((run) => ({ ...run, end: trimEnd(prose, run.start, run.end) }));
}

function trimEnd(text: string, start: number, end: number): number {
  let cut = end;
  while (cut > start && /\s/.test(text[cut - 1] ?? '')) cut -= 1;
  return cut;
}

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let position = 0; position < index; position += 1) {
    if (text[position] === '\n') line += 1;
  }
  return line;
}
