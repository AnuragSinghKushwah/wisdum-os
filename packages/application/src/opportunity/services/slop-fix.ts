import type { PromptDefinition } from '../../ai/prompts/prompt-definition.js';
import { TRUNCATION_NOTICE } from '../../shared/ports.js';
import { splitFrontmatter } from './frontmatter.js';
import type { SlopHit } from './slop-check.js';

/** The prompt name of the slop fix's instructions (ADR 0025). */
export const SLOP_FIX_PROMPT = 'check.slop-fix';

/** The fixed draft must stay this close to the original's length, or the fix is not used. */
const MIN_KEPT_FRACTION = 0.8;
const MAX_GROWN_FRACTION = 1.2;

export const DEFAULT_SLOP_FIX = [
  'You are an editor removing what makes writing sound machine-made. Below are a list of PROBLEMS and a DRAFT.',
  'Fix only the listed problems:',
  '- Replace each listed word or phrase with the plain words the author would use, or drop it where the sentence works without it.',
  '- For a listed pattern, rewrite only the sentences it points at. Replace most em dashes with commas, full stops or "and".',
  '- Change nothing else. Keep every other sentence, every fact, the structure, the formatting, the Hindi-English mix and any front matter exactly as they are.',
].join('\n\n');

/** Locked: what the fixed draft must look like, so `judgeSlopFix` can use it. */
const SLOP_FIX_OUTPUT_CONTRACT =
  'Return only the corrected draft in full: no commentary, no list of changes, no code block around it.';

export const SLOP_FIX_DEFINITION: PromptDefinition = {
  name: SLOP_FIX_PROMPT,
  group: 'checks',
  title: 'AI-phrase fix',
  description:
    'When a draft uses words like "delve" or "game-changer", or your own "never use" words, one more request replaces just those.',
  defaultText: DEFAULT_SLOP_FIX,
  variables: [],
  locked: `${SLOP_FIX_OUTPUT_CONTRACT}\n\nThen the problems found and the draft.`,
};

export function buildSlopFixPrompt(
  draft: string,
  hits: readonly SlopHit[],
  instructions: string = DEFAULT_SLOP_FIX,
): string {
  return [
    instructions,
    SLOP_FIX_OUTPUT_CONTRACT,
    ['PROBLEMS:', ...hits.map(describeHit)].join('\n'),
    ['DRAFT:', '"""', draft, '"""'].join('\n'),
  ].join('\n\n');
}

function describeHit(hit: SlopHit): string {
  const quoted = hit.text.length > 80 ? `${hit.text.slice(0, 77)}...` : hit.text;
  switch (hit.kind) {
    case 'author':
      return `- line ${hit.line}: "${quoted}" (the author never uses this)`;
    case 'pattern':
      return `- line ${hit.line}: ${hit.label}: "${quoted}"`;
    default:
      return `- line ${hit.line}: "${quoted}" (sounds machine-made)`;
  }
}

export type SlopFixVerdict =
  | { readonly accepted: true; readonly text: string }
  | { readonly accepted: false; readonly reason: string };

/**
 * Decides whether a fixed draft can replace the original. The fix must find fewer problems than
 * before, keep the front matter and its keys, and keep about the same length: an editor that
 * rewrites or cuts the draft has done more than it was asked.
 */
export function judgeSlopFix(
  original: string,
  fixed: string,
  hitsBefore: number,
  hitsAfter: number,
): SlopFixVerdict {
  const text = fixed.trim();
  if (text.length === 0) return { accepted: false, reason: 'the fix returned nothing' };
  if (text.includes(TRUNCATION_NOTICE)) {
    return { accepted: false, reason: 'the fix stopped at its output limit' };
  }
  const before = splitFrontmatter(original.trim());
  if (before !== undefined) {
    const after = splitFrontmatter(text);
    if (after === undefined) return { accepted: false, reason: 'the fix dropped the front matter' };
    if (frontmatterKeys(before.lines) !== frontmatterKeys(after.lines)) {
      return { accepted: false, reason: 'the fix changed the front matter fields' };
    }
  }
  const ratio = text.length / Math.max(1, original.trim().length);
  if (ratio < MIN_KEPT_FRACTION || ratio > MAX_GROWN_FRACTION) {
    return { accepted: false, reason: 'the fix changed the length of the draft too much' };
  }
  if (hitsAfter >= hitsBefore) {
    return { accepted: false, reason: 'the fix did not remove the AI-sounding phrases' };
  }
  return { accepted: true, text };
}

function frontmatterKeys(lines: readonly string[]): string {
  return lines
    .map((line) => /^([\w-]+)\s*:/.exec(line)?.[1])
    .filter((key): key is string => key !== undefined)
    .join(',');
}
