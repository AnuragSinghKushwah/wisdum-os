import {
  VOICE_PROFILE_STATUSES,
  VOICE_SAMPLE_KINDS,
  VoiceProfile,
  VoiceProfileId,
  VoiceSample,
  VoiceSampleId,
  type VoiceProfileRepository,
  type VoiceProfileStatus,
  type VoiceSampleKind,
} from '@wisdum/domain';
import { withTransaction } from '@wisdum/database';
import type { PgPool, VoiceProfileRow, VoiceSampleRow } from '@wisdum/database';
import type { IsoTimestamp, Option, TenantId, UUID } from '@wisdum/types';
import { none, some } from '@wisdum/types';

/** `pg` returns `timestamptz` as a Date; the domain works with ISO strings. */
function isoTimestamp(value: unknown): IsoTimestamp {
  return (value instanceof Date ? value.toISOString() : String(value)) as IsoTimestamp;
}

function toStatus(value: string): VoiceProfileStatus {
  return (VOICE_PROFILE_STATUSES as readonly string[]).includes(value)
    ? (value as VoiceProfileStatus)
    : 'onboarding';
}

function toSample(row: VoiceSampleRow): VoiceSample {
  if (!(VOICE_SAMPLE_KINDS as readonly string[]).includes(row.kind)) {
    throw new Error(`Unknown voice sample kind in the database: ${row.kind}`);
  }
  return VoiceSample.reconstitute({
    id: VoiceSampleId.create(row.id),
    kind: row.kind as VoiceSampleKind,
    platform: row.platform,
    promptId: row.prompt_id,
    text: row.text,
    createdAt: isoTimestamp(row.created_at),
  });
}

function toProfile(row: VoiceProfileRow, samples: readonly VoiceSampleRow[]): VoiceProfile {
  return VoiceProfile.reconstitute({
    id: VoiceProfileId.create(row.id),
    tenantId: row.tenant_id as unknown as TenantId,
    userId: row.user_id,
    status: toStatus(row.status),
    onboardingVersion: row.onboarding_version,
    answers: row.answers,
    guide: row.guide,
    guideEditedByAuthor: row.guide_edited_by_author,
    guideBuiltAt: row.guide_built_at === null ? null : isoTimestamp(row.guide_built_at),
    samples: samples.map(toSample),
    createdAt: isoTimestamp(row.created_at),
    updatedAt: isoTimestamp(row.updated_at),
  });
}

/**
 * PostgreSQL-backed `VoiceProfileRepository`. A profile and its samples are
 * one aggregate, so they are saved in one transaction. Row shape mirrors
 * migration 0028.
 */
export class PostgresVoiceProfileRepository implements VoiceProfileRepository {
  constructor(private readonly pool: PgPool) {}

  async findById(id: VoiceProfileId): Promise<Option<VoiceProfile>> {
    const profiles = await this.loadWhere('id = $1', [id.value()]);
    const first = profiles[0];
    return first === undefined ? none : some(first);
  }

  async findByAuthor(tenantId: TenantId, userId: UUID): Promise<Option<VoiceProfile>> {
    const profiles = await this.loadWhere('tenant_id = $1 AND user_id = $2', [tenantId, userId]);
    const first = profiles[0];
    return first === undefined ? none : some(first);
  }

  findAll(tenantId: TenantId): Promise<readonly VoiceProfile[]> {
    return this.loadWhere('tenant_id = $1', [tenantId]);
  }

  async save(profile: VoiceProfile): Promise<void> {
    const profileId = profile.getId().value();
    await withTransaction(this.pool, async (client) => {
      await client.query(
        `INSERT INTO voice_profiles (
           id, tenant_id, user_id, status, onboarding_version, answers, guide,
           guide_edited_by_author, guide_built_at, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status,
           onboarding_version = EXCLUDED.onboarding_version,
           answers = EXCLUDED.answers,
           guide = EXCLUDED.guide,
           guide_edited_by_author = EXCLUDED.guide_edited_by_author,
           guide_built_at = EXCLUDED.guide_built_at,
           updated_at = EXCLUDED.updated_at`,
        [
          profileId,
          profile.tenantId,
          profile.userId,
          profile.status,
          profile.onboardingVersion,
          JSON.stringify(profile.answers),
          profile.guide,
          profile.guideEditedByAuthor,
          profile.guideBuiltAt,
          profile.createdAt,
          profile.updatedAt,
        ],
      );
      await client.query('DELETE FROM voice_samples WHERE voice_profile_id = $1', [profileId]);
      for (const [position, sample] of profile.samples.entries()) {
        await client.query(
          `INSERT INTO voice_samples (
             id, voice_profile_id, position, kind, platform, prompt_id, text, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            sample.getId().value(),
            profileId,
            position,
            sample.kind,
            sample.platform,
            sample.promptId,
            sample.text,
            sample.createdAt,
          ],
        );
      }
    });
  }

  async delete(profile: VoiceProfile): Promise<void> {
    await this.pool.query('DELETE FROM voice_profiles WHERE id = $1', [profile.getId().value()]);
  }

  private async loadWhere(clause: string, params: unknown[]): Promise<readonly VoiceProfile[]> {
    const profiles = await this.pool.query<VoiceProfileRow>(
      `SELECT * FROM voice_profiles WHERE ${clause} ORDER BY created_at, id`,
      params,
    );
    if (profiles.rows.length === 0) return [];
    const samples = await this.pool.query<VoiceSampleRow>(
      `SELECT * FROM voice_samples WHERE voice_profile_id = ANY($1::uuid[])
       ORDER BY voice_profile_id, position`,
      [profiles.rows.map((row) => row.id)],
    );
    return profiles.rows.map((row) =>
      toProfile(
        row,
        samples.rows.filter((sample) => sample.voice_profile_id === row.id),
      ),
    );
  }
}
