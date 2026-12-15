import type { UUID } from '@wisdum/types';
import type { PendingDomainEvent } from '../../shared/index.js';
import type { VoiceSampleKind } from '../types/voice-types.js';

/**
 * Domain events of the voice bounded context. Event types follow the
 * platform convention `[domain].[entity].[action]`. Payloads carry ids and
 * sizes, never the author's text.
 */

export const VOICE_EVENT_SCHEMA_VERSION = 1;

export const VOICE_PROFILE_CREATED = 'voice.profile.created';
export const VOICE_SAMPLE_ADDED = 'voice.sample.added';
export const VOICE_SAMPLE_REMOVED = 'voice.sample.removed';
export const VOICE_GUIDE_BUILT = 'voice.guide.built';
export const VOICE_GUIDE_EDITED = 'voice.guide.edited';

type VoiceDomainEvent<TType extends string, TPayload> = PendingDomainEvent<TPayload> & {
  readonly eventType: TType;
};

export interface VoiceProfileCreatedPayload {
  readonly voiceProfileId: UUID;
  readonly userId: UUID;
  readonly onboardingVersion: number;
}
export type VoiceProfileCreated = VoiceDomainEvent<
  typeof VOICE_PROFILE_CREATED,
  VoiceProfileCreatedPayload
>;

export interface VoiceSampleAddedPayload {
  readonly voiceProfileId: UUID;
  readonly voiceSampleId: UUID;
  readonly kind: VoiceSampleKind;
  readonly platform: string | null;
  readonly length: number;
}
export type VoiceSampleAdded = VoiceDomainEvent<typeof VOICE_SAMPLE_ADDED, VoiceSampleAddedPayload>;

export interface VoiceSampleRemovedPayload {
  readonly voiceProfileId: UUID;
  readonly voiceSampleId: UUID;
}
export type VoiceSampleRemoved = VoiceDomainEvent<
  typeof VOICE_SAMPLE_REMOVED,
  VoiceSampleRemovedPayload
>;

export interface VoiceGuideChangedPayload {
  readonly voiceProfileId: UUID;
  readonly length: number;
}
export type VoiceGuideBuilt = VoiceDomainEvent<typeof VOICE_GUIDE_BUILT, VoiceGuideChangedPayload>;
export type VoiceGuideEdited = VoiceDomainEvent<
  typeof VOICE_GUIDE_EDITED,
  VoiceGuideChangedPayload
>;

export type AnyVoiceEvent =
  VoiceProfileCreated | VoiceSampleAdded | VoiceSampleRemoved | VoiceGuideBuilt | VoiceGuideEdited;
