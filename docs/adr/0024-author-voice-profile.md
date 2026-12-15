# 0024 — Drafts are written in the author's voice

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Founding maintainer
- **Builds on:** [ADR 0017](0017-source-grounded-content-generation.md), [ADR 0022](0022-check-drafts-against-their-source.md)

## Context

Drafts were faithful to the source but did not sound like the author. Wisdum knew nothing about how its author writes or speaks. The only style rule in the draft prompt was "use first person where the source does", and the prompt opened by asking for "a comprehensive, professional first draft", which pulls a model toward the generic register readers recognise as machine-written ("delve", "game-changer", "in today's fast-paced world", em dashes everywhere).

The author writes for several platforms. On some of them they mix Hindi and English, sometimes in Devanagari but mostly in Latin letters. A useful voice model has to keep that mix where the author uses it, not translate it away.

Fine-tuning a model on the author's writing was ruled out: it ties the platform to one vendor, costs money per tenant, needs far more text than one person has, and is not available on the free tiers the platform runs on.

## Decision

**Each author has a voice profile.** A new bounded context, `voice`, owns one `VoiceProfile` per author per tenant: their answers to a style questionnaire, writing samples, and a voice guide. The guide is a short Markdown text under fixed headings (language mix, sentences and rhythm, words I use, words I never use, how I open, how I close, never say, platform notes).

**The profile is learned from onboarding.** The author answers about a dozen questions (audience, formality, humour, emojis, hashtags, how they open a post, Hindi-English mix per platform, words they use and words they never use, things never to say in their name) and writes three to five short pieces on prompts Wisdum sets, one of them "as you would say it on camera". They may add past posts. Simple measures are computed in code (sentence length, question and exclamation rate, emoji rate, first-person rate, Hindi-English share), then one model request writes the guide from the answers, samples and measures. The offline demo model is refused, as it is for content generation (ADR 0018).

**The author can read and correct the guide.** Once they edit it, a rebuild needs explicit consent, so their corrections are not silently overwritten.

**Every draft is written with it.** `DraftWriter` is the only place that writes content (new drafts, regenerated drafts and agent tasks all go through it). It loads the author's profile and adds an "author's voice" section to the prompt: the guide, up to three of the author's own samples as style examples (same platform first), and their "never use" words. A rule states that the examples show style only and every fact must still come from the source material, so ADR 0017 holds. An agent task has no signed-in author; it uses the tenant's profile when the tenant has exactly one.

**A slop check runs in code.** After a draft is written, a list of phrases and patterns typical of machine-written text, plus the author's own "never use" words, is matched against it (front matter, links and code are skipped). If anything is found, the model is asked once to replace only those phrases. The result is used only if it kept the front matter and most of the draft. What remains is shown on the draft page. `WISDUM_SLOP_CHECK=false` turns the rewrite off.

**The first draft is kept.** A draft now remembers the text the model wrote (`generated_body`), which the author's edits never overwrite, so a later version can learn from what the author changed before publishing.

## Consequences

- Drafts carry the author's voice without vendor lock-in or training cost. Any provider that follows instructions can use the profile.
- **Prompts get longer.** The guide and examples add up to about 6,000 characters per draft.
- **The slop rewrite costs one extra request**, only when the check finds something.
- **Examples can pull facts into a draft.** The style-only rule and the existing source check (ADR 0022) are the defence; the source check never sees the examples, so they cannot count as sources.
- **A profile is only as good as its samples.** With three short pieces it captures tone and habits, not range. Past posts, and later the author's edits, improve it.
- **Not yet built:** learning from the author's edits (the data is now kept), and speech-to-text, so spoken samples are typed or pasted transcripts for now.
