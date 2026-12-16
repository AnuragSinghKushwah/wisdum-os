# Opportunities & Publishing API Specification

Manages discovered knowledge opportunities, AI draft generation, and multi-channel publishing actions.

## 1. List Opportunities (`GET /v1/opportunities`)

Retrieves content creation opportunities identified during reasoning passes.

### Example Request
```bash
curl -X GET http://localhost:3000/v1/opportunities \
  -H "authorization: Bearer $WISDUM_TOKEN"
```

### Response Schema (`200 OK`)
```json
[
  {
    "id": "00000000-0000-4000-8000-000000000055",
    "title": "Designing Multi-Tenant Vector Architectures",
    "type": "architecture_document",
    "status": "proposed",
    "rationale": "High concept density around pgvector and multi-tenancy",
    "createdAt": "2026-07-27T12:00:00.000Z"
  }
]
```

---

## 2. Publish Content Draft (`POST /v1/opportunities/:id/publish`)

Publishes an opportunity draft to external platforms (Dev.to, Ghost, Substack, LinkedIn, Twitter, Website).

### Request Body
| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `targetPlatform` | `string` | **Yes** | Target platform (`devto`, `ghost`, `substack`, `linkedin`, `twitter`, `website`) |
| `title` | `string` | **Yes** | Article or post title |
| `content` | `string` | **Yes** | Markdown body content |

### Example Request
```bash
curl -X POST http://localhost:3000/v1/opportunities/00000000-0000-4000-8000-000000000055/publish \
  -H "authorization: Bearer $WISDUM_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "targetPlatform": "devto",
    "title": "Multi-Tenant Vector Search with Postgres",
    "content": "# Multi-Tenant Vector Search..."
  }'
```

### Response Schema (`200 OK`)
```json
{
  "publishedContentId": "00000000-0000-4000-8000-000000000099",
  "externalUrl": "https://dev.to/wisdum/multi-tenant-vector-search-1234"
}
```

---

## 3. Create Content From a Source (`POST /v1/knowledge/:id/generate`)

Turns one knowledge asset into a draft for each chosen platform, written from the asset's own text. Needs `knowledge:read`, `opportunity:write` and `draft:write`.

### Request Body
| Field | Type | Notes |
| --- | --- | --- |
| `platforms` | string[] | One to nine of `linkedin_post`, `x_thread`, `quora_answer`, `newsletter`, `blog_post`, `medium_article`, `youtube_script`, `short_video`, `podcast_outline`, or any other opportunity type. Duplicates are collapsed. |
| `instructions` | string (optional, up to 2,000 characters) | The angle, audience or emphasis, applied to every draft. |

### Example Request
```bash
curl -X POST http://localhost:3001/v1/knowledge/$KNOWLEDGE_ID/generate \
  -H "authorization: Bearer $WISDUM_TOKEN" \
  -H "content-type: application/json" \
  -d '{"platforms": ["linkedin_post", "newsletter"], "instructions": "aimed at engineering leads"}'
```

### Response Schema (`200 OK`)
Each platform succeeds or fails on its own. An opportunity whose draft failed stays `proposed` and can be retried with `POST /v1/opportunities/:id/draft`.
```json
{
  "results": [
    { "platform": "linkedin_post", "opportunityId": "…", "draftId": "…" },
    { "platform": "newsletter", "opportunityId": "…", "error": "model overloaded" }
  ],
  "sourceTruncated": false
}
```
`sourceTruncated` is `true` when the asset is longer than the source budget (60,000 characters by default; set `WISDUM_SOURCE_BUDGET_CHARS` to change it), so the drafts were written from its first part only.

### Errors
| Status | Code | When |
| --- | --- | --- |
| `400` | `validation_error` | Unknown platform, none chosen, more than six, or the asset has no text yet. |
| `404` | `not_found` | The asset does not exist in the caller's tenant. |
| `502` | `ai_provider_error` | Not returned here: a provider failure for one platform is reported in that platform's `error`. The single-draft endpoints (`POST /v1/opportunities/:id/draft`, `POST /v1/drafts/:id/regenerate`) return it. |
| `503` | `configuration_error` | No AI provider is configured. The action never writes from the offline mock model. |

---

## 3b. Write a Draft Again (`POST /v1/drafts/:id/regenerate`)

Writes an existing draft again from its source and **replaces its text**, keeping the same draft, title and opportunity. Needs `draft:write`. The text goes through the same steps as a new draft: the source is loaded, the model writes in the caller's voice (their voice profile, when it is ready; see the [Voice API](voice.md)), the draft is checked against the source (unless `WISDUM_DRAFT_REVIEW=false`), phrases that sound like AI are replaced (unless `WISDUM_SLOP_CHECK=false`), and an X thread is fitted to 280 characters per post. It can take a minute or two.

The author's previous text is not kept on the server. The draft page in the web app holds it until you leave the page, and offers "Restore previous text". The server does keep the model's own text of each draft (`generated_body`), which the author's edits never change, so a later version can learn from what the author changes.

### Request Body
| Field | Type | Notes |
| --- | --- | --- |
| `instructions` | string (optional, up to 2,000 characters) | The angle, audience or emphasis. Send `{}` for none. |

### Response Schema (`200 OK`)
```json
{ "draftId": "…" }
```

### Errors
| Status | Code | When |
| --- | --- | --- |
| `400` | `validation_error` | The draft is published (the published page would no longer match it), or `instructions` is too long. |
| `404` | `not_found` | The draft does not exist in the caller's tenant. |
| `502` | `ai_provider_error` | The provider failed the request (bad key, unreachable, retired model, out of quota). `error.message` says what to do, and the draft is unchanged. |
| `503` | `configuration_error` | No AI provider is configured. |

---

## 3c. Check a Draft's Style (`GET /v1/drafts/:id/style-check`)

Lists what still sounds like generic AI in the draft as it is saved now. Needs `draft:read`. It runs the same check the draft writer runs, in code, without calling a model:

- phrases from a fixed list ("delve", "game-changer", "in today's fast-paced world", …),
- the words the author said they never use (from their voice profile),
- patterns: "it's not just X, it's Y", too many em dashes, emoji bullets, hashtags the author does not use, and three or more questions in a row.

Front matter keys, code and links are skipped, and so is any phrase that the author's own writing or the draft's source also uses.

```json
{
  "draftId": "…",
  "hits": [
    { "kind": "phrase", "label": "game-changer", "text": "game-changer", "line": 7, "start": 312, "end": 324 }
  ],
  "voiceProfileUsed": true
}
```

`kind` is `phrase`, `author` (a word the author never uses) or `pattern`. `start` and `end` are character positions in the draft body. `voiceProfileUsed` is false when the caller has no finished voice profile; the draft page then says the draft was written without it.

| Status | Code | When |
| --- | --- | --- |
| `404` | `not_found` | The draft does not exist in the caller's tenant. |

---

## 4. System Capabilities (`GET /v1/system/capabilities`)

Reports whether a real model backs content generation. Needs `dashboard:read`. The web app uses it to show a "Demo mode" banner.

```json
{ "ai": { "mode": "live", "provider": "gemini", "check": { "status": "ok", "latencyMs": 812 } } }
```
`mode` is `mock` (with no `provider` or `check`) when no AI provider is configured.

`check` is the start-up check, which asks the provider one tiny question in the background:

| `status` | Meaning |
| --- | --- |
| `pending` | The check has not finished yet. |
| `ok` | The provider answered; `latencyMs` says how fast. |
| `slow` | No answer within 30 seconds. A wrong key or model is refused at once, so this usually means a busy provider: drafts still work, slowly. The API asks once more with five minutes to answer, and the status changes when it does. `message` says what happened. |
| `failed` | The key, the model or the account was refused, or the provider could not be reached. `message` says what to fix. `temporary` is `true` for a rate limit, a used-up quota or credit, an overloaded provider (`5xx`) or no connection: those clear without a change to the settings, so the API checks again by itself at `recheckAt` (an ISO time), after 1, 2, 5 and 10 minutes and then every 15 minutes, until the provider answers. A rejected key or a missing or retired model is `temporary: false`, has no `recheckAt`, and is not checked again until the API restarts. |
| `skipped` | `WISDUM_AI_CHECK=false`, or a test supplied the provider. |

The web app shows a red notice for `failed` (saying when the next check is, when there is a `recheckAt`), an amber one for `slow`, and asks again every 30 seconds while the status is `pending` or `slow`, or `failed` with a `recheckAt`.
