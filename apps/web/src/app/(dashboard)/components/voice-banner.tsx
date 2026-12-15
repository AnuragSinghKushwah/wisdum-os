'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fetchVoiceProfile } from '../../../lib/voice';

/** Asks the author to set up their voice until they have a voice guide (ADR 0024). */
export function VoiceBanner() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    fetchVoiceProfile()
      .then((profile) => setShow(profile === null || !profile.ready))
      .catch(() => setShow(false));
  }, []);

  if (!show) return null;
  return (
    <div
      role="status"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <span>
        <strong>Drafts do not sound like you yet.</strong> Teach Wisdum your voice: a few questions
        and a little writing, about ten minutes.
      </span>
      <Link
        href="/onboarding/voice"
        className="shrink-0 rounded-full bg-neutral-900 px-4 py-1.5 text-xs font-semibold text-white dark:bg-neutral-100 dark:text-neutral-950"
      >
        Teach Wisdum my voice
      </Link>
    </div>
  );
}
