import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrateUp, resolveTestDatabaseUrl } from '@wisdum/database';
import {
  ContentBody,
  ContentDraft,
  ContentDraftId,
  ContentTitle,
  SystemClock,
} from '@wisdum/domain';
import type { TenantId, UUID } from '@wisdum/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresContentDraftRepository } from './content-draft-repository.postgres.js';

const { Pool } = pg;
const databaseUrl = resolveTestDatabaseUrl();

/** Requires TEST_DATABASE_URL (see packages/database/README.md). Skipped otherwise. */
describe.skipIf(databaseUrl === undefined)('PostgresContentDraftRepository (integration)', () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const repository = new PostgresContentDraftRepository(pool);
  const clock = SystemClock.instance();
  const tenantId = randomUUID() as unknown as TenantId;
  const insightId = randomUUID();
  const opportunityId = randomUUID();

  beforeAll(async () => {
    await migrateUp(pool);
    await pool.query(
      'INSERT INTO tenants (id, slug, name, created_at, updated_at) VALUES ($1, $2, $3, now(), now())',
      [tenantId, `draft-tenant-${Date.now()}`, 'Draft Integration Tenant'],
    );
    await pool.query(
      "INSERT INTO insights (id, tenant_id, summary, created_at) VALUES ($1, $2, 'Summary', now())",
      [insightId, tenantId],
    );
    await pool.query(
      `INSERT INTO opportunities (id, tenant_id, insight_id, title, rationale, type, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'Title', 'Rationale', 'blog_post', 'proposed', now(), now())`,
      [opportunityId, tenantId, insightId],
    );
  });

  afterAll(async () => {
    await pool.query('DELETE FROM content_drafts WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM opportunities WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM insights WHERE tenant_id = $1', [tenantId]);
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
    await pool.end();
  });

  it("keeps the model's text when the author edits the draft", async () => {
    const draft = ContentDraft.create(
      {
        id: ContentDraftId.create(randomUUID()),
        tenantId,
        opportunityId: opportunityId as UUID,
        title: ContentTitle.create('Plan first'),
        body: ContentBody.create('Model text.'),
      },
      clock,
    );
    await repository.save(draft);
    draft.updateContent(draft.title, ContentBody.create('My edit.'), clock);
    await repository.save(draft);

    const found = await repository.findById(draft.getId());
    expect(found.some && found.value.body.value).toBe('My edit.');
    expect(found.some && found.value.generatedBody?.value).toBe('Model text.');
  });
});
