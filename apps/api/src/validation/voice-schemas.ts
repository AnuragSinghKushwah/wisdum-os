export const voiceSampleIdParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', format: 'uuid' } },
} as const;

export const saveVoiceAnswersBodySchema = {
  type: 'object',
  required: ['answers'],
  properties: {
    answers: {
      type: 'object',
      maxProperties: 40,
      additionalProperties: {
        anyOf: [
          { type: 'string', maxLength: 500 },
          { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 500 } },
        ],
      },
    },
  },
  additionalProperties: false,
} as const;

export const addVoiceSampleBodySchema = {
  type: 'object',
  required: ['kind', 'text'],
  properties: {
    kind: { type: 'string', enum: ['onboarding_answer', 'past_post'] },
    text: { type: 'string', maxLength: 6000 },
    platform: { type: ['string', 'null'], maxLength: 64 },
    promptId: { type: ['string', 'null'], maxLength: 64 },
  },
  additionalProperties: false,
} as const;

export const buildVoiceGuideBodySchema = {
  type: 'object',
  properties: { overwrite: { type: 'boolean' } },
  additionalProperties: false,
} as const;

export const saveVoiceGuideBodySchema = {
  type: 'object',
  required: ['guide'],
  properties: { guide: { type: 'string', maxLength: 3000 } },
  additionalProperties: false,
} as const;
