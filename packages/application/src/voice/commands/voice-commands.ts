import type { TenantId, UUID } from '@wisdum/types';
import type { Command, Query } from '../../shared/messages.js';

/** Every voice message acts on the signed-in author's own profile. */
interface AuthorScoped {
  readonly tenantId: TenantId;
  readonly userId: UUID;
}

export interface GetVoiceProfileQuery extends Query, AuthorScoped {
  readonly kind: 'query';
}

export function getVoiceProfileQuery(props: AuthorScoped): GetVoiceProfileQuery {
  return { kind: 'query', ...props };
}

/** Replace the questionnaire answers. Starts the profile if the author has none. */
export interface SaveVoiceAnswersCommand extends Command, AuthorScoped {
  readonly kind: 'command';
  readonly answers: Readonly<Record<string, string | readonly string[]>>;
}

export function saveVoiceAnswersCommand(
  props: Omit<SaveVoiceAnswersCommand, 'kind'>,
): SaveVoiceAnswersCommand {
  return { kind: 'command', ...props };
}

/** Add an onboarding answer or a past post. Starts the profile if the author has none. */
export interface AddVoiceSampleCommand extends Command, AuthorScoped {
  readonly kind: 'command';
  readonly sampleKind: 'onboarding_answer' | 'past_post';
  readonly text: string;
  readonly platform?: string | null;
  readonly promptId?: string | null;
}

export function addVoiceSampleCommand(
  props: Omit<AddVoiceSampleCommand, 'kind'>,
): AddVoiceSampleCommand {
  return { kind: 'command', ...props };
}

export interface RemoveVoiceSampleCommand extends Command, AuthorScoped {
  readonly kind: 'command';
  readonly sampleId: string;
}

export function removeVoiceSampleCommand(
  props: Omit<RemoveVoiceSampleCommand, 'kind'>,
): RemoveVoiceSampleCommand {
  return { kind: 'command', ...props };
}

/** Have the model write the voice guide. `overwrite` replaces a guide the author edited. */
export interface BuildVoiceGuideCommand extends Command, AuthorScoped {
  readonly kind: 'command';
  readonly overwrite?: boolean;
}

export function buildVoiceGuideCommand(
  props: Omit<BuildVoiceGuideCommand, 'kind'>,
): BuildVoiceGuideCommand {
  return { kind: 'command', ...props };
}

/** Save the author's own version of the guide. */
export interface SaveVoiceGuideCommand extends Command, AuthorScoped {
  readonly kind: 'command';
  readonly guide: string;
}

export function saveVoiceGuideCommand(
  props: Omit<SaveVoiceGuideCommand, 'kind'>,
): SaveVoiceGuideCommand {
  return { kind: 'command', ...props };
}
