'use client';

import { useState } from 'react';
import { CONTENT_PLATFORMS } from '../../../lib/content-formats';
import {
  MAX_SAMPLE_LENGTH,
  MIN_SAMPLE_LENGTH,
  addVoiceSample,
  removeVoiceSample,
} from '../../../lib/voice';
import type { VoiceProfile } from '../../../lib/voice';

const PLATFORM_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  CONTENT_PLATFORMS.map((platform) => [platform.value, platform.label]),
);

/** Lists the author's past posts and lets them paste more, each tagged with its platform. */
export function VoicePastPosts({
  profile,
  onChanged,
}: {
  readonly profile: VoiceProfile | null;
  readonly onChanged: (profile: VoiceProfile) => void;
}) {
  const [text, setText] = useState('');
  const [platform, setPlatform] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const posts = (profile?.samples ?? []).filter((sample) => sample.kind === 'past_post');

  async function add() {
    setBusy(true);
    setError(null);
    try {
      onChanged(
        await addVoiceSample({
          kind: 'past_post',
          text,
          platform: platform === '' ? null : platform,
        }),
      );
      setText('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add the post.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      onChanged(await removeVoiceSample(id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not remove the post.');
    }
  }

  const tooShort = text.trim().length < MIN_SAMPLE_LENGTH;
  return (
    <div className="space-y-3">
      {posts.length > 0 && (
        <ul className="divide-y divide-neutral-100 dark:divide-neutral-800 rounded-xl border border-neutral-200/70 dark:border-neutral-800">
          {posts.map((post) => (
            <li key={post.id} className="flex items-start justify-between gap-3 px-3 py-2">
              <span className="min-w-0 space-y-0.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                  {post.platform === null
                    ? 'Any platform'
                    : (PLATFORM_LABELS[post.platform] ?? post.platform)}
                </span>
                <span className="block truncate text-xs text-neutral-700 dark:text-neutral-300">
                  {post.text}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void remove(post.id)}
                className="shrink-0 text-[11px] font-semibold text-neutral-500 underline underline-offset-2 cursor-pointer"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={5}
        maxLength={MAX_SAMPLE_LENGTH}
        placeholder="Paste a post, article or video transcript you wrote yourself"
        aria-label="Past post"
        className="w-full rounded-xl border border-neutral-200/70 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-amber-500"
      />
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={platform}
          onChange={(event) => setPlatform(event.target.value)}
          aria-label="Where it was posted"
          className="rounded-full border border-neutral-200/70 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-1.5 text-xs"
        >
          <option value="">Where was it posted?</option>
          {CONTENT_PLATFORMS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy || tooShort}
          onClick={() => void add()}
          className="rounded-full bg-neutral-900 dark:bg-neutral-100 px-4 py-1.5 text-xs font-semibold text-white dark:text-neutral-950 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          {busy ? 'Adding…' : 'Add post'}
        </button>
      </div>
      {error !== null && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
