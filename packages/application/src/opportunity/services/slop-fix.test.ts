import { describe, expect, it } from 'vitest';
import { TRUNCATION_NOTICE } from '../../shared/ports.js';
import { findSlop } from './slop-check.js';
import { DEFAULT_SLOP_FIX, buildSlopFixPrompt, judgeSlopFix } from './slop-fix.js';

const DRAFT =
  '---\ntitle: Plan\ntags: [a]\n---\nLet us delve into planning. Plan before you trade.';
const FIXED = '---\ntitle: Plan\ntags: [a]\n---\nLet us look at planning. Plan before you trade.';

describe('buildSlopFixPrompt', () => {
  it('lists each problem with its line, then the draft, after the instructions', () => {
    const prompt = buildSlopFixPrompt(DRAFT, findSlop(DRAFT, { neverUse: ['trade'] }));
    expect(prompt.startsWith(DEFAULT_SLOP_FIX)).toBe(true);
    expect(prompt).toContain('- line 5: "delve" (sounds machine-made)');
    expect(prompt).toContain('- line 5: "trade" (the author never uses this)');
    expect(prompt.indexOf('PROBLEMS:')).toBeLessThan(prompt.indexOf('DRAFT:'));
  });
});

describe('judgeSlopFix', () => {
  it('accepts a fix that removes problems and changes nothing else', () => {
    expect(judgeSlopFix(DRAFT, FIXED, 1, 0)).toEqual({ accepted: true, text: FIXED });
  });

  it('refuses a fix that removes no problems', () => {
    expect(judgeSlopFix(DRAFT, DRAFT, 1, 1).accepted).toBe(false);
  });

  it('refuses a fix that drops the front matter or changes its fields', () => {
    expect(judgeSlopFix(DRAFT, 'Let us look at planning. Plan before you trade.', 1, 0)).toEqual({
      accepted: false,
      reason: 'the fix dropped the front matter',
    });
    expect(judgeSlopFix(DRAFT, FIXED.replace('tags:', 'labels:'), 1, 0)).toEqual({
      accepted: false,
      reason: 'the fix changed the front matter fields',
    });
  });

  it('refuses a fix that cuts or grows the draft, or stopped at its limit', () => {
    expect(judgeSlopFix(DRAFT, '---\ntitle: Plan\ntags: [a]\n---\nPlan.', 1, 0).accepted).toBe(
      false,
    );
    expect(judgeSlopFix(DRAFT, `${FIXED} ${'More words. '.repeat(10)}`, 1, 0).accepted).toBe(false);
    expect(judgeSlopFix(DRAFT, `${FIXED}\n${TRUNCATION_NOTICE}`, 1, 0).accepted).toBe(false);
  });
});
