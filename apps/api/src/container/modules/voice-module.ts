import {
  AddVoiceSampleHandler,
  BuildVoiceGuideHandler,
  GetVoiceProfileHandler,
  ProfileAuthorVoiceReader,
  RemoveVoiceSampleHandler,
  SaveVoiceAnswersHandler,
  SaveVoiceGuideHandler,
} from '@wisdum/application';
import type { VoiceHandlerDeps } from '@wisdum/application';
import type { VoiceProfileRepository } from '@wisdum/domain';
import {
  EventBusDomainEventPublisher,
  InMemoryVoiceProfileRepository,
  PostgresVoiceProfileRepository,
} from '@wisdum/infrastructure';
import type { Container, KernelModule } from '@wisdum/kernel';
import { createLlmCompletionPort } from '../llm-completion-adapter.js';
import {
  AUTHOR_VOICE_READER,
  CLOCK,
  EVENT_BUS,
  ID_GENERATOR,
  LLM_MODEL,
  LLM_PROVIDER,
  LLM_STATUS,
  PG_POOL,
  PROMPT_CATALOG,
  SECRET_GUARD,
  VOICE_HANDLERS,
  VOICE_PROFILE_REPOSITORY,
} from '../tokens.js';

/**
 * Author voice profiles (ADR 0024): the onboarding answers, writing samples and voice guide, and
 * the reader that gives every draft its author's voice.
 */
export class VoiceModule implements KernelModule {
  readonly name = 'voice';
  readonly dependsOn = ['core', 'ai'];

  register(container: Container): void {
    const pool = container.resolve(PG_POOL);
    const profiles: VoiceProfileRepository =
      pool !== undefined
        ? new PostgresVoiceProfileRepository(pool)
        : new InMemoryVoiceProfileRepository();
    container.registerValue(VOICE_PROFILE_REPOSITORY, profiles);
    container.registerValue(AUTHOR_VOICE_READER, new ProfileAuthorVoiceReader(profiles));

    const deps: VoiceHandlerDeps = {
      profiles,
      secrets: container.resolve(SECRET_GUARD),
      ids: container.resolve(ID_GENERATOR),
      events: new EventBusDomainEventPublisher(container.resolve(EVENT_BUS)),
      clock: container.resolve(CLOCK),
    };
    const llmStatus = container.resolve(LLM_STATUS);
    const llm = createLlmCompletionPort(
      container.resolve(LLM_PROVIDER),
      container.resolve(LLM_MODEL),
      llmStatus.mode === 'live' ? llmStatus.provider : undefined,
    );
    container.registerValue(VOICE_HANDLERS, {
      get: new GetVoiceProfileHandler(profiles),
      saveAnswers: new SaveVoiceAnswersHandler(deps),
      addSample: new AddVoiceSampleHandler(deps),
      removeSample: new RemoveVoiceSampleHandler(deps),
      buildGuide: new BuildVoiceGuideHandler(deps, llm, container.resolve(PROMPT_CATALOG)),
      saveGuide: new SaveVoiceGuideHandler(deps),
    });
  }
}
