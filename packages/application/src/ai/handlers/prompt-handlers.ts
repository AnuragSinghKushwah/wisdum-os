import { PromptBody, PromptTemplate, PromptTemplateId } from '@wisdum/domain';
import type { Clock, PromptTemplateRepository } from '@wisdum/domain';
import { ValidationError } from '@wisdum/errors';
import type { CommandHandler, QueryHandler } from '../../shared/messages.js';
import type { DomainEventPublisher, IdGenerator } from '../../shared/ports.js';
import type { SecretGuard } from '../../shared/secret-guard.js';
import type {
  ListPromptsQuery,
  ResetPromptCommand,
  SavePromptCommand,
} from '../commands/prompt-commands.js';
import type { PromptCatalog, PromptView } from '../services/prompt-catalog.js';

/** Longest prompt text an author may save. The longest default is about 2,000 characters. */
export const MAX_PROMPT_LENGTH = 20_000;

/**
 * Saves the author's version of a prompt as the tenant's `PromptTemplate` (ADR 0025). The text may
 * use only the variables its prompt offers, and may not hold a credential (ADR 0026). Saving the
 * default text unchanged goes back to the default.
 */
export class SavePromptHandler implements CommandHandler<SavePromptCommand, PromptView> {
  constructor(
    private readonly templates: PromptTemplateRepository,
    private readonly catalog: PromptCatalog,
    private readonly secrets: SecretGuard,
    private readonly ids: IdGenerator,
    private readonly events: DomainEventPublisher,
    private readonly clock: Clock,
  ) {}

  async execute(command: SavePromptCommand): Promise<PromptView> {
    const definition = this.catalog.definition(command.name);
    const text = command.text.replace(/\r\n/g, '\n');
    if (text.trim().length === 0) {
      throw new ValidationError('A prompt cannot be empty. Use "Reset to default" to start over.');
    }
    if (text.length > MAX_PROMPT_LENGTH) {
      throw new ValidationError(`A prompt can be at most ${MAX_PROMPT_LENGTH} characters long.`, {
        length: text.length,
      });
    }
    this.secrets.ensureNoSecrets([{ name: 'prompt', text }]);

    const body = PromptBody.create(text);
    const unknown = body.variables.filter((variable) => !definition.variables.includes(variable));
    if (unknown.length > 0) {
      const offered =
        definition.variables.length > 0
          ? `This prompt can only use ${definition.variables.map((v) => `{{${v}}}`).join(' and ')}.`
          : 'This prompt has no variables.';
      throw new ValidationError(`${offered} Remove ${unknown.map((v) => `{{${v}}}`).join(', ')}.`, {
        unknown,
      });
    }

    const found = await this.templates.findByName(command.tenantId, definition.name);
    if (text === definition.defaultText) {
      if (found.some) await this.templates.delete(found.value);
      return this.catalog.view(command.tenantId, definition.name);
    }

    const template = found.some
      ? found.value
      : PromptTemplate.create(
          {
            id: PromptTemplateId.create(this.ids.nextId()),
            tenantId: command.tenantId,
            name: definition.name,
            description: definition.description,
            body,
          },
          this.clock,
        );
    if (found.some) template.updateBody(body, this.clock);
    await this.templates.save(template);
    await this.events.publishAll(template.pullDomainEvents());
    template.clearDomainEvents();
    return this.catalog.view(command.tenantId, definition.name);
  }
}

/** Removes the author's version of a prompt, so the default is used again. */
export class ResetPromptHandler implements CommandHandler<ResetPromptCommand, PromptView> {
  constructor(
    private readonly templates: PromptTemplateRepository,
    private readonly catalog: PromptCatalog,
  ) {}

  async execute(command: ResetPromptCommand): Promise<PromptView> {
    const definition = this.catalog.definition(command.name);
    const found = await this.templates.findByName(command.tenantId, definition.name);
    if (found.some) await this.templates.delete(found.value);
    return this.catalog.view(command.tenantId, definition.name);
  }
}

export class ListPromptsHandler implements QueryHandler<ListPromptsQuery, readonly PromptView[]> {
  constructor(private readonly catalog: PromptCatalog) {}

  execute(query: ListPromptsQuery): Promise<readonly PromptView[]> {
    return this.catalog.list(query.tenantId);
  }
}
