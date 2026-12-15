/**
 * Simple measures of how an author writes, computed in code from their samples (ADR 0024). They
 * give the model building the voice guide numbers it cannot get wrong: a model asked to describe
 * a style guesses, while counting does not.
 */

export interface VoiceStats {
  readonly samples: number;
  readonly words: number;
  /** Average words per sentence. */
  readonly averageSentenceWords: number;
  /** Share of sentences that are questions, 0 to 1. */
  readonly questionShare: number;
  /** Share of sentences that end with "!", 0 to 1. */
  readonly exclamationShare: number;
  readonly emojisPer100Words: number;
  readonly hashtagsPer100Words: number;
  readonly emDashesPer100Words: number;
  /** "I", "my", "mera", "मैं" and the like, per 100 words. */
  readonly firstPersonPer100Words: number;
  /** Share of words that are Hindi, in either script, 0 to 1. */
  readonly hindiShare: number;
  /** Share of the Hindi words written in Devanagari, 0 to 1. */
  readonly devanagariShareOfHindi: number;
}

/**
 * Common Hindi words written in English letters. Words that are also everyday English ("to", "main",
 * "is", "us", "par", "or", "bus", "the", "tab", "log") are left out, so English text does not count
 * as Hindi.
 */
const ROMAN_HINDI_WORDS = new Set([
  'hai',
  'hain',
  'tha',
  'thi',
  'nahi',
  'nahin',
  'nai',
  'kya',
  'kyun',
  'kyunki',
  'kyon',
  'aur',
  'lekin',
  'magar',
  'toh',
  'bhi',
  'ka',
  'ki',
  'ke',
  'ko',
  'se',
  'mein',
  'mai',
  'hum',
  'tum',
  'aap',
  'apna',
  'apni',
  'apne',
  'yeh',
  'ye',
  'woh',
  'wo',
  'matlab',
  'bas',
  'accha',
  'acha',
  'achha',
  'theek',
  'thik',
  'yaar',
  'dekho',
  'dekhiye',
  'samjho',
  'samjhe',
  'chalo',
  'kaise',
  'kaisa',
  'kitna',
  'kitne',
  'bahut',
  'bohot',
  'bahot',
  'sab',
  'sabse',
  'kuch',
  'jab',
  'agar',
  'phir',
  'fir',
  'abhi',
  'sirf',
  'mera',
  'meri',
  'mere',
  'mujhe',
  'maine',
  'tera',
  'teri',
  'humara',
  'hamara',
  'unka',
  'unki',
  'wala',
  'wali',
  'wale',
  'karo',
  'karna',
  'karte',
  'kar',
  'raha',
  'rahe',
  'rahi',
  'gaya',
  'gayi',
  'hota',
  'hoti',
  'hote',
  'sakta',
  'sakte',
  'sakti',
  'chahiye',
  'zaroor',
  'jaroor',
  'bilkul',
  'ekdum',
  'haan',
  'koi',
  'kabhi',
  'hamesha',
  'pehle',
  'baad',
  'liye',
  'saath',
  'baat',
  'logon',
  'paisa',
  'paise',
  'samay',
  'waqt',
  'jaise',
  'waise',
  'isliye',
  'arre',
  'arey',
  'haina',
  'na',
]);

const FIRST_PERSON_WORDS = new Set([
  'i',
  "i'm",
  "i've",
  "i'd",
  "i'll",
  'me',
  'my',
  'mine',
  'myself',
  'mera',
  'meri',
  'mere',
  'mujhe',
  'maine',
  'hum',
  'humara',
  'hamara',
  'मैं',
  'मेरा',
  'मेरी',
  'मेरे',
  'मुझे',
  'मैंने',
  'हम',
  'हमारा',
]);

const DEVANAGARI = /\p{Script=Devanagari}/u;
const EMOJI = /\p{Extended_Pictographic}/gu;
const HASHTAG = /(^|\s)#[\p{L}\p{N}_]+/gu;
const EM_DASH = /—/g;
const WORD = /[\p{L}\p{M}\p{N}'’]+/gu;

export function measureVoice(texts: readonly string[]): VoiceStats {
  const samples = texts.filter((text) => text.trim().length > 0);
  const all = samples.join('\n\n');
  const words = (all.match(WORD) ?? []).map((word) => word.toLowerCase().replace(/’/g, "'"));
  const sentences = splitSentences(all);

  let hindi = 0;
  let devanagari = 0;
  let firstPerson = 0;
  for (const word of words) {
    if (DEVANAGARI.test(word)) {
      hindi += 1;
      devanagari += 1;
    } else if (ROMAN_HINDI_WORDS.has(word)) {
      hindi += 1;
    }
    if (FIRST_PERSON_WORDS.has(word)) firstPerson += 1;
  }

  const per100 = (count: number): number => (words.length === 0 ? 0 : (count * 100) / words.length);
  const share = (count: number, total: number): number => (total === 0 ? 0 : count / total);

  return {
    samples: samples.length,
    words: words.length,
    averageSentenceWords: round(
      sentences.length === 0
        ? 0
        : sentences.reduce((sum, sentence) => sum + countWords(sentence), 0) / sentences.length,
    ),
    questionShare: round(
      share(sentences.filter((s) => /[?？]\s*$/.test(s)).length, sentences.length),
    ),
    exclamationShare: round(
      share(sentences.filter((s) => /!\s*$/.test(s)).length, sentences.length),
    ),
    emojisPer100Words: round(per100((all.match(EMOJI) ?? []).length)),
    hashtagsPer100Words: round(per100((all.match(HASHTAG) ?? []).length)),
    emDashesPer100Words: round(per100((all.match(EM_DASH) ?? []).length)),
    firstPersonPer100Words: round(per100(firstPerson)),
    hindiShare: round(share(hindi, words.length)),
    devanagariShareOfHindi: round(share(devanagari, hindi)),
  };
}

/** The measures as short plain lines, for the guide-building prompt. */
export function describeVoiceStats(stats: VoiceStats): string {
  if (stats.words === 0) return 'No samples to measure yet.';
  const percent = (value: number): string => `${Math.round(value * 100)}%`;
  const hindiScript =
    stats.hindiShare === 0
      ? ''
      : stats.devanagariShareOfHindi >= 0.8
        ? ', mostly in Devanagari'
        : stats.devanagariShareOfHindi <= 0.2
          ? ', mostly in English letters'
          : ', in both scripts';
  return [
    `Measured over ${stats.samples} samples, ${stats.words} words.`,
    `Average sentence: ${stats.averageSentenceWords} words.`,
    `Questions: ${percent(stats.questionShare)} of sentences. Exclamations: ${percent(stats.exclamationShare)}.`,
    `Emojis: ${stats.emojisPer100Words} per 100 words. Hashtags: ${stats.hashtagsPer100Words} per 100 words. Em dashes: ${stats.emDashesPer100Words} per 100 words.`,
    `First person (I, my, mera, मैं): ${stats.firstPersonPer100Words} per 100 words.`,
    `Hindi words: ${percent(stats.hindiShare)} of all words${hindiScript}.`,
  ].join('\n');
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?।？])\s+|\n+/u)
    .map((sentence) => sentence.trim())
    .filter((sentence) => countWords(sentence) > 0);
}

function countWords(text: string): number {
  return (text.match(WORD) ?? []).length;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
