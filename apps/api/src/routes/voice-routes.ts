import {
  VOICE_ONBOARDING,
  addVoiceSampleCommand,
  buildVoiceGuideCommand,
  getVoiceProfileQuery,
  removeVoiceSampleCommand,
  saveVoiceAnswersCommand,
  saveVoiceGuideCommand,
} from '@wisdum/application';
import type { TenantId, UUID } from '@wisdum/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { VoiceHandlers } from '../container/tokens.js';
import { requirePrincipal } from '../middleware/auth-context.js';
import {
  addVoiceSampleBodySchema,
  buildVoiceGuideBodySchema,
  saveVoiceAnswersBodySchema,
  saveVoiceGuideBodySchema,
  voiceSampleIdParamsSchema,
} from '../validation/voice-schemas.js';

/** A voice profile belongs to one person, so every route acts on the signed-in author's own. */
function author(request: FastifyRequest): { tenantId: TenantId; userId: UUID } {
  const principal = requirePrincipal(request);
  return { tenantId: principal.tenantId, userId: principal.userId as UUID };
}

/**
 * The signed-in author's voice profile (ADR 0024): the onboarding questions, their answers and
 * writing samples, and the voice guide every draft uses.
 */
export function registerVoiceRoutes(app: FastifyInstance, handlers: VoiceHandlers): void {
  app.get('/v1/voice/onboarding', () => VOICE_ONBOARDING);

  app.get('/v1/voice/profile', async (request) => ({
    profile: await handlers.get.execute(getVoiceProfileQuery(author(request))),
  }));

  app.put(
    '/v1/voice/profile/answers',
    { schema: { body: saveVoiceAnswersBodySchema } },
    async (request) => {
      const { answers } = request.body as { answers: Record<string, string | string[]> };
      return handlers.saveAnswers.execute(saveVoiceAnswersCommand({ ...author(request), answers }));
    },
  );

  app.post(
    '/v1/voice/profile/samples',
    { schema: { body: addVoiceSampleBodySchema } },
    async (request, reply) => {
      const body = request.body as {
        kind: 'onboarding_answer' | 'past_post';
        text: string;
        platform?: string | null;
        promptId?: string | null;
      };
      const profile = await handlers.addSample.execute(
        addVoiceSampleCommand({
          ...author(request),
          sampleKind: body.kind,
          text: body.text,
          platform: body.platform ?? null,
          promptId: body.promptId ?? null,
        }),
      );
      await reply.status(201).send(profile);
    },
  );

  app.delete(
    '/v1/voice/profile/samples/:id',
    { schema: { params: voiceSampleIdParamsSchema } },
    async (request) => {
      const { id } = request.params as { id: string };
      return handlers.removeSample.execute(
        removeVoiceSampleCommand({ ...author(request), sampleId: id }),
      );
    },
  );

  app.post(
    '/v1/voice/profile/guide/build',
    { schema: { body: buildVoiceGuideBodySchema } },
    async (request) => {
      const { overwrite } = (request.body ?? {}) as { overwrite?: boolean };
      return handlers.buildGuide.execute(
        buildVoiceGuideCommand({ ...author(request), overwrite: overwrite === true }),
      );
    },
  );

  app.put(
    '/v1/voice/profile/guide',
    { schema: { body: saveVoiceGuideBodySchema } },
    async (request) => {
      const { guide } = request.body as { guide: string };
      return handlers.saveGuide.execute(saveVoiceGuideCommand({ ...author(request), guide }));
    },
  );
}
