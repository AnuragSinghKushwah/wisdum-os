import type { DomainDescriptor } from '../shared/index.js';

/**
 * Voice bounded context: how each author writes and speaks, learned from a
 * questionnaire and writing samples, so drafts sound like them (ADR 0024).
 */
export const voiceDomain: DomainDescriptor = {
  name: 'voice',
  description: 'Author voice profiles: style answers, writing samples and the voice guide.',
};

export * from './types/voice-types.js';
export * from './value-objects/voice-ids.js';
export * from './events/voice-events.js';
export * from './entities/voice-sample.js';
export * from './entities/voice-profile.js';
export * from './repositories/voice-repositories.js';
