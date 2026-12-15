import { describe, expect, it } from 'vitest';
import { describeVoiceStats, measureVoice } from './voice-stats.js';

describe('measureVoice', () => {
  it('counts sentences, questions, exclamations and first person', () => {
    const stats = measureVoice([
      'I lost money in 2020. Why? I had no plan! My rule now is simple.',
    ]);
    expect(stats.samples).toBe(1);
    expect(stats.words).toBe(15);
    expect(stats.questionShare).toBe(0.25);
    expect(stats.exclamationShare).toBe(0.25);
    expect(stats.averageSentenceWords).toBe(3.75);
    expect(stats.firstPersonPer100Words).toBeCloseTo(20, 0);
  });

  it('finds Hindi written in English letters, but not plain English', () => {
    const english = measureVoice(['The main point is to open the tab and check the log.']);
    expect(english.hindiShare).toBe(0);

    const hinglish = measureVoice(['Dekho yaar, plan nahi hai toh paisa jayega. Simple baat hai.']);
    expect(hinglish.hindiShare).toBeGreaterThan(0.5);
    expect(hinglish.devanagariShareOfHindi).toBe(0);
  });

  it('finds Hindi in Devanagari and says which script it is in', () => {
    const stats = measureVoice(['मेरा पहला ट्रेड loss में गया। फिर मैंने plan बनाया।']);
    expect(stats.hindiShare).toBeGreaterThan(0.5);
    expect(stats.devanagariShareOfHindi).toBe(1);
    expect(stats.firstPersonPer100Words).toBeGreaterThan(0);
    expect(describeVoiceStats(stats)).toContain('mostly in Devanagari');
  });

  it('counts emojis, hashtags and em dashes per 100 words', () => {
    const stats = measureVoice(['Big news 🚀 today — we shipped it. #trading #learning']);
    expect(stats.emojisPer100Words).toBeGreaterThan(0);
    expect(stats.hashtagsPer100Words).toBeGreaterThan(0);
    expect(stats.emDashesPer100Words).toBeGreaterThan(0);
  });

  it('describes nothing to measure when there are no samples', () => {
    expect(describeVoiceStats(measureVoice([' ', '']))).toBe('No samples to measure yet.');
  });
});
