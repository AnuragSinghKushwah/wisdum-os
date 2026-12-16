import type { IsoTimestamp } from '@wisdum/types';
import { ValidationError } from '@wisdum/errors';
import { Entity } from '../../shared/index.js';
import type { VoiceSampleId } from '../value-objects/voice-ids.js';
import {
  MAX_VOICE_SAMPLE_LENGTH,
  MIN_VOICE_SAMPLE_LENGTH,
  VOICE_SAMPLE_KINDS,
} from '../types/voice-types.js';
import type { VoiceSampleKind } from '../types/voice-types.js';

/** A content format such as `linkedin_post`, or `other`. */
const PLATFORM_PATTERN = /^[a-z][a-z0-9_]{1,63}$/;
/** The id of an onboarding writing prompt, such as `beginner-mistakes`. */
const PROMPT_ID_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;

/** Full state of a writing sample. */
export interface VoiceSampleSnapshot {
  readonly id: VoiceSampleId;
  readonly kind: VoiceSampleKind;
  readonly platform: string | null;
  readonly promptId: string | null;
  readonly text: string;
  readonly createdAt: IsoTimestamp;
}

/** What callers give to add a writing sample. */
export interface NewVoiceSample {
  readonly id: VoiceSampleId;
  readonly kind: VoiceSampleKind;
  readonly text: string;
  readonly platform?: string | null;
  readonly promptId?: string | null;
}

/**
 * Something the author wrote or said, kept so Wisdum can learn how they
 * write. A sample is never edited: to change one, remove it and add a new one.
 */
export class VoiceSample extends Entity<VoiceSampleId> {
  private constructor(private readonly state: VoiceSampleSnapshot) {
    super(state.id);
  }

  static create(props: NewVoiceSample, createdAt: IsoTimestamp): VoiceSample {
    if (!VOICE_SAMPLE_KINDS.includes(props.kind)) {
      throw new ValidationError('Unknown sample kind', { kind: props.kind });
    }
    const text = normalizeText(props.text);
    if (text.length < MIN_VOICE_SAMPLE_LENGTH) {
      throw new ValidationError(
        `A sample needs at least ${MIN_VOICE_SAMPLE_LENGTH} characters, so there is a style to learn from.`,
        { length: text.length },
      );
    }
    if (text.length > MAX_VOICE_SAMPLE_LENGTH) {
      throw new ValidationError(
        `A sample can be at most ${MAX_VOICE_SAMPLE_LENGTH} characters. Paste a shorter part of it.`,
        { length: text.length },
      );
    }
    const platform = props.platform?.trim() || null;
    if (platform !== null && !PLATFORM_PATTERN.test(platform)) {
      throw new ValidationError('Unknown platform', { platform });
    }
    const promptId = props.promptId?.trim() || null;
    if (promptId !== null && !PROMPT_ID_PATTERN.test(promptId)) {
      throw new ValidationError('Unknown writing prompt', { promptId });
    }
    if (props.kind === 'onboarding_answer' && promptId === null) {
      throw new ValidationError('An onboarding answer must say which writing prompt it answers');
    }
    return new VoiceSample({ id: props.id, kind: props.kind, platform, promptId, text, createdAt });
  }

  static reconstitute(snapshot: VoiceSampleSnapshot): VoiceSample {
    return new VoiceSample(snapshot);
  }

  get kind(): VoiceSampleKind {
    return this.state.kind;
  }

  get platform(): string | null {
    return this.state.platform;
  }

  get promptId(): string | null {
    return this.state.promptId;
  }

  get text(): string {
    return this.state.text;
  }

  get createdAt(): IsoTimestamp {
    return this.state.createdAt;
  }
}

/** Trim and use plain line endings, keeping the author's spacing inside the text. */
function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim();
}
