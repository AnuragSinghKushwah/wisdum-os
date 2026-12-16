import { describe, expect, it } from 'vitest';
import type { IsoTimestamp, TenantId, UUID } from '@wisdum/types';
import { InvariantViolationError, ValidationError } from '@wisdum/errors';
import type { Clock } from '../../shared/index.js';
import {
  VOICE_GUIDE_BUILT,
  VOICE_GUIDE_EDITED,
  VOICE_PROFILE_CREATED,
  VOICE_SAMPLE_ADDED,
  VOICE_SAMPLE_REMOVED,
} from '../events/voice-events.js';
import { MAX_VOICE_GUIDE_LENGTH, MAX_VOICE_SAMPLES } from '../types/voice-types.js';
import { VoiceProfileId, VoiceSampleId } from '../value-objects/voice-ids.js';
import { VoiceProfile } from './voice-profile.js';

const TENANT_ID = 'tenant-1' as TenantId;
const USER_ID = '99999999-9999-9999-9999-999999999999' as UUID;
const clock: Clock = { now: () => '2026-12-15T00:00:00.000Z' as IsoTimestamp };
const SAMPLE_TEXT =
  'Dekho, most beginners lose money because they trade without a plan. Simple baat hai.';

let sampleCounter = 0;
function nextSampleId(): VoiceSampleId {
  sampleCounter += 1;
  return VoiceSampleId.create(`00000000-0000-4000-8000-${String(sampleCounter).padStart(12, '0')}`);
}

function startProfile(): VoiceProfile {
  return VoiceProfile.start(
    {
      id: VoiceProfileId.create('11111111-1111-4111-8111-111111111111'),
      tenantId: TENANT_ID,
      userId: USER_ID,
      onboardingVersion: 1,
    },
    clock,
  );
}

function eventTypes(profile: VoiceProfile): string[] {
  return profile.pullDomainEvents().map((event) => event.eventType);
}

describe('VoiceProfile', () => {
  it('starts in onboarding with no guide and raises voice.profile.created', () => {
    const profile = startProfile();
    expect(profile.status).toBe('onboarding');
    expect(profile.isReady).toBe(false);
    expect(profile.guide).toBeNull();
    expect(eventTypes(profile)).toEqual([VOICE_PROFILE_CREATED]);
  });

  it('keeps answers, drops empty ones, and removes duplicate choices', () => {
    const profile = startProfile();
    profile.saveAnswers(
      { formality: ' casual ', emojis: '', 'never-use': ['delve', 'delve', ' ', 'leverage'] },
      1,
      clock,
    );
    expect(profile.answers).toEqual({ formality: 'casual', 'never-use': ['delve', 'leverage'] });
  });

  it('refuses an answer to an unknown question key or one that is too long', () => {
    const profile = startProfile();
    expect(() => profile.saveAnswers({ 'Bad Key': 'x' }, 1, clock)).toThrow(ValidationError);
    expect(() => profile.saveAnswers({ formality: 'x'.repeat(501) }, 1, clock)).toThrow(
      ValidationError,
    );
  });

  it('adds a past post with its platform and keeps the text as written', () => {
    const profile = startProfile();
    const sample = profile.addSample(
      {
        id: nextSampleId(),
        kind: 'past_post',
        platform: 'linkedin_post',
        text: `  ${SAMPLE_TEXT}\r\n`,
      },
      clock,
    );
    expect(sample.text).toBe(SAMPLE_TEXT);
    expect(sample.platform).toBe('linkedin_post');
    expect(profile.samples).toHaveLength(1);
    expect(eventTypes(profile)).toContain(VOICE_SAMPLE_ADDED);
  });

  it('replaces an earlier answer to the same onboarding prompt', () => {
    const profile = startProfile();
    profile.addSample(
      { id: nextSampleId(), kind: 'onboarding_answer', promptId: 'own-mistake', text: SAMPLE_TEXT },
      clock,
    );
    profile.clearDomainEvents();
    const second = profile.addSample(
      {
        id: nextSampleId(),
        kind: 'onboarding_answer',
        promptId: 'own-mistake',
        text: `${SAMPLE_TEXT} Second try.`,
      },
      clock,
    );
    expect(profile.samples).toHaveLength(1);
    expect(profile.samples[0]?.getId().equals(second.getId())).toBe(true);
    expect(eventTypes(profile)).toEqual([VOICE_SAMPLE_REMOVED, VOICE_SAMPLE_ADDED]);
  });

  it('refuses samples that are too short, unknown platforms, and answers with no prompt', () => {
    const profile = startProfile();
    expect(() =>
      profile.addSample({ id: nextSampleId(), kind: 'past_post', text: 'too short' }, clock),
    ).toThrow(ValidationError);
    expect(() =>
      profile.addSample(
        { id: nextSampleId(), kind: 'past_post', platform: 'Not A Platform', text: SAMPLE_TEXT },
        clock,
      ),
    ).toThrow(ValidationError);
    expect(() =>
      profile.addSample(
        { id: nextSampleId(), kind: 'onboarding_answer', text: SAMPLE_TEXT },
        clock,
      ),
    ).toThrow(ValidationError);
  });

  it(`holds at most ${MAX_VOICE_SAMPLES} samples`, () => {
    const profile = startProfile();
    for (let index = 0; index < MAX_VOICE_SAMPLES; index += 1) {
      profile.addSample({ id: nextSampleId(), kind: 'past_post', text: SAMPLE_TEXT }, clock);
    }
    expect(() =>
      profile.addSample({ id: nextSampleId(), kind: 'past_post', text: SAMPLE_TEXT }, clock),
    ).toThrow(InvariantViolationError);
  });

  it('removes a sample and refuses to remove one it does not have', () => {
    const profile = startProfile();
    const sample = profile.addSample(
      { id: nextSampleId(), kind: 'past_post', text: SAMPLE_TEXT },
      clock,
    );
    profile.removeSample(sample.getId(), clock);
    expect(profile.samples).toHaveLength(0);
    expect(() => profile.removeSample(sample.getId(), clock)).toThrow(InvariantViolationError);
  });

  it('becomes ready when a guide is built', () => {
    const profile = startProfile();
    profile.clearDomainEvents();
    profile.useBuiltGuide('## Language mix\nHinglish on YouTube, English on LinkedIn.', clock);
    expect(profile.isReady).toBe(true);
    expect(profile.guideEditedByAuthor).toBe(false);
    expect(profile.guideBuiltAt).toBe(clock.now());
    expect(eventTypes(profile)).toEqual([VOICE_GUIDE_BUILT]);
  });

  it('protects an edited guide from a rebuild unless overwrite is asked for', () => {
    const profile = startProfile();
    profile.useBuiltGuide('Built guide.', clock);
    profile.editGuide('My own guide.', clock);
    expect(profile.guideEditedByAuthor).toBe(true);
    expect(() => profile.useBuiltGuide('Rebuilt guide.', clock)).toThrow(InvariantViolationError);
    expect(profile.guide).toBe('My own guide.');

    profile.useBuiltGuide('Rebuilt guide.', clock, { overwrite: true });
    expect(profile.guide).toBe('Rebuilt guide.');
    expect(profile.guideEditedByAuthor).toBe(false);
  });

  it('raises voice.guide.edited only when the text changes', () => {
    const profile = startProfile();
    profile.editGuide('My guide.', clock);
    profile.editGuide('  My guide.  ', clock);
    expect(eventTypes(profile).filter((type) => type === VOICE_GUIDE_EDITED)).toHaveLength(1);
  });

  it('refuses an empty guide or one over the limit', () => {
    const profile = startProfile();
    expect(() => profile.editGuide('   ', clock)).toThrow(ValidationError);
    expect(() => profile.editGuide('x'.repeat(MAX_VOICE_GUIDE_LENGTH + 1), clock)).toThrow(
      ValidationError,
    );
  });

  it('never puts the author text in event payloads', () => {
    const profile = startProfile();
    profile.addSample({ id: nextSampleId(), kind: 'past_post', text: SAMPLE_TEXT }, clock);
    profile.useBuiltGuide('A guide with words.', clock);
    const payloads = JSON.stringify(profile.pullDomainEvents().map((event) => event.payload));
    expect(payloads).not.toContain('beginners');
    expect(payloads).not.toContain('A guide with words');
  });
});
