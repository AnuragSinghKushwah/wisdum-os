import type { TenantId } from '@wisdum/types';
import type { Command, Query } from '../../shared/messages.js';

/** Save the author's version of one prompt (ADR 0025). */
export interface SavePromptCommand extends Command {
  readonly kind: 'command';
  readonly tenantId: TenantId;
  readonly name: string;
  readonly text: string;
}

export function savePromptCommand(props: Omit<SavePromptCommand, 'kind'>): SavePromptCommand {
  return { kind: 'command', ...props };
}

/** Go back to the default text of one prompt. */
export interface ResetPromptCommand extends Command {
  readonly kind: 'command';
  readonly tenantId: TenantId;
  readonly name: string;
}

export function resetPromptCommand(props: Omit<ResetPromptCommand, 'kind'>): ResetPromptCommand {
  return { kind: 'command', ...props };
}

/** Every editable prompt, with the tenant's text where they changed it. */
export interface ListPromptsQuery extends Query {
  readonly kind: 'query';
  readonly tenantId: TenantId;
}

export function listPromptsQuery(props: Omit<ListPromptsQuery, 'kind'>): ListPromptsQuery {
  return { kind: 'query', ...props };
}
