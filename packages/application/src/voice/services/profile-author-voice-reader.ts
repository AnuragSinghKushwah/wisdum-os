import type { VoiceProfile, VoiceProfileRepository, VoiceSample } from '@wisdum/domain';
import type { TenantId, UUID } from '@wisdum/types';
import type {
  AuthorVoice,
  AuthorVoiceReader,
  VoiceExample,
} from '../../opportunity/ports/author-voice-reader.js';
import { measureVoice } from './voice-stats.js';

/** How many of the author's samples go into a draft prompt, and how long each may be. */
export const MAX_VOICE_EXAMPLES = 3;
export const MAX_VOICE_EXAMPLE_LENGTH = 1200;

/** Formats that are spoken, so the author's spoken samples suit them best after same-platform ones. */
const SPOKEN_FORMATS = new Set(['youtube_script', 'short_video', 'podcast_outline']);

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads the author's voice from their voice profile (ADR 0024). Only a profile with a guide is
 * used: a half-finished onboarding gives no voice rather than a guessed one.
 */
export class ProfileAuthorVoiceReader implements AuthorVoiceReader {
  constructor(private readonly profiles: VoiceProfileRepository) {}

  async forAuthor(
    tenantId: TenantId,
    authorUserId: string | undefined,
    platform: string,
  ): Promise<AuthorVoice | undefined> {
    const profile = await this.findProfile(tenantId, authorUserId);
    if (profile === undefined || !profile.isReady || profile.guide === null) return undefined;
    const texts = profile.samples
      .filter((sample) => sample.kind !== 'edit_pair')
      .map((sample) => sample.text);
    const stats = measureVoice(texts);
    return {
      guide: profile.guide,
      examples: pickExamples(profile.samples, platform),
      neverUse: listAnswer(profile, 'never-use'),
      neverSay: listAnswer(profile, 'never-say'),
      habits: {
        emDashesPer100Words: stats.emDashesPer100Words,
        emojisPer100Words: stats.emojisPer100Words,
        hashtagsPer100Words: stats.hashtagsPer100Words,
      },
      ownWriting: texts.join('\n\n'),
    };
  }

  private async findProfile(
    tenantId: TenantId,
    authorUserId: string | undefined,
  ): Promise<VoiceProfile | undefined> {
    if (authorUserId !== undefined) {
      if (!UUID_PATTERN.test(authorUserId)) return undefined;
      const found = await this.profiles.findByAuthor(tenantId, authorUserId as UUID);
      return found.some ? found.value : undefined;
    }
    const ready = (await this.profiles.findAll(tenantId)).filter((profile) => profile.isReady);
    return ready.length === 1 ? ready[0] : undefined;
  }
}

/**
 * Same-platform samples first, then for spoken formats the samples typed as spoken, then the rest,
 * newest first within each group. Edit pairs are not style examples.
 */
export function pickExamples(samples: readonly VoiceSample[], platform: string): VoiceExample[] {
  const spoken = SPOKEN_FORMATS.has(platform);
  const rank = (sample: VoiceSample): number => {
    if (sample.platform === platform) return 0;
    if (spoken && sample.platform !== null && SPOKEN_FORMATS.has(sample.platform)) return 1;
    return 2;
  };
  return samples
    .filter((sample) => sample.kind !== 'edit_pair')
    .map((sample, index) => ({ sample, index }))
    .sort((a, b) => rank(a.sample) - rank(b.sample) || b.index - a.index)
    .slice(0, MAX_VOICE_EXAMPLES)
    .map(({ sample }) => ({
      platform: sample.platform,
      text: shorten(sample.text, MAX_VOICE_EXAMPLE_LENGTH),
    }));
}

/** Cuts at the last sentence or line end before the limit, so an example never stops mid-word. */
function shorten(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const head = text.slice(0, limit);
  const cut = Math.max(
    head.lastIndexOf('\n'),
    head.lastIndexOf('. '),
    head.lastIndexOf('? '),
    head.lastIndexOf('! '),
    head.lastIndexOf('। '),
  );
  return (cut > limit / 2 ? head.slice(0, cut + 1) : head).trimEnd() + ' …';
}

function listAnswer(profile: VoiceProfile, question: string): readonly string[] {
  const answer = profile.answers[question];
  if (answer === undefined) return [];
  return (typeof answer === 'string' ? [answer] : answer)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
