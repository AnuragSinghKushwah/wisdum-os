import type { IsoTimestamp, TenantId, UUID } from '@wisdum/types';
import { InvariantViolationError, ValidationError } from '@wisdum/errors';
import { AggregateRoot } from '../../shared/index.js';
import type { Clock } from '../../shared/index.js';
import type { VoiceProfileId, VoiceSampleId } from '../value-objects/voice-ids.js';
import { VoiceSample } from './voice-sample.js';
import type { NewVoiceSample } from './voice-sample.js';
import {
  MAX_VOICE_ANSWER_CHOICES,
  MAX_VOICE_ANSWER_LENGTH,
  MAX_VOICE_ANSWERS,
  MAX_VOICE_GUIDE_LENGTH,
  MAX_VOICE_SAMPLES,
} from '../types/voice-types.js';
import type { VoiceAnswers, VoiceAnswerValue, VoiceProfileStatus } from '../types/voice-types.js';
import {
  VOICE_EVENT_SCHEMA_VERSION,
  VOICE_GUIDE_BUILT,
  VOICE_GUIDE_EDITED,
  VOICE_PROFILE_CREATED,
  VOICE_SAMPLE_ADDED,
  VOICE_SAMPLE_REMOVED,
} from '../events/voice-events.js';
import type { AnyVoiceEvent } from '../events/voice-events.js';

const ANSWER_KEY_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;

/** What callers give to start a voice profile. */
export interface StartVoiceProfileProps {
  readonly id: VoiceProfileId;
  readonly tenantId: TenantId;
  readonly userId: UUID;
  readonly onboardingVersion: number;
}

/** Full state needed to rehydrate a voice profile (no events are raised). */
export interface VoiceProfileSnapshot {
  readonly id: VoiceProfileId;
  readonly tenantId: TenantId;
  readonly userId: UUID;
  readonly status: VoiceProfileStatus;
  readonly onboardingVersion: number;
  readonly answers: VoiceAnswers;
  readonly guide: string | null;
  readonly guideEditedByAuthor: boolean;
  readonly guideBuiltAt: IsoTimestamp | null;
  readonly samples: readonly VoiceSample[];
  readonly createdAt: IsoTimestamp;
  readonly updatedAt: IsoTimestamp;
}

type VoiceProfileState = {
  -readonly [K in keyof Omit<VoiceProfileSnapshot, 'samples'>]: VoiceProfileSnapshot[K];
} & { samples: VoiceSample[] };

/**
 * How one author writes and speaks, learned from their answers and samples
 * (ADR 0024). The guide is what every draft prompt uses. The author can edit
 * it; once they have, a rebuilt guide only replaces it when they ask.
 */
export class VoiceProfile extends AggregateRoot<VoiceProfileId> {
  private readonly state: VoiceProfileState;

  private constructor(snapshot: VoiceProfileSnapshot) {
    super(snapshot.id);
    this.state = { ...snapshot, samples: [...snapshot.samples] };
  }

  static start(props: StartVoiceProfileProps, clock: Clock): VoiceProfile {
    assertOnboardingVersion(props.onboardingVersion);
    const now = clock.now();
    const profile = new VoiceProfile({
      id: props.id,
      tenantId: props.tenantId,
      userId: props.userId,
      status: 'onboarding',
      onboardingVersion: props.onboardingVersion,
      answers: {},
      guide: null,
      guideEditedByAuthor: false,
      guideBuiltAt: null,
      samples: [],
      createdAt: now,
      updatedAt: now,
    });
    profile.raise({
      ...profile.eventEnvelope(now),
      eventType: VOICE_PROFILE_CREATED,
      payload: {
        voiceProfileId: props.id.value(),
        userId: props.userId,
        onboardingVersion: props.onboardingVersion,
      },
    });
    return profile;
  }

  /** Rehydrate an existing profile from persisted state. Raises no events. */
  static reconstitute(snapshot: VoiceProfileSnapshot): VoiceProfile {
    return new VoiceProfile(snapshot);
  }

  /** Replace the questionnaire answers. Empty answers are dropped. */
  saveAnswers(answers: VoiceAnswers, onboardingVersion: number, clock: Clock): void {
    assertOnboardingVersion(onboardingVersion);
    this.state.answers = normalizeAnswers(answers);
    this.state.onboardingVersion = onboardingVersion;
    this.state.updatedAt = clock.now();
  }

  /**
   * Add a writing sample. A new answer to an onboarding prompt replaces the
   * earlier answer to the same prompt.
   */
  addSample(props: NewVoiceSample, clock: Clock): VoiceSample {
    const now = clock.now();
    const sample = VoiceSample.create(props, now);
    const replaced =
      sample.kind === 'onboarding_answer'
        ? this.state.samples.find(
            (existing) =>
              existing.kind === 'onboarding_answer' && existing.promptId === sample.promptId,
          )
        : undefined;
    if (replaced === undefined && this.state.samples.length >= MAX_VOICE_SAMPLES) {
      throw new InvariantViolationError(
        `A voice profile can hold at most ${MAX_VOICE_SAMPLES} samples. Remove one first.`,
        { limit: MAX_VOICE_SAMPLES },
      );
    }
    if (replaced !== undefined) {
      this.dropSample(replaced.getId(), now);
    }
    this.state.samples.push(sample);
    this.state.updatedAt = now;
    this.raise({
      ...this.eventEnvelope(now),
      eventType: VOICE_SAMPLE_ADDED,
      payload: {
        voiceProfileId: this.id.value(),
        voiceSampleId: sample.getId().value(),
        kind: sample.kind,
        platform: sample.platform,
        length: sample.text.length,
      },
    });
    return sample;
  }

  hasSample(sampleId: VoiceSampleId): boolean {
    return this.state.samples.some((sample) => sample.getId().equals(sampleId));
  }

  removeSample(sampleId: VoiceSampleId, clock: Clock): void {
    if (!this.hasSample(sampleId)) {
      throw new InvariantViolationError('This sample is not part of the voice profile', {
        voiceSampleId: sampleId.value(),
      });
    }
    const now = clock.now();
    this.dropSample(sampleId, now);
    this.state.updatedAt = now;
  }

  /**
   * Use a guide Wisdum built from the answers and samples. When the author
   * edited the current guide, it is only replaced with `overwrite`.
   */
  useBuiltGuide(guide: string, clock: Clock, options: { overwrite?: boolean } = {}): void {
    if (this.state.guideEditedByAuthor && options.overwrite !== true) {
      throw new InvariantViolationError(
        'You edited your voice guide. Rebuilding it would replace your changes.',
        { reason: 'guide_edited_by_author' },
      );
    }
    const text = normalizeGuide(guide);
    const now = clock.now();
    this.state.guide = text;
    this.state.guideEditedByAuthor = false;
    this.state.guideBuiltAt = now;
    this.state.status = 'ready';
    this.state.updatedAt = now;
    this.raise({
      ...this.eventEnvelope(now),
      eventType: VOICE_GUIDE_BUILT,
      payload: { voiceProfileId: this.id.value(), length: text.length },
    });
  }

  /** The author's own version of the guide. */
  editGuide(guide: string, clock: Clock): void {
    const text = normalizeGuide(guide);
    if (text === this.state.guide) return;
    const now = clock.now();
    this.state.guide = text;
    this.state.guideEditedByAuthor = true;
    this.state.status = 'ready';
    this.state.updatedAt = now;
    this.raise({
      ...this.eventEnvelope(now),
      eventType: VOICE_GUIDE_EDITED,
      payload: { voiceProfileId: this.id.value(), length: text.length },
    });
  }

  get tenantId(): TenantId {
    return this.state.tenantId;
  }

  get userId(): UUID {
    return this.state.userId;
  }

  get status(): VoiceProfileStatus {
    return this.state.status;
  }

  get isReady(): boolean {
    return this.state.status === 'ready' && this.state.guide !== null;
  }

  get onboardingVersion(): number {
    return this.state.onboardingVersion;
  }

  get answers(): VoiceAnswers {
    return this.state.answers;
  }

  get guide(): string | null {
    return this.state.guide;
  }

  get guideEditedByAuthor(): boolean {
    return this.state.guideEditedByAuthor;
  }

  get guideBuiltAt(): IsoTimestamp | null {
    return this.state.guideBuiltAt;
  }

  get samples(): readonly VoiceSample[] {
    return [...this.state.samples];
  }

  get createdAt(): IsoTimestamp {
    return this.state.createdAt;
  }

  get updatedAt(): IsoTimestamp {
    return this.state.updatedAt;
  }

  private dropSample(sampleId: VoiceSampleId, now: IsoTimestamp): void {
    this.state.samples = this.state.samples.filter((sample) => !sample.getId().equals(sampleId));
    this.raise({
      ...this.eventEnvelope(now),
      eventType: VOICE_SAMPLE_REMOVED,
      payload: { voiceProfileId: this.id.value(), voiceSampleId: sampleId.value() },
    });
  }

  private raise(event: AnyVoiceEvent): void {
    this.addDomainEvent(event);
  }

  private eventEnvelope(occurredAt: IsoTimestamp): {
    aggregateId: VoiceProfileId;
    tenantId: TenantId;
    occurredAt: IsoTimestamp;
    version: number;
  } {
    return {
      aggregateId: this.id,
      tenantId: this.state.tenantId,
      occurredAt,
      version: VOICE_EVENT_SCHEMA_VERSION,
    };
  }
}

function assertOnboardingVersion(version: number): void {
  if (!Number.isInteger(version) || version < 1) {
    throw new ValidationError('Onboarding version must be a positive whole number', { version });
  }
}

function normalizeGuide(guide: string): string {
  const text = guide.replace(/\r\n?/g, '\n').trim();
  if (text.length === 0) {
    throw new ValidationError('The voice guide cannot be empty');
  }
  if (text.length > MAX_VOICE_GUIDE_LENGTH) {
    throw new ValidationError(
      `The voice guide can be at most ${MAX_VOICE_GUIDE_LENGTH} characters, because it goes into every draft.`,
      { length: text.length },
    );
  }
  return text;
}

function normalizeAnswers(answers: VoiceAnswers): VoiceAnswers {
  const result: Record<string, VoiceAnswerValue> = {};
  for (const [key, value] of Object.entries(answers)) {
    if (!ANSWER_KEY_PATTERN.test(key)) {
      throw new ValidationError('Unknown question', { question: key });
    }
    const normalized = normalizeAnswer(key, value);
    if (normalized !== null) result[key] = normalized;
  }
  if (Object.keys(result).length > MAX_VOICE_ANSWERS) {
    throw new ValidationError(`At most ${MAX_VOICE_ANSWERS} answers can be saved`);
  }
  return Object.freeze(result);
}

function normalizeAnswer(key: string, value: VoiceAnswerValue): VoiceAnswerValue | null {
  if (typeof value === 'string') {
    const text = value.trim();
    assertAnswerLength(key, text);
    return text.length === 0 ? null : text;
  }
  if (!Array.isArray(value)) {
    throw new ValidationError('An answer must be text or a list of choices', { question: key });
  }
  const choices = [
    ...new Set(
      value
        .map((choice: unknown) => (typeof choice === 'string' ? choice.trim() : ''))
        .filter((choice) => choice.length > 0),
    ),
  ];
  if (choices.length > MAX_VOICE_ANSWER_CHOICES) {
    throw new ValidationError(`An answer can list at most ${MAX_VOICE_ANSWER_CHOICES} items`, {
      question: key,
    });
  }
  for (const choice of choices) assertAnswerLength(key, choice);
  return choices.length === 0 ? null : Object.freeze(choices);
}

function assertAnswerLength(key: string, text: string): void {
  if (text.length > MAX_VOICE_ANSWER_LENGTH) {
    throw new ValidationError(`An answer can be at most ${MAX_VOICE_ANSWER_LENGTH} characters`, {
      question: key,
    });
  }
}
