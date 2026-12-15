'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../../../lib/api-client';

interface StyleHit {
  readonly kind: 'phrase' | 'author' | 'pattern';
  readonly label: string;
  readonly text: string;
  readonly line: number;
  readonly start: number;
  readonly end: number;
}

interface StyleCheck {
  readonly hits: readonly StyleHit[];
  readonly voiceProfileUsed: boolean;
}

const KIND_LABELS: Readonly<Record<StyleHit['kind'], string>> = {
  phrase: 'Sounds like AI',
  author: 'You never use this',
  pattern: 'AI habit',
};

/**
 * Shows what still sounds like generic AI in the saved draft (the slop check), and says so when
 * the draft was written without the author's voice profile. Clicking a hit selects it in the
 * editor, when the editor holds the saved text.
 */
export function DraftStyleCheck({
  draftId,
  savedAt,
  canSelect,
}: {
  readonly draftId: string;
  /** Changes whenever the saved draft changes, so the check runs again. */
  readonly savedAt: string;
  /** False while the editor has unsaved changes: the hit positions are for the saved text. */
  readonly canSelect: boolean;
}) {
  const [check, setCheck] = useState<StyleCheck | null>(null);

  useEffect(() => {
    let current = true;
    apiFetch<StyleCheck>(`/v1/drafts/${draftId}/style-check`)
      .then((result) => {
        if (current) setCheck(result);
      })
      .catch(() => {
        if (current) setCheck(null);
      });
    return () => {
      current = false;
    };
  }, [draftId, savedAt]);

  if (check === null) return null;

  function select(hit: StyleHit) {
    const editor = document.getElementById('markdown-editor');
    if (!(editor instanceof HTMLTextAreaElement)) return;
    editor.focus();
    editor.setSelectionRange(hit.start, hit.end);
  }

  return (
    <div className="space-y-2">
      {!check.voiceProfileUsed && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          Written without your voice profile, so it may not sound like you.{' '}
          <Link href="/onboarding/voice" className="font-semibold underline underline-offset-2">
            Teach Wisdum your voice
          </Link>{' '}
          and then write this draft again.
        </p>
      )}
      {check.hits.length === 0 ? (
        <p className="text-xs text-emerald-700 dark:text-emerald-400">
          No common AI phrases found in the saved draft.
        </p>
      ) : (
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3">
          <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            {check.hits.length === 1
              ? '1 thing still sounds like AI.'
              : `${check.hits.length} things still sound like AI.`}{' '}
            {canSelect ? 'Click one to find it in the editor.' : 'Save to see where they are now.'}
          </p>
          <ul className="mt-2 space-y-1">
            {check.hits.map((hit) => (
              <li key={`${hit.kind}-${hit.start}-${hit.end}`}>
                <button
                  type="button"
                  disabled={!canSelect}
                  onClick={() => select(hit)}
                  className="w-full text-left text-xs text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white disabled:cursor-default cursor-pointer"
                >
                  <span className="font-semibold">Line {hit.line}</span> ·{' '}
                  <mark className="rounded bg-amber-100 px-1 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
                    {hit.text.length > 60 ? `${hit.text.slice(0, 60)}…` : hit.text}
                  </mark>{' '}
                  <span className="text-neutral-400">
                    {KIND_LABELS[hit.kind]}: {hit.label}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
