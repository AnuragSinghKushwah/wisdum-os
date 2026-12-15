'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  MAX_SAMPLE_LENGTH,
  MIN_SAMPLE_LENGTH,
  addVoiceSample,
  countWords,
  fetchVoiceOnboarding,
  fetchVoiceProfile,
  saveVoiceAnswers,
} from '../../../../lib/voice';
import type {
  VoiceAnswers,
  VoiceOnboarding,
  VoiceProfile,
  VoiceQuestion,
  VoiceWritingPrompt,
} from '../../../../lib/voice';
import { VoiceGuideEditor } from '../../components/voice-guide-editor';
import { VoicePastPosts } from '../../components/voice-past-posts';

type Step = 'questions' | 'writing' | 'posts' | 'guide';

const STEPS: readonly { readonly id: Step; readonly label: string }[] = [
  { id: 'questions', label: '1. About your style' },
  { id: 'writing', label: '2. Write a little' },
  { id: 'posts', label: '3. Past posts' },
  { id: 'guide', label: '4. Your voice guide' },
];

/** Where to pick up: the first step the author has not finished. */
function firstOpenStep(profile: VoiceProfile | null, minimumSamples: number): Step {
  if (profile === null || Object.keys(profile.answers).length === 0) return 'questions';
  if (profile.samples.length < minimumSamples) return 'writing';
  return 'guide';
}

/**
 * Teaches Wisdum how the author writes and speaks (ADR 0024): a short questionnaire, a few pieces
 * written on set topics, past posts, and then the voice guide every draft uses.
 */
export function VoiceOnboardingClient() {
  const [onboarding, setOnboarding] = useState<VoiceOnboarding | null>(null);
  const [profile, setProfile] = useState<VoiceProfile | null>(null);
  const [step, setStep] = useState<Step>('questions');
  const [loadError, setLoadError] = useState<string | null>(null);

  // Each step starts at the top of the page, not where the last one was scrolled to.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);

  useEffect(() => {
    void (async () => {
      try {
        const [questions, current] = await Promise.all([
          fetchVoiceOnboarding(),
          fetchVoiceProfile(),
        ]);
        setOnboarding(questions);
        setProfile(current);
        setStep(firstOpenStep(current, questions.minimumSamples));
      } catch (cause) {
        setLoadError(cause instanceof Error ? cause.message : 'Could not load your voice profile.');
      }
    })();
  }, []);

  if (loadError !== null) {
    return (
      <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        {loadError}
      </p>
    );
  }
  if (onboarding === null) return <p className="text-sm text-neutral-500">Loading…</p>;

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div className="space-y-2 border-b border-neutral-200/60 dark:border-neutral-800/60 pb-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-neutral-900 dark:text-white">
          Teach Wisdum your voice
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
          So drafts sound like you, not like a generic AI. Answer a few questions, write a little,
          and Wisdum writes a short guide to how you write. You can edit it any time.
        </p>
      </div>

      <nav aria-label="Onboarding steps" className="flex flex-wrap gap-2">
        {STEPS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setStep(item.id)}
            aria-current={step === item.id ? 'step' : undefined}
            className={`py-1.5 px-4 text-xs font-semibold rounded-full border transition-all cursor-pointer ${
              step === item.id
                ? 'bg-neutral-900 border-neutral-900 text-white dark:bg-neutral-100 dark:border-neutral-100 dark:text-neutral-950'
                : 'border-neutral-200/70 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {step === 'questions' && (
        <QuestionsStep
          questions={onboarding.questions}
          answers={profile?.answers ?? {}}
          onSaved={(updated) => {
            setProfile(updated);
            setStep('writing');
          }}
        />
      )}

      {step === 'writing' && (
        <WritingStep
          onboarding={onboarding}
          profile={profile}
          onChanged={setProfile}
          onNext={() => setStep('posts')}
        />
      )}

      {step === 'posts' && (
        <section className="space-y-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Optional, but it helps a lot. Paste posts, articles or video transcripts you wrote or
            said yourself. Wisdum shows a few of them to the AI as examples of your style.
          </p>
          <VoicePastPosts profile={profile} onChanged={setProfile} />
          <button
            type="button"
            onClick={() => setStep('guide')}
            className="rounded-full bg-neutral-900 dark:bg-neutral-100 px-4 py-1.5 text-xs font-semibold text-white dark:text-neutral-950 cursor-pointer"
          >
            Next
          </button>
        </section>
      )}

      {step === 'guide' && (
        <section className="space-y-4">
          {profile === null ? (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Start with the questions and a few pieces of writing first.
            </p>
          ) : (
            <VoiceGuideEditor profile={profile} onChanged={setProfile} />
          )}
          {profile?.ready === true && (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Done. Every new draft is now written in your voice.{' '}
              <Link href="/dashboard" className="font-semibold underline underline-offset-2">
                Go to your dashboard
              </Link>
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function initialText(answers: VoiceAnswers, question: VoiceQuestion): string {
  const value = answers[question.id];
  if (value === undefined) return '';
  return typeof value === 'string' ? value : value.join('\n');
}

function QuestionsStep({
  questions,
  answers,
  onSaved,
}: {
  readonly questions: readonly VoiceQuestion[];
  readonly answers: VoiceAnswers;
  readonly onSaved: (profile: VoiceProfile) => void;
}) {
  const [values, setValues] = useState<Record<string, string | readonly string[]>>(() =>
    Object.fromEntries(
      questions.map((question) => [
        question.id,
        question.kind === 'multi'
          ? ((answers[question.id] as readonly string[] | undefined) ?? [])
          : initialText(answers, question),
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (id: string, value: string | readonly string[]) =>
    setValues((current) => ({ ...current, [id]: value }));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, string | readonly string[]> = {};
      for (const question of questions) {
        const value = values[question.id] ?? '';
        payload[question.id] =
          question.kind === 'list' && typeof value === 'string'
            ? value
                .split('\n')
                .map((line) => line.trim())
                .filter((line) => line.length > 0)
            : value;
      }
      onSaved(await saveVoiceAnswers(payload));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your answers.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-6">
      {questions.map((question) => (
        <fieldset key={question.id} className="space-y-2">
          <legend className="text-sm font-bold text-neutral-900 dark:text-white">
            {question.text}
          </legend>
          {question.help !== undefined && (
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{question.help}</p>
          )}
          <QuestionInput
            question={question}
            value={values[question.id] ?? ''}
            onChange={(v) => set(question.id, v)}
          />
        </fieldset>
      ))}
      {error !== null && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void save()}
        className="rounded-full bg-neutral-900 dark:bg-neutral-100 px-4 py-1.5 text-xs font-semibold text-white dark:text-neutral-950 disabled:opacity-40 cursor-pointer"
      >
        {busy ? 'Saving…' : 'Save and continue'}
      </button>
    </section>
  );
}

function QuestionInput({
  question,
  value,
  onChange,
}: {
  readonly question: VoiceQuestion;
  readonly value: string | readonly string[];
  readonly onChange: (value: string | readonly string[]) => void;
}) {
  const pill = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer transition-all ${
      active
        ? 'bg-amber-100 border-amber-400 text-amber-900 dark:bg-amber-900/40 dark:border-amber-600 dark:text-amber-200'
        : 'border-neutral-200/70 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300'
    }`;

  if (question.kind === 'single') {
    return (
      <div role="radiogroup" aria-label={question.text} className="flex flex-wrap gap-2">
        {(question.options ?? []).map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={value === option}
            onClick={() => onChange(value === option ? '' : option)}
            className={pill(value === option)}
          >
            {option}
          </button>
        ))}
      </div>
    );
  }
  if (question.kind === 'multi') {
    const chosen = Array.isArray(value) ? (value as readonly string[]) : [];
    return (
      <div className="flex flex-wrap gap-2">
        {(question.options ?? []).map((option) => {
          const active = chosen.includes(option);
          return (
            <button
              key={option}
              type="button"
              role="checkbox"
              aria-checked={active}
              onClick={() =>
                onChange(active ? chosen.filter((item) => item !== option) : [...chosen, option])
              }
              className={pill(active)}
            >
              {option}
            </button>
          );
        })}
      </div>
    );
  }
  const text = typeof value === 'string' ? value : value.join('\n');
  return question.kind === 'list' ? (
    <textarea
      value={text}
      onChange={(event) => onChange(event.target.value)}
      rows={3}
      aria-label={question.text}
      className="w-full rounded-xl border border-neutral-200/70 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
    />
  ) : (
    <input
      value={text}
      onChange={(event) => onChange(event.target.value)}
      maxLength={500}
      aria-label={question.text}
      className="w-full rounded-xl border border-neutral-200/70 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
    />
  );
}

function WritingStep({
  onboarding,
  profile,
  onChanged,
  onNext,
}: {
  readonly onboarding: VoiceOnboarding;
  readonly profile: VoiceProfile | null;
  readonly onChanged: (profile: VoiceProfile) => void;
  readonly onNext: () => void;
}) {
  const written = (profile?.samples ?? []).filter((sample) => sample.kind === 'onboarding_answer');
  return (
    <section className="space-y-6">
      <p className="text-sm text-neutral-600 dark:text-neutral-400">{onboarding.guidance}</p>
      <p className="text-xs font-semibold text-neutral-500">
        {written.length} of {onboarding.writingPrompts.length} written. Write at least{' '}
        {onboarding.minimumSamples}, or write fewer and add past posts in the next step.
      </p>
      {onboarding.writingPrompts.map((prompt) => (
        <WritingPromptCard
          key={prompt.id}
          prompt={prompt}
          savedText={written.find((sample) => sample.promptId === prompt.id)?.text ?? ''}
          onChanged={onChanged}
        />
      ))}
      <button
        type="button"
        onClick={onNext}
        className="rounded-full bg-neutral-900 dark:bg-neutral-100 px-4 py-1.5 text-xs font-semibold text-white dark:text-neutral-950 cursor-pointer"
      >
        Next
      </button>
    </section>
  );
}

function WritingPromptCard({
  prompt,
  savedText,
  onChanged,
}: {
  readonly prompt: VoiceWritingPrompt;
  readonly savedText: string;
  readonly onChanged: (profile: VoiceProfile) => void;
}) {
  const [text, setText] = useState(savedText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setText(savedText), [savedText]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onChanged(await addVoiceSample({ kind: 'onboarding_answer', promptId: prompt.id, text }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this piece.');
    } finally {
      setBusy(false);
    }
  }

  const words = countWords(text);
  const saved = savedText.length > 0 && text === savedText;
  return (
    <div className="space-y-2 rounded-xl border border-neutral-200/70 dark:border-neutral-800 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-neutral-900 dark:text-white">{prompt.title}</h3>
        {prompt.spoken && (
          <span className="rounded-full bg-sky-100 dark:bg-sky-900/40 px-2 py-0.5 text-[10px] font-bold text-sky-800 dark:text-sky-300">
            Say it out loud, type it as spoken
          </span>
        )}
      </div>
      <p className="text-xs text-neutral-600 dark:text-neutral-400">{prompt.instruction}</p>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={6}
        maxLength={MAX_SAMPLE_LENGTH}
        aria-label={prompt.title}
        className="w-full rounded-xl border border-neutral-200/70 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-amber-500"
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={busy || saved || text.trim().length < MIN_SAMPLE_LENGTH}
          onClick={() => void save()}
          className="rounded-full bg-neutral-900 dark:bg-neutral-100 px-4 py-1.5 text-xs font-semibold text-white dark:text-neutral-950 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          {busy ? 'Saving…' : saved ? 'Saved' : 'Save'}
        </button>
        <span className="text-[11px] text-neutral-500">{words} words</span>
      </div>
      {error !== null && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
