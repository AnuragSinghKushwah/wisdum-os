import { describe, expect, it } from 'vitest';
import { VoiceProfile, VoiceProfileId, VoiceSampleId } from '@wisdum/domain';
import type { VoiceProfileRepository } from '@wisdum/domain';
import type { IsoTimestamp, Option, TenantId, UUID } from '@wisdum/types';
import {
  MAX_VOICE_EXAMPLE_LENGTH,
  ProfileAuthorVoiceReader,
} from './profile-author-voice-reader.js';

const TENANT = '00000000-0000-4000-8000-000000000001' as TenantId;
const ALICE = '00000000-0000-4000-8000-0000000000aa' as UUID;
const BOB = '00000000-0000-4000-8000-0000000000bb' as UUID;
const clock = { now: () => '2026-12-15T00:00:00.000Z' as IsoTimestamp };
let counter = 0;
const nextId = (): string => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

function profileFor(userId: UUID, ready: boolean): VoiceProfile {
  const profile = VoiceProfile.start(
    { id: VoiceProfileId.create(nextId()), tenantId: TENANT, userId, onboardingVersion: 1 },
    clock,
  );
  profile.saveAnswers({ 'never-use': ['delve'], 'never-say': ['guaranteed returns'] }, 1, clock);
  if (ready) profile.useBuiltGuide(`Guide of ${userId}`, clock);
  return profile;
}

function addSample(profile: VoiceProfile, platform: string | null, text: string): void {
  profile.addSample(
    { id: VoiceSampleId.create(nextId()), kind: 'past_post', platform, text },
    clock,
  );
}

function repository(profiles: readonly VoiceProfile[]): VoiceProfileRepository {
  const wrap = (value: VoiceProfile | undefined): Option<VoiceProfile> =>
    value === undefined ? { some: false } : { some: true, value };
  return {
    findById: () => Promise.resolve(wrap(undefined)),
    findByAuthor: (tenantId, userId) =>
      Promise.resolve(wrap(profiles.find((p) => p.tenantId === tenantId && p.userId === userId))),
    findAll: (tenantId) => Promise.resolve(profiles.filter((p) => p.tenantId === tenantId)),
    save: () => Promise.resolve(),
    delete: () => Promise.resolve(),
  };
}

const sentence = (word: string): string => `${word} is how I start every post, simple baat hai.`;

describe('ProfileAuthorVoiceReader', () => {
  it("gives the author's guide, never-use and never-say lists", async () => {
    const reader = new ProfileAuthorVoiceReader(repository([profileFor(ALICE, true)]));
    const voice = await reader.forAuthor(TENANT, ALICE, 'linkedin_post');
    expect(voice?.guide).toBe(`Guide of ${ALICE}`);
    expect(voice?.neverUse).toEqual(['delve']);
    expect(voice?.neverSay).toEqual(['guaranteed returns']);
  });

  it('gives no voice for a profile without a guide, or for an author without a profile', async () => {
    const reader = new ProfileAuthorVoiceReader(repository([profileFor(ALICE, false)]));
    expect(await reader.forAuthor(TENANT, ALICE, 'blog_post')).toBeUndefined();
    expect(await reader.forAuthor(TENANT, BOB, 'blog_post')).toBeUndefined();
  });

  it("never uses another author's voice for a signed-in author", async () => {
    const reader = new ProfileAuthorVoiceReader(repository([profileFor(ALICE, true)]));
    expect(await reader.forAuthor(TENANT, BOB, 'blog_post')).toBeUndefined();
  });

  it("uses the tenant's only finished profile when there is no author, and none when there are two", async () => {
    const one = new ProfileAuthorVoiceReader(
      repository([profileFor(ALICE, true), profileFor(BOB, false)]),
    );
    expect((await one.forAuthor(TENANT, undefined, 'blog_post'))?.guide).toBe(`Guide of ${ALICE}`);

    const two = new ProfileAuthorVoiceReader(
      repository([profileFor(ALICE, true), profileFor(BOB, true)]),
    );
    expect(await two.forAuthor(TENANT, undefined, 'blog_post')).toBeUndefined();
  });

  it('picks same-platform samples first, then spoken ones for video, up to three', async () => {
    const profile = profileFor(ALICE, true);
    addSample(profile, 'blog_post', sentence('Blog'));
    addSample(profile, 'youtube_script', sentence('Video'));
    addSample(profile, 'linkedin_post', sentence('LinkedIn'));
    addSample(profile, null, sentence('Plain'));
    const reader = new ProfileAuthorVoiceReader(repository([profile]));

    const linkedin = await reader.forAuthor(TENANT, ALICE, 'linkedin_post');
    expect(linkedin?.examples).toHaveLength(3);
    expect(linkedin?.examples[0]?.platform).toBe('linkedin_post');

    const shorts = await reader.forAuthor(TENANT, ALICE, 'short_video');
    expect(shorts?.examples[0]?.platform).toBe('youtube_script');
  });

  it('cuts a long example at a sentence end', async () => {
    const profile = profileFor(ALICE, true);
    addSample(profile, null, sentence('Long').repeat(40));
    const reader = new ProfileAuthorVoiceReader(repository([profile]));
    const example = (await reader.forAuthor(TENANT, ALICE, 'blog_post'))?.examples[0]?.text ?? '';
    expect(example.length).toBeLessThanOrEqual(MAX_VOICE_EXAMPLE_LENGTH + 2);
    expect(example.endsWith('hai. …')).toBe(true);
  });
});
