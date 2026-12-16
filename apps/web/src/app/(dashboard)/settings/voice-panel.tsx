'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fetchVoiceProfile } from '../../../lib/voice';
import type { VoiceProfile } from '../../../lib/voice';
import { VoiceGuideEditor } from '../components/voice-guide-editor';
import { VoicePastPosts } from '../components/voice-past-posts';

/** Settings tab for the author's voice profile (ADR 0024): the guide, past posts, and onboarding. */
export function VoicePanel() {
  const [profile, setProfile] = useState<VoiceProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchVoiceProfile()
      .then(setProfile)
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : 'Could not load your voice profile.'),
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-xs text-neutral-500">Loading your voice profile…</p>;
  if (error !== null) {
    return (
      <p role="alert" className="text-xs text-red-600 dark:text-red-400">
        {error}
      </p>
    );
  }

  const written = (profile?.samples ?? []).filter((sample) => sample.kind === 'onboarding_answer');
  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h2 className="text-base font-bold text-neutral-950 dark:text-white">Your voice</h2>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Every draft is written with your voice guide and a few of your own posts as examples. The
          examples set the style only: facts still come from your notes.
        </p>
        <p className="text-xs text-neutral-600 dark:text-neutral-300">
          {profile?.ready === true
            ? `Ready. Learned from ${profile.samples.length} pieces of your writing.`
            : 'Not set up yet, so drafts are written without your voice.'}{' '}
          <Link href="/onboarding/voice" className="font-semibold underline underline-offset-2">
            {profile === null ? 'Start onboarding' : 'Edit your answers and writing'}
          </Link>
          {profile !== null && ` (${written.length} pieces written)`}
        </p>
      </div>

      {profile !== null && (
        <section className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Voice guide
          </h3>
          <VoiceGuideEditor profile={profile} onChanged={setProfile} />
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
          Past posts
        </h3>
        <VoicePastPosts profile={profile} onChanged={setProfile} />
      </section>
    </div>
  );
}
