import { apiFetch } from './api-client';

/** The author's voice profile, as `GET /v1/voice/profile` returns it (ADR 0024). */
export interface VoiceSample {
  readonly id: string;
  readonly kind: 'onboarding_answer' | 'past_post' | 'edit_pair';
  readonly platform: string | null;
  readonly promptId: string | null;
  readonly text: string;
  readonly createdAt: string;
}

export type VoiceAnswers = Readonly<Record<string, string | readonly string[]>>;

export interface VoiceProfile {
  readonly id: string;
  readonly status: 'onboarding' | 'ready';
  readonly ready: boolean;
  readonly answers: VoiceAnswers;
  readonly guide: string | null;
  readonly guideEditedByAuthor: boolean;
  readonly guideBuiltAt: string | null;
  readonly samples: readonly VoiceSample[];
  readonly canBuildGuide: boolean;
}

export interface VoiceWritingPrompt {
  readonly id: string;
  readonly title: string;
  readonly instruction: string;
  readonly platform: string | null;
  readonly spoken: boolean;
}

export interface VoiceQuestion {
  readonly id: string;
  readonly text: string;
  readonly kind: 'single' | 'multi' | 'text' | 'list';
  readonly options?: readonly string[];
  readonly help?: string;
}

export interface VoiceOnboarding {
  readonly version: number;
  readonly guidance: string;
  readonly minimumSamples: number;
  readonly writingPrompts: readonly VoiceWritingPrompt[];
  readonly questions: readonly VoiceQuestion[];
}

/** The longest guide the API accepts; it goes into every draft. */
export const MAX_GUIDE_LENGTH = 3000;
export const MIN_SAMPLE_LENGTH = 40;
export const MAX_SAMPLE_LENGTH = 6000;

export async function fetchVoiceProfile(): Promise<VoiceProfile | null> {
  return (await apiFetch<{ profile: VoiceProfile | null }>('/v1/voice/profile')).profile;
}

export function fetchVoiceOnboarding(): Promise<VoiceOnboarding> {
  return apiFetch<VoiceOnboarding>('/v1/voice/onboarding');
}

export function saveVoiceAnswers(answers: VoiceAnswers): Promise<VoiceProfile> {
  return apiFetch<VoiceProfile>('/v1/voice/profile/answers', {
    method: 'PUT',
    body: { answers },
  });
}

export function addVoiceSample(sample: {
  readonly kind: 'onboarding_answer' | 'past_post';
  readonly text: string;
  readonly platform?: string | null;
  readonly promptId?: string | null;
}): Promise<VoiceProfile> {
  return apiFetch<VoiceProfile>('/v1/voice/profile/samples', { method: 'POST', body: sample });
}

export function removeVoiceSample(id: string): Promise<VoiceProfile> {
  return apiFetch<VoiceProfile>(`/v1/voice/profile/samples/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function buildVoiceGuide(overwrite: boolean): Promise<VoiceProfile> {
  return apiFetch<VoiceProfile>('/v1/voice/profile/guide/build', {
    method: 'POST',
    body: { overwrite },
  });
}

export function saveVoiceGuide(guide: string): Promise<VoiceProfile> {
  return apiFetch<VoiceProfile>('/v1/voice/profile/guide', { method: 'PUT', body: { guide } });
}

export function countWords(text: string): number {
  return text.trim().length === 0 ? 0 : text.trim().split(/\s+/).length;
}
