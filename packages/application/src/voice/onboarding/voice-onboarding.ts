/**
 * What Wisdum asks a new author so it can learn their voice (ADR 0024): short pieces to write on
 * set topics, and a questionnaire about their style. This is data, served by the API and shown by
 * the web app. Change it by bumping `ONBOARDING_VERSION`, so profiles record which version their
 * answers came from.
 */

export const ONBOARDING_VERSION = 1;

/** Pieces of writing (onboarding answers plus past posts) needed before a guide can be built. */
export const MIN_SAMPLES_FOR_GUIDE = 3;

export interface VoiceWritingPrompt {
  readonly id: string;
  readonly title: string;
  readonly instruction: string;
  /** The content format it stands for, so drafts for that format pick it first as an example. */
  readonly platform: string | null;
  /** True when the author should type it the way they would say it out loud. */
  readonly spoken: boolean;
}

export const WRITING_GUIDANCE =
  'Write 100 to 250 words for each. Write the way you would say it: Hindi, English or a mix is ' +
  'fine. Do not polish it. Wisdum learns from how you really write.';

export const VOICE_WRITING_PROMPTS: readonly VoiceWritingPrompt[] = [
  {
    id: 'beginner-mistakes',
    title: 'Why beginners get stuck',
    instruction:
      'Why do most beginners in your field lose money or get stuck? Explain it the way you would to a friend.',
    platform: null,
    spoken: false,
  },
  {
    id: 'own-mistake',
    title: 'A mistake you made',
    instruction: 'Write a LinkedIn post about a mistake you made and what it taught you.',
    platform: 'linkedin_post',
    spoken: false,
  },
  {
    id: 'on-camera',
    title: 'On camera',
    instruction:
      'Imagine you are speaking on camera. What is the one thing you check before every trade or decision? Type it exactly as you would say it.',
    platform: 'youtube_script',
    spoken: true,
  },
  {
    id: 'unpopular-opinion',
    title: 'An opinion you disagree with',
    instruction: 'Pick a popular opinion in your field that you disagree with. Say why.',
    platform: null,
    spoken: false,
  },
  {
    id: 'beginner-reply',
    title: 'Reply to a beginner',
    instruction:
      'A beginner comments on your post: "Where should I start?" Write your reply to them.',
    platform: null,
    spoken: false,
  },
];

export type VoiceQuestionKind = 'single' | 'multi' | 'text' | 'list';

export interface VoiceQuestion {
  readonly id: string;
  readonly text: string;
  readonly kind: VoiceQuestionKind;
  /** The choices, for `single` and `multi`. */
  readonly options?: readonly string[];
  readonly help?: string;
}

const LANGUAGE_MIX_OPTIONS = [
  'English only',
  'Mostly English, with some Hindi words',
  'Half and half (Hinglish)',
  'Mostly Hindi',
] as const;

export const VOICE_QUESTIONS: readonly VoiceQuestion[] = [
  {
    id: 'field',
    text: 'What do you mostly write or talk about?',
    kind: 'text',
    help: 'For example: options trading, product management, fitness.',
  },
  {
    id: 'audience',
    text: 'Who do you mostly write for?',
    kind: 'single',
    options: [
      'Complete beginners',
      'People who know the basics',
      'Experts and peers',
      'A mix of everyone',
    ],
  },
  {
    id: 'formality',
    text: 'How formal is your writing?',
    kind: 'single',
    options: ['Like talking to a friend', 'Friendly but careful', 'Professional', 'Formal'],
  },
  {
    id: 'humour',
    text: 'How much humour do you use?',
    kind: 'single',
    options: ['None, straight to the point', 'A little, now and then', 'A lot'],
  },
  {
    id: 'confidence',
    text: 'How sure do you sound?',
    kind: 'single',
    options: [
      'Strong opinions, said bluntly',
      'Confident, but I show both sides',
      'Careful: I say what I do not know',
    ],
  },
  {
    id: 'opening',
    text: 'How do you usually start a post or video?',
    kind: 'multi',
    options: [
      'A number or a result',
      'A bold claim',
      'A question',
      'A short story from my life',
      'A mistake people make',
      'Straight into the point',
    ],
  },
  {
    id: 'closing',
    text: 'How do you usually end?',
    kind: 'multi',
    options: [
      'A question to the reader',
      'A one-line takeaway',
      'Asking them to follow or subscribe',
      'Nothing special, I just stop',
    ],
  },
  {
    id: 'emojis',
    text: 'Do you use emojis?',
    kind: 'single',
    options: ['Never', 'One or two, rarely', 'Often'],
  },
  {
    id: 'hashtags',
    text: 'Do you use hashtags?',
    kind: 'single',
    options: ['Never', 'A few at the end', 'Many'],
  },
  {
    id: 'language-written',
    text: 'In written posts (LinkedIn, X, blog, Medium), which language do you use?',
    kind: 'single',
    options: LANGUAGE_MIX_OPTIONS,
  },
  {
    id: 'language-spoken',
    text: 'In videos and audio (YouTube, Shorts, podcast), which language do you use?',
    kind: 'single',
    options: LANGUAGE_MIX_OPTIONS,
  },
  {
    id: 'hindi-script',
    text: 'When you write Hindi, which script do you use?',
    kind: 'single',
    options: [
      'English letters (kya, hai, nahi)',
      'Devanagari (क्या, है, नहीं)',
      'Both',
      'I do not write Hindi',
    ],
  },
  {
    id: 'words-i-use',
    text: 'Words or phrases you use a lot',
    kind: 'list',
    help: 'One per line. For example: "simple baat hai", "dekho", "here is the thing".',
  },
  {
    id: 'never-use',
    text: 'Words you never want in your content',
    kind: 'list',
    help: 'One per line. Wisdum also removes common AI words such as "delve" and "game-changer".',
  },
  {
    id: 'never-say',
    text: 'Things never to say in your name',
    kind: 'list',
    help: 'One per line. For example: "guaranteed returns", "this is financial advice".',
  },
];

/** Everything the onboarding screens need, as served by the API. */
export interface VoiceOnboarding {
  readonly version: number;
  readonly guidance: string;
  readonly minimumSamples: number;
  readonly writingPrompts: readonly VoiceWritingPrompt[];
  readonly questions: readonly VoiceQuestion[];
}

export const VOICE_ONBOARDING: VoiceOnboarding = {
  version: ONBOARDING_VERSION,
  guidance: WRITING_GUIDANCE,
  minimumSamples: MIN_SAMPLES_FOR_GUIDE,
  writingPrompts: VOICE_WRITING_PROMPTS,
  questions: VOICE_QUESTIONS,
};

export function findVoiceQuestion(id: string): VoiceQuestion | undefined {
  return VOICE_QUESTIONS.find((question) => question.id === id);
}

export function findWritingPrompt(id: string): VoiceWritingPrompt | undefined {
  return VOICE_WRITING_PROMPTS.find((prompt) => prompt.id === id);
}
