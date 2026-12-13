const STOP_WORDS = new Set([
  'about',
  'after',
  'again',
  'also',
  'and',
  'are',
  'because',
  'been',
  'before',
  'being',
  'between',
  'both',
  'but',
  'can',
  'could',
  'does',
  'during',
  'each',
  'for',
  'from',
  'have',
  'how',
  'into',
  'its',
  'more',
  'most',
  'not',
  'only',
  'other',
  'our',
  'out',
  'over',
  'should',
  'some',
  'such',
  'than',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'under',
  'very',
  'was',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'will',
  'with',
  'would',
  'you',
  'your',
]);

const MIN_TERM_LENGTH = 4;
/** A later passage is only added if at least this much room is left for it. */
const MIN_PIECE_LENGTH = 60;
/** Between two passages that were not next to each other in the source. */
const GAP_MARK = '[…]';

/** The distinctive words of some concept names, lowercased: what to look for in the source. */
export function termsFromConceptNames(names: readonly string[]): readonly string[] {
  const terms = new Set<string>();
  for (const name of names) {
    for (const word of name.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      if (word.length >= MIN_TERM_LENGTH && !STOP_WORDS.has(word)) terms.add(word);
    }
  }
  return [...terms];
}

/** Cuts text to at most `budget` characters, at a sentence end or a space when it can. */
function cutAt(text: string, budget: number): string {
  if (text.length <= budget) return text;
  const head = text.slice(0, budget);
  const sentenceEnd = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'));
  if (sentenceEnd >= budget * 0.5) return head.slice(0, sentenceEnd + 1);
  const space = head.lastIndexOf(' ');
  return (space >= budget * 0.5 ? head.slice(0, space) : head).trimEnd();
}

/**
 * Picks the passages of a source that are about the given terms, up to `budget` characters, so a model
 * can be shown what the source says about a topic even when the source is far longer than the budget.
 *
 * A passage is a paragraph. Those that mention the most distinct terms are taken first, then shown in
 * their original order with a mark where text was left out. A source that fits the budget is returned
 * whole, and one that mentions none of the terms is shown from its start.
 */
export function focusedExcerpt(text: string, terms: readonly string[], budget: number): string {
  const whole = text.trim();
  if (whole.length <= budget) return whole;

  const paragraphs = whole
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0)
    .map((paragraph, index) => {
      const lower = paragraph.toLowerCase();
      return { paragraph, index, score: terms.filter((term) => lower.includes(term)).length };
    });

  const ranked = paragraphs
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
  if (ranked.length === 0) return cutAt(whole, budget);

  const chosen: { paragraph: string; index: number }[] = [];
  let used = 0;
  for (const candidate of ranked) {
    const room = budget - used - (chosen.length > 0 ? GAP_MARK.length + 4 : 0);
    // The first passage always goes in; later ones only if there is room for something worth showing.
    if (chosen.length > 0 && room < MIN_PIECE_LENGTH) break;
    const piece = cutAt(candidate.paragraph, room);
    chosen.push({ paragraph: piece, index: candidate.index });
    used += piece.length + (chosen.length > 1 ? GAP_MARK.length + 4 : 0);
  }
  chosen.sort((a, b) => a.index - b.index);

  const parts: string[] = [];
  chosen.forEach((piece, position) => {
    const previous = chosen[position - 1];
    if (
      position === 0
        ? piece.index > 0
        : previous !== undefined && piece.index !== previous.index + 1
    ) {
      parts.push(GAP_MARK);
    }
    parts.push(piece.paragraph);
  });
  return parts.join('\n\n');
}
