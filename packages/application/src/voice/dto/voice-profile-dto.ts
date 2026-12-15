import type { VoiceProfile } from '@wisdum/domain';
import { MIN_SAMPLES_FOR_GUIDE } from '../onboarding/voice-onboarding.js';

export interface VoiceSampleDto {
  readonly id: string;
  readonly kind: string;
  readonly platform: string | null;
  readonly promptId: string | null;
  readonly text: string;
  readonly createdAt: string;
}

export interface VoiceProfileDto {
  readonly id: string;
  readonly status: string;
  readonly ready: boolean;
  readonly onboardingVersion: number;
  readonly answers: Readonly<Record<string, string | readonly string[]>>;
  readonly guide: string | null;
  readonly guideEditedByAuthor: boolean;
  readonly guideBuiltAt: string | null;
  readonly samples: readonly VoiceSampleDto[];
  /** True once there are enough samples to build a guide from. */
  readonly canBuildGuide: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function toVoiceProfileDto(profile: VoiceProfile): VoiceProfileDto {
  const samples = profile.samples.map((sample) => ({
    id: sample.getId().value(),
    kind: sample.kind,
    platform: sample.platform,
    promptId: sample.promptId,
    text: sample.text,
    createdAt: sample.createdAt,
  }));
  return {
    id: profile.getId().value(),
    status: profile.status,
    ready: profile.isReady,
    onboardingVersion: profile.onboardingVersion,
    answers: profile.answers,
    guide: profile.guide,
    guideEditedByAuthor: profile.guideEditedByAuthor,
    guideBuiltAt: profile.guideBuiltAt,
    samples,
    canBuildGuide: samples.length >= MIN_SAMPLES_FOR_GUIDE,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}
