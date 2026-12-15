import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import {
  ListPromptsHandler,
  PromptCatalog,
  ResetPromptHandler,
  SavePromptHandler,
  SecretGuard,
} from '@wisdum/application';
import { InMemoryPromptTemplateRepository } from '@wisdum/infrastructure';
import type { IsoTimestamp, UUID } from '@wisdum/types';
import { errorHandler } from '../../middleware/error-handler.js';
import { registerPromptRoutes } from '../prompt-routes.js';

const headers = { 'x-tenant-id': '00000000-0000-4000-8000-000000000001' };

function app() {
  const server = Fastify();
  server.setErrorHandler(errorHandler);
  const templates = new InMemoryPromptTemplateRepository();
  const catalog = new PromptCatalog(templates);
  let counter = 0;
  registerPromptRoutes(server, {
    list: new ListPromptsHandler(catalog),
    save: new SavePromptHandler(
      templates,
      catalog,
      new SecretGuard(),
      { nextId: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}` as UUID },
      { publishAll: () => Promise.resolve() },
      { now: () => '2026-12-15T00:00:00.000Z' as IsoTimestamp },
    ),
    reset: new ResetPromptHandler(templates, catalog),
  });
  return server;
}

describe('prompt routes', () => {
  it('lists, saves and resets a prompt', async () => {
    const server = app();

    const listed = await server.inject({ method: 'GET', url: '/v1/prompts', headers });
    expect(listed.statusCode).toBe(200);
    const prompts = listed.json<{ prompts: { name: string; edited: boolean }[] }>().prompts;
    expect(prompts.find((p) => p.name === 'ideas.opportunities')).toMatchObject({ edited: false });

    const saved = await server.inject({
      method: 'PUT',
      url: '/v1/prompts/draft.format.x-thread',
      headers,
      payload: { text: 'Five posts at most.' },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ edited: true, revision: 1, text: 'Five posts at most.' });

    const reset = await server.inject({
      method: 'DELETE',
      url: '/v1/prompts/draft.format.x-thread',
      headers,
    });
    expect(reset.statusCode).toBe(200);
    expect(reset.json()).toMatchObject({ edited: false });
  });

  it('answers 400 for a bad variable and 404 for an unknown prompt', async () => {
    const server = app();
    const bad = await server.inject({
      method: 'PUT',
      url: '/v1/prompts/draft.format.x-thread',
      headers,
      payload: { text: 'Write about {{topic}}' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toContain('This prompt has no variables. Remove {{topic}}.');

    const unknown = await server.inject({
      method: 'PUT',
      url: '/v1/prompts/draft.format.nothing',
      headers,
      payload: { text: 'x' },
    });
    expect(unknown.statusCode).toBe(404);
  });
});
