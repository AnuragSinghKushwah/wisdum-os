import type { TenantId } from '@wisdum/types';

/** One piece of the author's own writing, shown to the model as a style example. */
export interface VoiceExample {
  readonly platform: string | null;
  readonly text: string;
}

/** How often the author uses things a model tends to overuse, per 100 words of their samples. */
export interface VoiceHabits {
  readonly emDashesPer100Words: number;
  readonly emojisPer100Words: number;
  readonly hashtagsPer100Words: number;
}

/** What a draft needs to sound like its author (ADR 0024). */
export interface AuthorVoice {
  /** The author's voice guide, in Markdown under fixed headings. */
  readonly guide: string;
  /** Up to three short samples of the author's writing, the draft's platform first. */
  readonly examples: readonly VoiceExample[];
  /** Words and phrases the author never wants in their content. */
  readonly neverUse: readonly string[];
  /** Things never to say in the author's name. */
  readonly neverSay: readonly string[];
  /** Measured from the samples, so the slop check does not flag what the author really does. */
  readonly habits?: VoiceHabits;
  /**
   * All of the author's samples, joined. A word on the slop list that the author uses themselves is
   * their voice, not slop, so the check leaves it alone.
   */
  readonly ownWriting?: string;
}

/**
 * Finds the voice to write a draft in. The opportunity context depends on this port; the voice
 * context implements it, so neither imports the other's aggregates.
 */
export interface AuthorVoiceReader {
  /**
   * The author's voice for a draft of `platform`, or `undefined` when they have no finished
   * profile. Without an author (an agent task) it uses the tenant's profile when there is exactly
   * one.
   */
  forAuthor(
    tenantId: TenantId,
    authorUserId: string | undefined,
    platform: string,
  ): Promise<AuthorVoice | undefined>;
}
