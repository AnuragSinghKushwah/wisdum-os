import { describe, expect, it } from 'vitest';
import type { IsoTimestamp, TenantId, UUID } from '@wisdum/types';
import type { Clock } from '../../shared/index.js';
import { ContentBody } from '../value-objects/content-body.js';
import { ContentDraftStatus } from '../value-objects/content-draft-status.js';
import { ContentTitle } from '../value-objects/content-title.js';
import { ContentDraftId } from '../value-objects/opportunity-ids.js';
import { ContentDraft } from './content-draft.js';

const clock: Clock = { now: () => '2026-12-15T00:00:00.000Z' as IsoTimestamp };

function newDraft(): ContentDraft {
  return ContentDraft.create(
    {
      id: ContentDraftId.create('11111111-1111-4111-8111-111111111111'),
      tenantId: 'tenant-1' as TenantId,
      opportunityId: '22222222-2222-4222-8222-222222222222' as UUID,
      title: ContentTitle.create('Plan first'),
      body: ContentBody.create('Model text.'),
    },
    clock,
  );
}

describe('ContentDraft generated body', () => {
  it("keeps the model's text when the author edits the body", () => {
    const draft = newDraft();
    expect(draft.generatedBody?.value).toBe('Model text.');
    draft.updateContent(draft.title, ContentBody.create('My edit.'), clock);
    expect(draft.body.value).toBe('My edit.');
    expect(draft.generatedBody?.value).toBe('Model text.');
  });

  it('replaces both when the model writes the draft again', () => {
    const draft = newDraft();
    draft.updateContent(draft.title, ContentBody.create('My edit.'), clock);
    draft.replaceWithGenerated(ContentBody.create('New model text.'), clock);
    expect(draft.body.value).toBe('New model text.');
    expect(draft.generatedBody?.value).toBe('New model text.');
  });

  it('has no generated body for a draft stored before it was kept', () => {
    const draft = ContentDraft.reconstitute({
      id: ContentDraftId.create('11111111-1111-4111-8111-111111111111'),
      tenantId: 'tenant-1' as TenantId,
      opportunityId: '22222222-2222-4222-8222-222222222222' as UUID,
      title: ContentTitle.create('Old'),
      body: ContentBody.create('Old text.'),
      status: ContentDraftStatus.draft(),
      createdAt: clock.now(),
      updatedAt: clock.now(),
    });
    expect(draft.generatedBody).toBeNull();
  });
});
