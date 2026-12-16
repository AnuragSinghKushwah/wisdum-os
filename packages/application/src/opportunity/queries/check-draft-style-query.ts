import type { TenantId } from '@wisdum/types';
import type { Query } from '../../shared/messages.js';

/** The AI-sounding phrases still in a draft, for the draft page to highlight (ADR 0024). */
export interface CheckDraftStyleQuery extends Query {
  readonly kind: 'query';
  readonly tenantId: TenantId;
  readonly draftId: string;
  /** The signed-in author, whose "never use" words and habits apply. */
  readonly authorUserId?: string;
}

export function checkDraftStyleQuery(
  props: Omit<CheckDraftStyleQuery, 'kind'>,
): CheckDraftStyleQuery {
  return { kind: 'query', ...props };
}
