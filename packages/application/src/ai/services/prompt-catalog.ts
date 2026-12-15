import { PromptBody } from '@wisdum/domain';
import type { PromptTemplate, PromptTemplateRepository } from '@wisdum/domain';
import type { TenantId } from '@wisdum/types';
import { NotFoundError } from '../../shared/errors.js';
import type { PromptDefinition, PromptGroup } from '../prompts/prompt-definition.js';
import { PROMPT_DEFINITIONS } from '../prompts/prompt-registry.js';

/** One prompt as the settings page shows it: the default, the text in use, and what is locked. */
export interface PromptView {
  readonly name: string;
  readonly group: PromptGroup;
  readonly title: string;
  readonly description: string;
  readonly defaultText: string;
  /** The text in use: the author's edit, or the default. */
  readonly text: string;
  readonly edited: boolean;
  /** Counts the author's saves; undefined while the default is in use. */
  readonly revision: number | undefined;
  readonly updatedAt: string | undefined;
  readonly variables: readonly string[];
  readonly locked: string;
}

/**
 * Hands out the editable part of each prompt (ADR 0025): the tenant's saved version when there is
 * one, otherwise the default from code. Without a repository (a test, or a caller that has none)
 * every prompt is its default.
 */
export class PromptCatalog {
  constructor(
    private readonly templates: PromptTemplateRepository | undefined = undefined,
    private readonly definitions: readonly PromptDefinition[] = PROMPT_DEFINITIONS,
  ) {}

  /** The prompt's text with its `{{variables}}` filled in. */
  async text(
    tenantId: TenantId,
    name: string,
    values: Readonly<Record<string, string>> = {},
  ): Promise<string> {
    const definition = this.definition(name);
    const stored = await this.stored(tenantId, name);
    const body = stored?.body ?? PromptBody.create(definition.defaultText);
    return body.render(values);
  }

  async list(tenantId: TenantId): Promise<readonly PromptView[]> {
    const stored = new Map<string, PromptTemplate>();
    if (this.templates !== undefined) {
      for (const template of await this.templates.findAll(tenantId)) {
        stored.set(template.name, template);
      }
    }
    return this.definitions.map((definition) => toView(definition, stored.get(definition.name)));
  }

  async view(tenantId: TenantId, name: string): Promise<PromptView> {
    return toView(this.definition(name), await this.stored(tenantId, name));
  }

  /** The definition of a prompt; an unknown name is a `NotFoundError`. */
  definition(name: string): PromptDefinition {
    const found = this.definitions.find((definition) => definition.name === name);
    if (found === undefined) throw new NotFoundError('There is no prompt with this name', { name });
    return found;
  }

  private async stored(tenantId: TenantId, name: string): Promise<PromptTemplate | undefined> {
    if (this.templates === undefined) return undefined;
    const found = await this.templates.findByName(tenantId, name);
    return found.some ? found.value : undefined;
  }
}

function toView(definition: PromptDefinition, stored: PromptTemplate | undefined): PromptView {
  return {
    name: definition.name,
    group: definition.group,
    title: definition.title,
    description: definition.description,
    defaultText: definition.defaultText,
    text: stored?.body.value ?? definition.defaultText,
    edited: stored !== undefined,
    revision: stored?.revision,
    updatedAt: stored?.updatedAt,
    variables: definition.variables,
    locked: definition.locked,
  };
}
