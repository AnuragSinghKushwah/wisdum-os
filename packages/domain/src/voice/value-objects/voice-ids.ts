import type { UUID } from '@wisdum/types';
import { ValidationError } from '@wisdum/errors';
import { Identifier } from '../../shared/index.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(kind: string, value: string): asserts value is UUID {
  if (!UUID_PATTERN.test(value)) {
    throw new ValidationError(`${kind} must be a valid UUID`, { value });
  }
}

/** Identity of a VoiceProfile aggregate. */
export class VoiceProfileId extends Identifier<'VoiceProfileId'> {
  private constructor(id: UUID) {
    super(id);
  }

  static create(value: string): VoiceProfileId {
    assertUuid('VoiceProfileId', value);
    return new VoiceProfileId(value as UUID);
  }
}

/** Identity of a writing sample inside a voice profile. */
export class VoiceSampleId extends Identifier<'VoiceSampleId'> {
  private constructor(id: UUID) {
    super(id);
  }

  static create(value: string): VoiceSampleId {
    assertUuid('VoiceSampleId', value);
    return new VoiceSampleId(value as UUID);
  }
}
