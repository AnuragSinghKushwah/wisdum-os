/** Where a voice profile is in its life. */
export const VOICE_PROFILE_STATUSES = ['onboarding', 'ready'] as const;
export type VoiceProfileStatus = (typeof VOICE_PROFILE_STATUSES)[number];

/**
 * Where a writing sample came from: an answer to an onboarding writing
 * prompt, a post the author published before, or (later) a pair of the AI's
 * draft and the author's edited version.
 */
export const VOICE_SAMPLE_KINDS = ['onboarding_answer', 'past_post', 'edit_pair'] as const;
export type VoiceSampleKind = (typeof VOICE_SAMPLE_KINDS)[number];

/** A questionnaire answer: one choice or free text, or several choices. */
export type VoiceAnswerValue = string | readonly string[];
export type VoiceAnswers = Readonly<Record<string, VoiceAnswerValue>>;

/** The guide goes into every draft prompt, so it stays short. */
export const MAX_VOICE_GUIDE_LENGTH = 3000;
export const MIN_VOICE_SAMPLE_LENGTH = 40;
export const MAX_VOICE_SAMPLE_LENGTH = 6000;
export const MAX_VOICE_SAMPLES = 40;
export const MAX_VOICE_ANSWERS = 40;
export const MAX_VOICE_ANSWER_LENGTH = 500;
export const MAX_VOICE_ANSWER_CHOICES = 30;
