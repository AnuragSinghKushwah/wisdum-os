import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrateUp, resolveTestDatabaseUrl } from '@wisdum/database';
import { SystemClock, VoiceProfile, VoiceProfileId, VoiceSampleId } from '@wisdum/domain';
import type { TenantId, UUID } from '@wisdum/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresVoiceProfileRepository } from './voice-profile-repository.postgres.js';

const { Pool } = pg;
const databaseUrl = resolveTestDatabaseUrl();
const SAMPLE_TEXT = 'Dekho, most beginners lose money because they trade without a plan.';

/** Requires TEST_DATABASE_URL (see packages/database/README.md). Skipped otherwise. */
describe.skipIf(databaseUrl === undefined)('PostgresVoiceProfileRepository (integration)', () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const repository = new PostgresVoiceProfileRepository(pool);
  const clock = SystemClock.instance();
  const tenantId = randomUUID() as unknown as TenantId;

  beforeAll(async () => {
    await migrateUp(pool);
    await pool.query(
      'INSERT INTO tenants (id, slug, name, created_at, updated_at) VALUES ($1, $2, $3, now(), now())',
      [tenantId, `voice-tenant-${Date.now()}`, 'Voice Integration Tenant'],
    );
  });

  afterAll(async () => {
    await pool.query('DELETE FROM voice_profiles WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
    await pool.end();
  });

  function startProfile(userId: UUID): VoiceProfile {
    return VoiceProfile.start(
      {
        id: VoiceProfileId.create(randomUUID()),
        tenantId,
        userId,
        onboardingVersion: 1,
      },
      clock,
    );
  }

  it('round-trips answers, samples and the guide, and finds the profile by author', async () => {
    const userId = randomUUID() as UUID;
    const profile = startProfile(userId);
    profile.saveAnswers({ formality: 'casual', 'never-use': ['delve', 'leverage'] }, 1, clock);
    profile.addSample(
      {
        id: VoiceSampleId.create(randomUUID()),
        kind: 'onboarding_answer',
        promptId: 'own-mistake',
        text: SAMPLE_TEXT,
      },
      clock,
    );
    profile.addSample(
      {
        id: VoiceSampleId.create(randomUUID()),
        kind: 'past_post',
        platform: 'linkedin_post',
        text: `${SAMPLE_TEXT} Posted on LinkedIn.`,
      },
      clock,
    );
    profile.useBuiltGuide('## Language mix\nHinglish on video.', clock);
    await repository.save(profile);

    const found = await repository.findByAuthor(tenantId, userId);
    expect(found.some).toBe(true);
    if (!found.some) return;
    expect(found.value.answers).toEqual({
      formality: 'casual',
      'never-use': ['delve', 'leverage'],
    });
    expect(found.value.samples.map((sample) => sample.kind)).toEqual([
      'onboarding_answer',
      'past_post',
    ]);
    expect(found.value.samples[1]?.platform).toBe('linkedin_post');
    expect(found.value.guide).toBe('## Language mix\nHinglish on video.');
    expect(found.value.isReady).toBe(true);
    expect(typeof found.value.createdAt).toBe('string');
  });

  it('saves a removed sample as gone, and keeps one profile per author', async () => {
    const userId = randomUUID() as UUID;
    const profile = startProfile(userId);
    const sample = profile.addSample(
      { id: VoiceSampleId.create(randomUUID()), kind: 'past_post', text: SAMPLE_TEXT },
      clock,
    );
    await repository.save(profile);
    profile.removeSample(sample.getId(), clock);
    await repository.save(profile);

    const found = await repository.findById(profile.getId());
    expect(found.some && found.value.samples).toEqual([]);

    await expect(repository.save(startProfile(userId))).rejects.toThrow();
  });

  it('lists only the profiles of the tenant', async () => {
    const all = await repository.findAll(tenantId);
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(all.every((profile) => profile.tenantId === tenantId)).toBe(true);
  });
});
