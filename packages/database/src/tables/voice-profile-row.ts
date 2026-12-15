import type { IsoTimestamp, UUID } from '@wisdum/types';

/** Raw row shape of the `voice_profiles` table. */
export interface VoiceProfileRow {
  readonly id: UUID;
  readonly tenant_id: UUID;
  readonly user_id: UUID;
  readonly status: string;
  readonly onboarding_version: number;
  /** `jsonb`: question id to a text answer or a list of choices. */
  readonly answers: Record<string, string | string[]>;
  readonly guide: string | null;
  readonly guide_edited_by_author: boolean;
  readonly guide_built_at: IsoTimestamp | null;
  readonly created_at: IsoTimestamp;
  readonly updated_at: IsoTimestamp;
}

/** Raw row shape of the `voice_samples` table. */
export interface VoiceSampleRow {
  readonly id: UUID;
  readonly voice_profile_id: UUID;
  /** The sample's place in its profile, from 0. */
  readonly position: number;
  readonly kind: string;
  readonly platform: string | null;
  readonly prompt_id: string | null;
  readonly text: string;
  readonly created_at: IsoTimestamp;
}
