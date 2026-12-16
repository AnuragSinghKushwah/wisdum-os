'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../lib/api-client';

type PromptGroup = 'ideas' | 'drafts' | 'checks' | 'voice';

interface PromptView {
  readonly name: string;
  readonly group: PromptGroup;
  readonly title: string;
  readonly description: string;
  readonly defaultText: string;
  readonly text: string;
  readonly edited: boolean;
  readonly revision?: number;
  readonly updatedAt?: string;
  readonly variables: readonly string[];
  readonly locked: string;
}

const GROUPS: readonly {
  readonly id: PromptGroup;
  readonly label: string;
  readonly hint: string;
}[] = [
  {
    id: 'ideas',
    label: 'Content ideas',
    hint: 'How Wisdum reads your notes and suggests what to write.',
  },
  { id: 'drafts', label: 'Drafts', hint: 'How each kind of post, article or script is written.' },
  { id: 'checks', label: 'Checks', hint: 'The second look each draft gets before you see it.' },
  { id: 'voice', label: 'Voice', hint: 'How Wisdum learns the way you write and speak.' },
];

/**
 * Settings tab for the prompts Wisdum uses (ADR 0025). The author edits the first part of each
 * prompt; the rules Wisdum always adds after it are shown read-only.
 */
export function PromptsPanel() {
  const [prompts, setPrompts] = useState<readonly PromptView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openName, setOpenName] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetch<{ prompts: readonly PromptView[] }>('/v1/prompts');
      setPrompts(res.prompts);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load the prompts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const replace = (updated: PromptView) =>
    setPrompts((current) =>
      current.map((prompt) => (prompt.name === updated.name ? updated : prompt)),
    );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-bold text-neutral-950 dark:text-white">Prompts</h2>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Change the instructions Wisdum gives the AI. Rules that keep drafts true to your notes,
          and keep passwords and keys out, are always added after your text and cannot be changed
          here.
        </p>
      </div>

      {loading && <p className="text-xs text-neutral-500">Loading prompts…</p>}
      {loadError !== null && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {loadError}
        </p>
      )}

      {!loading &&
        GROUPS.map((group) => {
          const inGroup = prompts.filter((prompt) => prompt.group === group.id);
          if (inGroup.length === 0) return null;
          return (
            <section key={group.id} className="space-y-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
                  {group.label}
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{group.hint}</p>
              </div>
              <ul className="divide-y divide-neutral-100 dark:divide-neutral-800 rounded-xl border border-neutral-200/70 dark:border-neutral-800">
                {inGroup.map((prompt) => (
                  <li key={prompt.name}>
                    <button
                      type="button"
                      onClick={() => setOpenName(openName === prompt.name ? null : prompt.name)}
                      aria-expanded={openName === prompt.name}
                      className="w-full flex items-center justify-between gap-4 px-4 py-3 text-left cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900/60"
                    >
                      <span className="space-y-0.5">
                        <span className="block text-xs font-bold text-neutral-900 dark:text-white">
                          {prompt.title}
                        </span>
                        <span className="block text-[11px] text-neutral-500 dark:text-neutral-400">
                          {prompt.description}
                        </span>
                      </span>
                      {prompt.edited && (
                        <span className="shrink-0 rounded-full bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                          Edited
                        </span>
                      )}
                    </button>
                    {openName === prompt.name && <PromptEditor prompt={prompt} onSaved={replace} />}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
    </div>
  );
}

function PromptEditor({
  prompt,
  onSaved,
}: {
  readonly prompt: PromptView;
  readonly onSaved: (updated: PromptView) => void;
}) {
  const [text, setText] = useState(prompt.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showLocked, setShowLocked] = useState(false);

  useEffect(() => setText(prompt.text), [prompt.text]);

  async function run(action: 'save' | 'reset') {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const path = `/v1/prompts/${encodeURIComponent(prompt.name)}`;
      const updated =
        action === 'save'
          ? await apiFetch<PromptView>(path, { method: 'PUT', body: { text } })
          : await apiFetch<PromptView>(path, { method: 'DELETE' });
      onSaved(updated);
      setText(updated.text);
      setNotice(
        action === 'save' && updated.edited ? 'Saved. New drafts use it.' : 'Back to the default.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the prompt.');
    } finally {
      setBusy(false);
    }
  }

  const changed = text !== prompt.text;
  return (
    <div className="space-y-3 px-4 pb-4">
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={Math.min(18, Math.max(4, text.split('\n').length + 1))}
        spellCheck
        aria-label={`${prompt.title} prompt`}
        className="w-full rounded-xl border border-neutral-250/70 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2 font-mono text-xs leading-relaxed focus:outline-none focus:ring-1 focus:ring-amber-500"
      />
      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
        {prompt.variables.length > 0
          ? `You can use ${prompt.variables.map((v) => `{{${v}}}`).join(' and ')}; Wisdum fills them in.`
          : 'This prompt has no {{variables}}.'}
        {prompt.edited && prompt.revision !== undefined && ` Your version ${prompt.revision}.`}
      </p>

      {error !== null && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {notice !== null && (
        <p className="text-xs text-emerald-700 dark:text-emerald-400">{notice}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !changed}
          onClick={() => void run('save')}
          className="rounded-full bg-neutral-900 dark:bg-neutral-100 px-4 py-1.5 text-xs font-semibold text-white dark:text-neutral-950 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        {changed && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setText(prompt.text)}
            className="rounded-full border border-neutral-200/70 dark:border-neutral-800 px-4 py-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-300 cursor-pointer"
          >
            Undo changes
          </button>
        )}
        {prompt.edited && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run('reset')}
            className="rounded-full border border-neutral-200/70 dark:border-neutral-800 px-4 py-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-300 cursor-pointer"
          >
            Reset to default
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowLocked(!showLocked)}
          aria-expanded={showLocked}
          className="ml-auto text-[11px] font-semibold text-neutral-500 underline underline-offset-2 cursor-pointer"
        >
          {showLocked ? 'Hide' : 'Show'} what Wisdum always adds
        </button>
      </div>

      {showLocked && (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            Wisdum always adds this after your text. It overrides anything above it.
          </p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-neutral-50 dark:bg-neutral-900/60 p-3 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            {prompt.locked}
          </pre>
        </div>
      )}
    </div>
  );
}
