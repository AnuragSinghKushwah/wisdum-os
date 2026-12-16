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

In [`packages/application/src/voice/`](../../packages/application/src/voice/). Every command is scoped to one author (`tenantId` and `userId`).

- **Onboarding content:** `VOICE_ONBOARDING` holds the questionnaire and the writing prompts as data, versioned by `ONBOARDING_VERSION`.
- **Answer and write:** `saveVoiceAnswersCommand` checks each answer against its question; `addVoiceSampleCommand` and `removeVoiceSampleCommand` manage samples. All text passes the secret guard first ([ADR 0026](../adr/0026-secret-guard-on-model-calls-and-content.md)).
- **Build the guide:** `buildVoiceGuideCommand` measures the samples in code (`measureVoice`: sentence length, questions, emojis, hashtags, em dashes, first person, how much Hindi and in which script), then makes one model call with the editable prompt `voice.build-guide`. It needs at least 3 samples, refuses the offline mock model, and will not replace a guide the author edited unless told to.
- **Edit the guide:** `saveVoiceGuideCommand`.
- **Use it in every draft:** `ProfileAuthorVoiceReader` implements the opportunity context's `AuthorVoiceReader` port. It returns the guide, up to 3 examples (same platform first, then spoken pieces, newest first, about 1,200 characters each), the "never use" and "never say" lists, and the author's habits for the slop check. A request with no author (agent tasks) uses the tenant's profile when there is exactly one.

## Specifications

None.

## API surface

| Method | Path | Behavior |
| --- | --- | --- |
| `GET` | `/v1/voice/onboarding` | The questions and writing prompts. |
| `GET` | `/v1/voice/profile` | The caller's profile, or `null`. |
| `PUT` | `/v1/voice/profile/answers` | Save answers. |
| `POST` | `/v1/voice/profile/samples` | Add a sample. |
| `DELETE` | `/v1/voice/profile/samples/:id` | Remove a sample. |
| `POST` | `/v1/voice/profile/guide/build` | Build the guide with the model. |
| `PUT` | `/v1/voice/profile/guide` | Save the author's guide. |

All need `voice:manage` and act on the signed-in author's own profile. Details: [docs/api/voice.md](../api/voice.md). Routes are in `apps/api/src/routes/voice-routes.ts`; the web app's onboarding is at `/onboarding/voice` and the guide is also editable under Settings → Voice.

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
