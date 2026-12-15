# Domain: Voice

> Implemented in [`packages/domain/src/voice/`](../../packages/domain/src/voice/), following the tactical patterns of [ADR 0007](../adr/0007-domain-driven-design.md). The decision is [ADR 0024](../adr/0024-author-voice-profile.md).

## Purpose

Holds how each author writes and speaks, so drafts sound like them and not like a generic model. The context keeps the author's answers to a style questionnaire, their writing samples, and a short **voice guide** built from both. Every draft prompt includes the guide.

It is its own boundary because a voice belongs to a person, not to a piece of content: one profile serves every draft, platform and agent task of that author.

## Entities

| Aggregate | Meaning | Key state |
| --- | --- | --- |
| **VoiceProfile** | One author's voice, in one tenant. | `tenantId`, `userId`, `status`, `onboardingVersion`, `answers`, `guide` (Markdown), `guideEditedByAuthor`, `guideBuiltAt`, and its samples. |

| Owned entity | Meaning | Key state |
| --- | --- | --- |
| **VoiceSample** | Something the author wrote or said. | `kind` (`onboarding_answer`, `past_post`, `edit_pair`), `platform` (a content format such as `linkedin_post`), `promptId` (the onboarding writing prompt it answers), `text`. Never edited: remove and add a new one instead. |

`answers` maps a question id to a text answer or a list of choices. The questions themselves are data in the application layer, versioned by `onboardingVersion`.

### Lifecycle

```
VoiceProfile:  onboarding ──▶ ready        (ready once a guide exists, built or written by the author)
```

### Behaviors

- `VoiceProfile.start(...)` opens a profile in `onboarding`.
- `saveAnswers(answers, onboardingVersion)` replaces the answers. Empty answers and repeated choices are dropped.
- `addSample(...)` adds a sample. A new answer to an onboarding prompt replaces the earlier answer to the same prompt.
- `removeSample(sampleId)`.
- `useBuiltGuide(guide, { overwrite })` takes a guide Wisdum built and marks the profile `ready`.
- `editGuide(guide)` saves the author's own version and marks it as edited by the author.

### Invariants

- One profile per author per tenant (enforced by the table's unique key).
- A sample is 40 to 6,000 characters. An onboarding answer must name its writing prompt.
- A profile holds at most 40 samples.
- The guide is 1 to 3,000 characters, because it goes into every draft prompt.
- Once the author edits the guide, a rebuilt guide replaces it only with `overwrite`; otherwise `InvariantViolationError`.
- At most 40 answers, each at most 500 characters or 30 choices.

## Events

### Published

| Event | Raised by |
| --- | --- |
| `voice.profile.created` | `VoiceProfile.start` |
| `voice.sample.added` | `addSample` |
| `voice.sample.removed` | `removeSample`, and `addSample` when it replaces an onboarding answer |
| `voice.guide.built` | `useBuiltGuide` |
| `voice.guide.edited` | `editGuide`, only when the text changes |

Payloads carry ids, kinds and lengths. They never carry the author's text.

### Consumed

None.

## Use cases

Built with the onboarding and voice guide work; see ADR 0024.

## Specifications

None.

## API surface

Built with the voice routes; see ADR 0024.

## Persistence

`VoiceProfileRepository`: `findById`, `findByAuthor(tenantId, userId)`, `findAll(tenantId)`, `save`, `delete`. A profile and its samples are saved together in one transaction.

| Table | Migration | Holds |
| --- | --- | --- |
| `voice_profiles` | `0028_create_voice_profiles` | One row per author per tenant; `answers` is `jsonb`. |
| `voice_samples` | `0028_create_voice_profiles` | The samples, deleted with their profile. |

Adapters: `PostgresVoiceProfileRepository` and `InMemoryVoiceProfileRepository` in `packages/infrastructure`.

## Dependencies

`@wisdum/types`, `@wisdum/errors`, and the shared DDD primitives. No other domain.

## Open questions

- `edit_pair` samples are allowed but nothing creates them yet. Learning from the author's edits is the next phase (ADR 0024).
- A user who leaves a tenant keeps their profile; nothing removes it yet.
