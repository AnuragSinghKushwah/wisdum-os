import type { TenantId } from '@wisdum/types';
import type { Command } from '../../shared/messages.js';

/** The Create step (Product Bible §9): generate a first draft for a proposed opportunity. */
export interface GenerateContentDraftCommand extends Command {
  readonly kind: 'command';
  readonly tenantId: TenantId;
  readonly opportunityId: string;
  /** Optional steer from the author (angle, audience, emphasis) passed to the model. */
  readonly instructions?: string;
  /**
   * The signed-in author, so the draft is written in their voice (ADR 0024). Absent for agent
   * tasks, which use the tenant's only voice profile when there is exactly one.
   */
  readonly authorUserId?: string;
}

export function generateContentDraftCommand(
  props: Omit<GenerateContentDraftCommand, 'kind'>,
): GenerateContentDraftCommand {
  return { kind: 'command', ...props };
}
