# Voice API Specification

The signed-in author's voice profile: what Wisdum knows about how they write and speak, so drafts sound like them. Why it works this way is in [ADR 0024](../adr/0024-author-voice-profile.md); the model is in [docs/domains/voice.md](../domains/voice.md).

Every route acts on the **caller's own** profile. The user comes from the credential, never from the request, so one author cannot read or change another's profile; an API key acts for the user who owns it. Every route needs `voice:manage`, which members, admins and owners hold (an API key needs it in its scopes). A request with no credential gets `401`.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/v1/voice/onboarding` | The questions and writing prompts. |
| `GET` | `/v1/voice/profile` | The caller's profile, or `null`. |
| `PUT` | `/v1/voice/profile/answers` | Save questionnaire answers. |
| `POST` | `/v1/voice/profile/samples` | Add a piece of the author's writing. |
| `DELETE` | `/v1/voice/profile/samples/:id` | Remove one. |
| `POST` | `/v1/voice/profile/guide/build` | Write the voice guide with the model. |
| `PUT` | `/v1/voice/profile/guide` | Save the author's own version of the guide. |

The routes that change the profile create it on first use and return the whole profile (below).

---

## 1. Onboarding (`GET /v1/voice/onboarding`)

```json
{
  "version": 1,
  "guidance": "Write the way you would say it…",
  "minimumSamples": 3,
  "writingPrompts": [
    { "id": "own-mistake", "title": "A mistake that taught you something", "instruction": "…", "platform": "linkedin_post", "spoken": false }
  ],
  "questions": [
    { "id": "language-spoken", "text": "…", "kind": "single", "options": ["…"], "help": "…" }
  ]
}
```

`kind` is `single` (one option), `multi` (several options), `text` (free text) or `list` (a list of words or phrases). `spoken: true` asks the author to write it as they would say it on camera. `version` changes when the questions change.

## 2. Profile (`GET /v1/voice/profile`)

```json
{
  "profile": {
    "id": "…",
    "status": "ready",
    "ready": true,
    "onboardingVersion": 1,
    "answers": { "emojis": "Never", "never-use": ["delve", "game-changer"] },
    "guide": "## Language mix\n- …",
    "guideEditedByAuthor": false,
    "guideBuiltAt": "2026-12-15T10:00:00.000Z",
    "samples": [
      { "id": "…", "kind": "onboarding_answer", "platform": "linkedin_post", "promptId": "own-mistake", "text": "…", "createdAt": "…" }
    ],
    "canBuildGuide": true,
    "createdAt": "…",
    "updatedAt": "…"
  }
}
```

`profile` is `null` until the author saves something. `ready` is true once there is a guide; only then do drafts use the profile. `canBuildGuide` is true once there are at least `minimumSamples` samples.

## 3. Save answers (`PUT /v1/voice/profile/answers`)

```json
{ "answers": { "formality": "Casual, like talking to a friend", "never-use": ["delve"] } }
```

Replaces all answers. A value is a string or a list of strings. Ids must be question ids, and `single` and `multi` answers must be one of the question's options. At most 40 answers, 500 characters each.

## 4. Add a sample (`POST /v1/voice/profile/samples`) → `201`

| Field | Type | Notes |
| --- | --- | --- |
| `kind` | `onboarding_answer` or `past_post` | |
| `text` | string, 40 to 6,000 characters | |
| `promptId` | string | Required for `onboarding_answer`: the writing prompt it answers. A new answer to the same prompt replaces the old one. |
| `platform` | opportunity type or `null` | For `past_post`, where it was posted (`linkedin_post`, `youtube_script`, …). An onboarding answer takes its prompt's platform. |

A profile holds at most 40 samples.

## 5. Remove a sample (`DELETE /v1/voice/profile/samples/:id`)

Returns the profile. `404` when the sample is not in the caller's profile.

## 6. Build the guide (`POST /v1/voice/profile/guide/build`)

```json
{ "overwrite": false }
```

One model call reads the answers, the samples and style measures worked out in code (sentence length, emoji and hashtag use, how much Hindi), and writes a short guide under fixed headings. It can take a minute. The instructions it follows are the editable prompt `voice.build-guide` (see [Editable prompts](ai.md#3-editable-prompts)).

## 7. Save the author's guide (`PUT /v1/voice/profile/guide`)

```json
{ "guide": "## Language mix\n- Hinglish on YouTube, English on LinkedIn." }
```

Up to 3,000 characters. Marks the guide as edited by the author, so building again needs `overwrite: true`.

## Errors

| Status | Code | When |
| --- | --- | --- |
| `400` | `validation_error` | A field is missing or too long, an answer is not one of the options, an unknown question or writing prompt, fewer than `minimumSamples` samples when building the guide, or the text holds something that looks like a password, key or token. The message names the kind and line, never the value ([ADR 0026](../adr/0026-secret-guard-on-model-calls-and-content.md)). |
| `401` | `authentication_error` | No credential. |
| `404` | `not_found` | The sample does not exist, or the author has no profile yet (building or saving a guide, removing a sample). |
| `409` | `conflict` | Building again would replace a guide the author edited, and `overwrite` is not `true`. |
| `422` | `invariant_violation` | The profile already has 40 samples. |
| `502` | `ai_provider_error` | The model failed, or returned an empty guide, while building it. |
| `503` | `configuration_error` | No AI provider is configured. The guide is never written by the offline mock model. |
