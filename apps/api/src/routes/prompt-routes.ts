import { listPromptsQuery, resetPromptCommand, savePromptCommand } from '@wisdum/application';
import type { FastifyInstance } from 'fastify';
import type { PromptHandlers } from '../container/tokens.js';
import { requireTenantId } from '../middleware/tenant-context.js';
import { promptNameParamsSchema, savePromptBodySchema } from '../validation/prompt-schemas.js';

/**
 * The prompts an author may edit (ADR 0025): list them with their defaults and locked parts, save
 * a version, or go back to the default.
 */
export function registerPromptRoutes(app: FastifyInstance, handlers: PromptHandlers): void {
  app.get('/v1/prompts', async (request) => {
    const tenantId = requireTenantId(request);
    return { prompts: await handlers.list.execute(listPromptsQuery({ tenantId })) };
  });

  app.put(
    '/v1/prompts/:name',
    { schema: { params: promptNameParamsSchema, body: savePromptBodySchema } },
    async (request) => {
      const tenantId = requireTenantId(request);
      const { name } = request.params as { name: string };
      const { text } = request.body as { text: string };
      return handlers.save.execute(savePromptCommand({ tenantId, name, text }));
    },
  );

  app.delete(
    '/v1/prompts/:name',
    { schema: { params: promptNameParamsSchema } },
    async (request) => {
      const tenantId = requireTenantId(request);
      const { name } = request.params as { name: string };
      return handlers.reset.execute(resetPromptCommand({ tenantId, name }));
    },
  );
}
