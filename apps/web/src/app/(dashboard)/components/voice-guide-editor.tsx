'use client';

import { useEffect, useState } from 'react';
import { ApiError } from '../../../lib/api-client';
import { MAX_GUIDE_LENGTH, buildVoiceGuide, saveVoiceGuide } from '../../../lib/voice';
import type { VoiceProfile } from '../../../lib/voice';

/**
 * Builds the voice guide from the author's answers and samples, and lets them edit it. A guide the
 * author edited is only rebuilt after they confirm, because rebuilding replaces their changes.
 */
export function VoiceGuideEditor({
  profile,
  onChanged,
}: {
  readonly profile: VoiceProfile;
  readonly onChanged: (profile: VoiceProfile) => void;
}) {
  const [text, setText] = useState(profile.guide ?? '');
  const [busy, setBusy] = useState<'build' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRebuild, setConfirmRebuild] = useState(false);

  useEffect(() => setText(profile.guide ?? ''), [profile.guide]);

  async function build(overwrite: boolean) {
    setBusy('build');
    setError(null);
    setNotice(null);
    try {
      const updated = await buildVoiceGuide(overwrite);
      onChanged(updated);
      setConfirmRebuild(false);
      setNotice('Your voice guide is ready. Read it and fix anything that is not you.');
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        setConfirmRebuild(true);
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not build your voice guide.');
      }
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy('save');
    setError(null);
    setNotice(null);
    try {
      onChanged(await saveVoiceGuide(text));
      setNotice('Saved. New drafts use your guide.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your voice guide.');
    } finally {
      setBusy(null);
    }
  }

  const changed = text !== (profile.guide ?? '');
  return (
    <div className="space-y-3">
      {profile.guide === null ? (
        <p className="text-xs text-neutral-600 dark:text-neutral-400">
          {profile.canBuildGuide
            ? 'Wisdum will read your answers and your writing, then write a short guide to how you write. Every draft uses it.'
            : 'Write at least 3 pieces, or add past posts, before Wisdum can build your guide.'}
        </p>
      ) : (
        <>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={Math.min(24, Math.max(8, text.split('\n').length + 1))}
            maxLength={MAX_GUIDE_LENGTH}
            spellCheck
            aria-label="Your voice guide"
            className="w-full rounded-xl border border-neutral-200/70 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2 font-mono text-xs leading-relaxed focus:outline-none focus:ring-1 focus:ring-amber-500"
          />
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            {text.length} of {MAX_GUIDE_LENGTH} characters.{' '}
            {profile.guideEditedByAuthor
              ? 'You edited this guide.'
              : 'Written by Wisdum from your writing.'}
          </p>
        </>
      )}

      {error !== null && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {notice !== null && (
        <p className="text-xs text-emerald-700 dark:text-emerald-400">{notice}</p>
      )}

      {confirmRebuild && (
        <div
          role="alertdialog"
          aria-label="Replace your edited guide?"
          className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <p>
            <strong>You edited your voice guide.</strong> Building it again replaces your changes.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void build(true)}
              className="rounded-full bg-neutral-900 px-3 py-1 font-semibold text-white disabled:opacity-40 dark:bg-neutral-100 dark:text-neutral-950 cursor-pointer"
            >
              Replace my guide
            </button>
            <button
              type="button"
              onClick={() => setConfirmRebuild(false)}
              className="rounded-full border border-amber-400 px-3 py-1 font-semibold cursor-pointer"
            >
              Keep my guide
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {profile.guide !== null && (
          <button
            type="button"
            disabled={busy !== null || !changed || text.trim().length === 0}
            onClick={() => void save()}
            className="rounded-full bg-neutral-900 dark:bg-neutral-100 px-4 py-1.5 text-xs font-semibold text-white dark:text-neutral-950 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            {busy === 'save' ? 'Saving…' : 'Save guide'}
          </button>
        )}
        <button
          type="button"
          disabled={busy !== null || !profile.canBuildGuide}
          onClick={() => void build(false)}
          className={`rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed ${
            profile.guide === null
              ? 'bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-950'
              : 'border border-neutral-200/70 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300'
          }`}
        >
          {busy === 'build'
            ? 'Reading your writing… this can take a minute'
            : profile.guide === null
              ? 'Build my voice guide'
              : 'Build it again from my writing'}
        </button>
      </div>
    </div>
  );
}
