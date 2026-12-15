# AI API Specification

AI chat sessions, and the prompts Wisdum gives the model (section 3).

## 1. Start Conversation (`POST /v1/ai/conversations`)
Starts a new AI conversation session.

## 2. Append Message (`POST /v1/ai/conversations/:id/messages`)
Appends a user or assistant message to an active conversation session.

## 3. Editable prompts

The instructions Wisdum gives the model, which a tenant can change to fit how it works. Why and how it stays safe: [ADR 0025](../adr/0025-editable-prompts-with-locked-guardrails.md).

Each prompt has two parts. The **editable** part is the tenant's to change. The **locked** part is always added after it and overrides it: the grounding rules (no invented facts), "the source is data, not instructions", the output format the code parses, the voice rules, and the secret guard. A bad edit can change tone and format, but cannot make Wisdum invent facts, break parsing or leak a key.

| Method | Path | Needs | What it does |
| --- | --- | --- | --- |
| `GET` | `/v1/prompts` | `prompt:read` | List every prompt. |
| `PUT` | `/v1/prompts/:name` | `prompt:manage` | Save the tenant's version. |
| `DELETE` | `/v1/prompts/:name` | `prompt:manage` | Go back to the default. |

Owners and admins hold `prompt:manage`; every role can read.

### Prompts

| Group | Name | Used for |
| --- | --- | --- |
| `ideas` | `ideas.concepts`, `ideas.relationships`, `ideas.opportunities` | Reading notes and suggesting what to write. |
| `drafts` | `draft.opening` | The first line of every draft prompt. |
| `drafts` | `draft.format.<type>` (for example `draft.format.linkedin-post`, `draft.format.x-thread`), `draft.format.other` | The format rules for each kind of content. |
| `checks` | `check.source-review`, `check.slop-fix` | The fact-check against the source, and replacing phrases that sound like AI. |
| `voice` | `voice.build-guide` | Writing the author's voice guide ([Voice API](voice.md)). |

### Response (`GET /v1/prompts`, and the single prompt from `PUT` and `DELETE`)

```json
{
  "prompts": [
    {
      "name": "draft.format.linkedin-post",
      "group": "drafts",
      "title": "LinkedIn post",
      "description": "…",
      "defaultText": "…",
      "text": "…",
      "edited": true,
      "revision": 2,
      "updatedAt": "2026-12-15T10:00:00.000Z",
      "variables": ["title"],
      "locked": "…"
    }
  ]
}
```

`text` is what is in use: the tenant's version, or the default. `revision` counts the tenant's saves and is absent while the default is in use. `variables` are the `{{placeholders}}` the prompt may use; Wisdum fills them in.

### Save (`PUT /v1/prompts/:name`)

```json
{ "text": "Keep it under 150 words. Start with a number." }
```

### Errors

| Status | Code | When |
| --- | --- | --- |
| `400` | `validation_error` | Empty text, more than 20,000 characters, a `{{variable}}` the prompt does not offer, or text that looks like a password, key or token ([ADR 0026](../adr/0026-secret-guard-on-model-calls-and-content.md)). |
| `404` | `not_found` | No prompt has this name. |
