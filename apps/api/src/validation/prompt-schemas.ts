export const promptNameParamsSchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string', minLength: 1, maxLength: 128 } },
} as const;

export const savePromptBodySchema = {
  type: 'object',
  required: ['text'],
  properties: { text: { type: 'string', maxLength: 20000 } },
  additionalProperties: false,
} as const;
