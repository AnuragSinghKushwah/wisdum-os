import {
  MAX_VOICE_GUIDE_LENGTH,
  OPPORTUNITY_TYPES,
  VoiceProfile,
  VoiceProfileId,
  VoiceSampleId,
} from '@wisdum/domain';
import type { Clock, VoiceAnswers, VoiceProfileRepository } from '@wisdum/domain';
import { AiProviderError, ConfigurationError, ValidationError } from '@wisdum/errors';
import type { TenantId, UUID } from '@wisdum/types';
import type { PromptCatalog } from '../../ai/services/prompt-catalog.js';
import { cleanModelOutput } from '../../opportunity/services/clean-model-output.js';
import { ConflictError, NotFoundError } from '../../shared/errors.js';
import type { CommandHandler, QueryHandler } from '../../shared/messages.js';
import type { DomainEventPublisher, IdGenerator, LlmCompletionPort } from '../../shared/ports.js';
import type { SecretGuard } from '../../shared/secret-guard.js';
import type {
  AddVoiceSampleCommand,
  BuildVoiceGuideCommand,
  GetVoiceProfileQuery,
  RemoveVoiceSampleCommand,
  SaveVoiceAnswersCommand,
  SaveVoiceGuideCommand,
} from '../commands/voice-commands.js';
import { toVoiceProfileDto } from '../dto/voice-profile-dto.js';
import type { VoiceProfileDto } from '../dto/voice-profile-dto.js';
import {
  MIN_SAMPLES_FOR_GUIDE,
  ONBOARDING_VERSION,
  findVoiceQuestion,
  findWritingPrompt,
} from '../onboarding/voice-onboarding.js';
import {
  VOICE_GUIDE_PROMPT,
  buildVoiceGuidePrompt,
  fitGuide,
} from '../prompts/voice-guide-prompt.js';
import { describeVoiceStats, measureVoice } from '../services/voice-stats.js';

/** A built guide is a few hundred words; this leaves room without inviting an essay. */
const GUIDE_MAX_OUTPUT_TOKENS = 1500;

/** What the voice handlers share: the repository, ids, events and clock. */
export interface VoiceHandlerDeps {
  readonly profiles: VoiceProfileRepository;
  readonly secrets: SecretGuard;
  readonly ids: IdGenerator;
  readonly events: DomainEventPublisher;
  readonly clock: Clock;
}

async function findProfile(
  deps: VoiceHandlerDeps,
  tenantId: TenantId,
  userId: UUID,
): Promise<VoiceProfile | undefined> {
  const found = await deps.profiles.findByAuthor(tenantId, userId);
  return found.some ? found.value : undefined;
}

async function findOrStartProfile(
  deps: VoiceHandlerDeps,
  tenantId: TenantId,
  userId: UUID,
): Promise<VoiceProfile> {
  return (
    (await findProfile(deps, tenantId, userId)) ??
    VoiceProfile.start(
      {
        id: VoiceProfileId.create(deps.ids.nextId()),
        tenantId,
        userId,
        onboardingVersion: ONBOARDING_VERSION,
      },
      deps.clock,
    )
  );
}

async function requireProfile(
  deps: VoiceHandlerDeps,
  tenantId: TenantId,
  userId: UUID,
): Promise<VoiceProfile> {
  const profile = await findProfile(deps, tenantId, userId);
  if (profile === undefined) {
    throw new NotFoundError('You have not started your voice profile yet.');
  }
  return profile;
}

async function persist(deps: VoiceHandlerDeps, profile: VoiceProfile): Promise<VoiceProfileDto> {
  await deps.profiles.save(profile);
  await deps.events.publishAll(profile.pullDomainEvents());
  profile.clearDomainEvents();
  return toVoiceProfileDto(profile);
}

/** The signed-in author's profile, or `null` when they have not started one. */
export class GetVoiceProfileHandler implements QueryHandler<
  GetVoiceProfileQuery,
  VoiceProfileDto | null
> {
  constructor(private readonly profiles: VoiceProfileRepository) {}

  async execute(query: GetVoiceProfileQuery): Promise<VoiceProfileDto | null> {
    const found = await this.profiles.findByAuthor(query.tenantId, query.userId);
    return found.some ? toVoiceProfileDto(found.value) : null;
  }
}

/**
 * Saves the questionnaire. Every answer must belong to a question Wisdum asks, and a choice must be
 * one the question offers, so the guide prompt only ever sees the questionnaire it was written for.
 */
export class SaveVoiceAnswersHandler implements CommandHandler<
  SaveVoiceAnswersCommand,
  VoiceProfileDto
> {
  constructor(private readonly deps: VoiceHandlerDeps) {}

  async execute(command: SaveVoiceAnswersCommand): Promise<VoiceProfileDto> {
    const answers = checkAnswers(command.answers);
    this.deps.secrets.ensureNoSecrets(
      Object.entries(answers).map(([id, value]) => ({
        name: findVoiceQuestion(id)?.text ?? id,
        text: typeof value === 'string' ? value : value.join('\n'),
      })),
    );
    const profile = await findOrStartProfile(this.deps, command.tenantId, command.userId);
    profile.saveAnswers(answers, ONBOARDING_VERSION, this.deps.clock);
    return persist(this.deps, profile);
  }
}

/** Adds an onboarding answer or a past post. A sample holding a credential is refused (ADR 0026). */
export class AddVoiceSampleHandler implements CommandHandler<
  AddVoiceSampleCommand,
  VoiceProfileDto
> {
  constructor(private readonly deps: VoiceHandlerDeps) {}

  async execute(command: AddVoiceSampleCommand): Promise<VoiceProfileDto> {
    let platform = command.platform?.trim() || null;
    const promptId = command.promptId?.trim() || null;
    if (command.sampleKind === 'onboarding_answer') {
      const prompt = promptId === null ? undefined : findWritingPrompt(promptId);
      if (prompt === undefined) {
        throw new ValidationError('Unknown writing prompt', { promptId });
      }
      platform = prompt.platform;
    } else if (platform !== null && !(OPPORTUNITY_TYPES as readonly string[]).includes(platform)) {
      throw new ValidationError('Unknown platform', { platform });
    }
    this.deps.secrets.ensureNoSecrets([{ name: 'sample', text: command.text }]);

    const profile = await findOrStartProfile(this.deps, command.tenantId, command.userId);
    profile.addSample(
      {
        id: VoiceSampleId.create(this.deps.ids.nextId()),
        kind: command.sampleKind,
        text: command.text,
        platform,
        promptId: command.sampleKind === 'onboarding_answer' ? promptId : null,
      },
      this.deps.clock,
    );
    return persist(this.deps, profile);
  }
}

export class RemoveVoiceSampleHandler implements CommandHandler<
  RemoveVoiceSampleCommand,
  VoiceProfileDto
> {
  constructor(private readonly deps: VoiceHandlerDeps) {}

  async execute(command: RemoveVoiceSampleCommand): Promise<VoiceProfileDto> {
    const profile = await requireProfile(this.deps, command.tenantId, command.userId);
    const sampleId = VoiceSampleId.create(command.sampleId);
    if (!profile.hasSample(sampleId)) {
      throw new NotFoundError('Sample not found', { sampleId: command.sampleId });
    }
    profile.removeSample(sampleId, this.deps.clock);
    return persist(this.deps, profile);
  }
}

/** Saves the author's own version of the guide. It may not hold a credential (ADR 0026). */
export class SaveVoiceGuideHandler implements CommandHandler<
  SaveVoiceGuideCommand,
  VoiceProfileDto
> {
  constructor(private readonly deps: VoiceHandlerDeps) {}

  async execute(command: SaveVoiceGuideCommand): Promise<VoiceProfileDto> {
    this.deps.secrets.ensureNoSecrets([{ name: 'guide', text: command.guide }]);
    const profile = await findOrStartProfile(this.deps, command.tenantId, command.userId);
    profile.editGuide(command.guide, this.deps.clock);
    return persist(this.deps, profile);
  }
}

/**
 * Has the model write the voice guide from the answers, the samples and measures counted in code
 * (ADR 0024). Refuses the offline demo model, whose canned text would describe nobody's voice, and
 * refuses to replace a guide the author edited unless they say so.
 */
export class BuildVoiceGuideHandler implements CommandHandler<
  BuildVoiceGuideCommand,
  VoiceProfileDto
> {
  constructor(
    private readonly deps: VoiceHandlerDeps,
    private readonly llm: LlmCompletionPort,
    private readonly prompts: PromptCatalog,
  ) {}

  async execute(command: BuildVoiceGuideCommand): Promise<VoiceProfileDto> {
    const profile = await requireProfile(this.deps, command.tenantId, command.userId);
    if (profile.samples.length < MIN_SAMPLES_FOR_GUIDE) {
      throw new ValidationError(
        `Write at least ${MIN_SAMPLES_FOR_GUIDE} pieces, or add past posts, before building your voice guide.`,
        { samples: profile.samples.length, needed: MIN_SAMPLES_FOR_GUIDE },
      );
    }
    if (profile.guideEditedByAuthor && command.overwrite !== true) {
      throw new ConflictError(
        'You edited your voice guide. Building it again replaces your changes.',
        { reason: 'guide_edited_by_author' },
      );
    }
    if (this.llm.isMock === true) {
      throw new ConfigurationError(
        'No AI provider is configured, so your voice guide cannot be built. ' +
          'Set ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, NVIDIA_API_KEY or OLLAMA_HOST and restart the API.',
      );
    }

    const samples = profile.samples;
    const prompt = buildVoiceGuidePrompt({
      instructions: await this.prompts.text(command.tenantId, VOICE_GUIDE_PROMPT),
      answers: profile.answers,
      stats: describeVoiceStats(measureVoice(samples.map((sample) => sample.text))),
      samples: samples.map((sample) => ({
        kind: sample.kind,
        platform: sample.platform,
        promptId: sample.promptId,
        text: sample.text,
      })),
    });
    const guide = fitGuide(
      cleanModelOutput(
        await this.llm.complete(prompt, { maxOutputTokens: GUIDE_MAX_OUTPUT_TOKENS }),
      ),
      MAX_VOICE_GUIDE_LENGTH,
    );
    if (guide.length === 0) {
      throw new AiProviderError('The AI returned an empty voice guide. Try again.');
    }
    profile.useBuiltGuide(guide, this.deps.clock, { overwrite: true });
    return persist(this.deps, profile);
  }
}

function checkAnswers(answers: Readonly<Record<string, unknown>>): VoiceAnswers {
  const checked: Record<string, string | readonly string[]> = {};
  for (const [id, value] of Object.entries(answers)) {
    const question = findVoiceQuestion(id);
    if (question === undefined) {
      throw new ValidationError('Unknown question', { question: id });
    }
    const options = question.options ?? [];
    if (question.kind === 'single' || question.kind === 'text') {
      if (typeof value !== 'string') {
        throw new ValidationError(`"${question.text}" takes one answer`, { question: id });
      }
      if (question.kind === 'single' && value !== '' && !options.includes(value)) {
        throw new ValidationError(`"${value}" is not a choice for "${question.text}"`, {
          question: id,
        });
      }
      checked[id] = value;
      continue;
    }
    const list = typeof value === 'string' ? value.split('\n') : value;
    if (!Array.isArray(list) || list.some((item) => typeof item !== 'string')) {
      throw new ValidationError(`"${question.text}" takes a list`, { question: id });
    }
    const items = list as readonly string[];
    if (question.kind === 'multi') {
      const unknown = items.find((item) => item !== '' && !options.includes(item));
      if (unknown !== undefined) {
        throw new ValidationError(`"${unknown}" is not a choice for "${question.text}"`, {
          question: id,
        });
      }
    }
    checked[id] = items;
  }
  return checked;
}
