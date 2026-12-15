import {
  AppendMessageHandler,
  GetConversationHandler,
  ListPromptsHandler,
  PromptCatalog,
  ResetPromptHandler,
  SavePromptHandler,
  StartConversationHandler,
} from '@wisdum/application';
import type { ConversationReadModel } from '@wisdum/application';
import type { ConversationRepository, PromptTemplateRepository } from '@wisdum/domain';
import {
  EventBusDomainEventPublisher,
  InMemoryConversationReadModel,
  InMemoryConversationRepository,
  InMemoryPromptTemplateRepository,
  PostgresConversationReadModel,
  PostgresConversationRepository,
  PostgresPromptTemplateRepository,
} from '@wisdum/infrastructure';
import type { Container, KernelModule } from '@wisdum/kernel';
import { AssistantConversationRuntime, TruncatingContextBuilder } from '@wisdum/platform-ai';
import type { ConversationRuntime } from '@wisdum/platform-ai';
import {
  AI_HANDLERS,
  CLOCK,
  CONVERSATION_RUNTIME,
  EVENT_BUS,
  ID_GENERATOR,
  LLM_PROVIDER,
  PG_POOL,
  PROMPT_CATALOG,
  PROMPT_HANDLERS,
  SECRET_GUARD,
} from '../tokens.js';
import type { AiHandlers } from '../tokens.js';

export class AiModule implements KernelModule {
  readonly name = 'ai';
  readonly dependsOn = ['core'];

  register(container: Container): void {
    const pool = container.resolve(PG_POOL);
    let repository: ConversationRepository;
    let readModel: ConversationReadModel;
    if (pool !== undefined) {
      const postgresRepository = new PostgresConversationRepository(pool);
      repository = postgresRepository;
      readModel = new PostgresConversationReadModel(postgresRepository);
    } else {
      const inMemoryRepository = new InMemoryConversationRepository();
      repository = inMemoryRepository;
      readModel = new InMemoryConversationReadModel(inMemoryRepository);
    }
    const events = new EventBusDomainEventPublisher(container.resolve(EVENT_BUS));
    const clock = container.resolve(CLOCK);
    const ids = container.resolve(ID_GENERATOR);

    const handlers: AiHandlers = {
      startConversation: new StartConversationHandler(repository, ids, events, clock),
      appendMessage: new AppendMessageHandler(repository, events, clock),
      getConversation: new GetConversationHandler(readModel),
    };
    container.registerValue(AI_HANDLERS, handlers);

    // Editable prompts (ADR 0025): the tenant's versions are stored as prompt templates.
    const templates: PromptTemplateRepository =
      pool !== undefined
        ? new PostgresPromptTemplateRepository(pool)
        : new InMemoryPromptTemplateRepository();
    const catalog = new PromptCatalog(templates);
    container.registerValue(PROMPT_CATALOG, catalog);
    container.registerValue(PROMPT_HANDLERS, {
      list: new ListPromptsHandler(catalog),
      save: new SavePromptHandler(
        templates,
        catalog,
        container.resolve(SECRET_GUARD),
        ids,
        events,
        clock,
      ),
      reset: new ResetPromptHandler(templates, catalog),
    });

    const llm = container.resolve(LLM_PROVIDER);
    const runtime: ConversationRuntime | undefined =
      llm !== undefined
        ? new AssistantConversationRuntime(repository, llm, new TruncatingContextBuilder(), clock)
        : undefined;
    container.registerValue(CONVERSATION_RUNTIME, runtime);
  }
}
