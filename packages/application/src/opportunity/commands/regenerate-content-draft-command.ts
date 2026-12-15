import type { TenantId } from '@wisdum/types';
import type { Command } from '../../shared/messages.js';

/** Writes a draft's text again from its source, replacing the current text. */
export interface RegenerateContentDraftCommand extends Command {
  readonly kind: 'command';
  readonly tenantId: TenantId;
  readonly draftId: string;
  /** Optional steer from the author (angle, audience, emphasis) passed to the model. */
  readonly instructions?: string;
  /**
   * The signed-in author, so the draft is written in their voice (ADR 0024). Absent for agent
   * tasks, which use the tenant's only voice profile when there is exactly one.
   */
  readonly authorUserId?: string;
}

export function regenerateContentDraftCommand(
  props: Omit<RegenerateContentDraftCommand, 'kind'>,
): RegenerateContentDraftCommand {
  return { kind: 'command', ...props };
}
