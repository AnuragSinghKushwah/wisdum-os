import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import {
  AddVoiceSampleHandler,
  BuildVoiceGuideHandler,
  GetVoiceProfileHandler,
  PromptCatalog,
  RemoveVoiceSampleHandler,
  SaveVoiceAnswersHandler,
  SaveVoiceGuideHandler,
  SecretGuard,
  VOICE_GUIDE_HEADINGS,
} from '@wisdum/application';
import type { LlmCompletionPort, VoiceHandlerDeps } from '@wisdum/application';
import { InMemoryVoiceProfileRepository } from '@wisdum/infrastructure';
import type { IsoTimestamp, TenantId, UUID } from '@wisdum/types';
import type { AuthPrincipal } from '../../middleware/auth-context.js';
import { errorHandler } from '../../middleware/error-handler.js';
import { registerVoiceRoutes } from '../voice-routes.js';

const TENANT = '00000000-0000-4000-8000-000000000001' as TenantId;
const ALICE = '00000000-0000-4000-8000-0000000000aa';
const BOB = '00000000-0000-4000-8000-0000000000bb';
const PIECE =
  'Dekho, most beginners lose money because they trade without a plan. Simple baat hai.';
const GUIDE = VOICE_GUIDE_HEADINGS.map((heading) => `## ${heading}\n- I keep it short.`).join('\n');

const llm: LlmCompletionPort = { complete: () => Promise.resolve(GUIDE) };

/** Signs each request in as the user named in the `x-test-user` header, or not at all. */
function app() {
  const server = Fastify();
  server.setErrorHandler(errorHandler);
  server.addHook('onRequest', (request, reply, done) => {
    const user = request.headers['x-test-user'];
    if (typeof user === 'string') {
      request.principal = { kind: 'user', userId: user, tenantId: TENANT } as AuthPrincipal;
    }
    done();
  });
  const profiles = new InMemoryVoiceProfileRepository();
  let counter = 0;
  const deps: VoiceHandlerDeps = {
    profiles,
    secrets: new SecretGuard(),
    ids: { nextId: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}` as UUID },
    events: { publishAll: () => Promise.resolve() },
    clock: { now: () => '2026-12-15T00:00:00.000Z' as IsoTimestamp },
  };
  registerVoiceRoutes(server, {
    get: new GetVoiceProfileHandler(profiles),
    saveAnswers: new SaveVoiceAnswersHandler(deps),
    addSample: new AddVoiceSampleHandler(deps),
    removeSample: new RemoveVoiceSampleHandler(deps),
    buildGuide: new BuildVoiceGuideHandler(deps, llm, new PromptCatalog()),
    saveGuide: new SaveVoiceGuideHandler(deps),
  });
  return server;
}

const as = (user: string) => ({ 'x-test-user': user });

describe('voice routes', () => {
  it('serves the onboarding questions and writing prompts', async () => {
    const response = await app().inject({
      method: 'GET',
      url: '/v1/voice/onboarding',
      headers: as(ALICE),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ writingPrompts: unknown[]; questions: { id: string }[] }>();
    expect(body.writingPrompts).toHaveLength(5);
    expect(body.questions.map((question) => question.id)).toContain('language-spoken');
  });

  it('refuses a request with no signed-in author', async () => {
    const response = await app().inject({ method: 'GET', url: '/v1/voice/profile' });
    expect(response.statusCode).toBe(401);
  });

  it('runs onboarding end to end: answers, pieces, guide, own edit', async () => {
    const server = app();
    const empty = await server.inject({
      method: 'GET',
      url: '/v1/voice/profile',
      headers: as(ALICE),
    });
    expect(empty.json()).toEqual({ profile: null });

    const answered = await server.inject({
      method: 'PUT',
      url: '/v1/voice/profile/answers',
      headers: as(ALICE),
      payload: { answers: { emojis: 'Never', 'never-use': ['delve'] } },
    });
    expect(answered.statusCode).toBe(200);

    for (const promptId of ['beginner-mistakes', 'own-mistake', 'on-camera']) {
      const added = await server.inject({
        method: 'POST',
        url: '/v1/voice/profile/samples',
        headers: as(ALICE),
        payload: { kind: 'onboarding_answer', promptId, text: PIECE },
      });
      expect(added.statusCode).toBe(201);
    }

    const built = await server.inject({
      method: 'POST',
      url: '/v1/voice/profile/guide/build',
      headers: as(ALICE),
      payload: {},
    });
    expect(built.statusCode).toBe(200);
    expect(built.json()).toMatchObject({ ready: true, guide: GUIDE, canBuildGuide: true });

    const edited = await server.inject({
      method: 'PUT',
      url: '/v1/voice/profile/guide',
      headers: as(ALICE),
      payload: { guide: 'My own guide.' },
    });
    expect(edited.json()).toMatchObject({ guide: 'My own guide.', guideEditedByAuthor: true });

    const rebuilt = await server.inject({
      method: 'POST',
      url: '/v1/voice/profile/guide/build',
      headers: as(ALICE),
      payload: {},
    });
    expect(rebuilt.statusCode).toBe(409);
  });

  it("keeps each author's profile to themselves", async () => {
    const server = app();
    await server.inject({
      method: 'POST',
      url: '/v1/voice/profile/samples',
      headers: as(ALICE),
      payload: { kind: 'past_post', platform: 'linkedin_post', text: PIECE },
    });
    const bob = await server.inject({ method: 'GET', url: '/v1/voice/profile', headers: as(BOB) });
    expect(bob.json()).toEqual({ profile: null });
  });

  it('removes a sample, and answers 404 for one that is not there', async () => {
    const server = app();
    const added = await server.inject({
      method: 'POST',
      url: '/v1/voice/profile/samples',
      headers: as(ALICE),
      payload: { kind: 'past_post', text: PIECE },
    });
    const sampleId = added.json<{ samples: { id: string }[] }>().samples[0]?.id ?? '';
    const removed = await server.inject({
      method: 'DELETE',
      url: `/v1/voice/profile/samples/${sampleId}`,
      headers: as(ALICE),
    });
    expect(removed.json<{ samples: unknown[] }>().samples).toHaveLength(0);
    const again = await server.inject({
      method: 'DELETE',
      url: `/v1/voice/profile/samples/${sampleId}`,
      headers: as(ALICE),
    });
    expect(again.statusCode).toBe(404);
  });

  it('refuses a sample that holds a credential, without echoing it', async () => {
    const token = ['gh', 'p_', 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7cF0iLxR2u'].join('');
    const response = await app().inject({
      method: 'POST',
      url: '/v1/voice/profile/samples',
      headers: as(ALICE),
      payload: { kind: 'past_post', text: `${PIECE}\n${token}` },
    });
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('GitHub token on line 2');
    expect(response.body).not.toContain(token);
  });
});
