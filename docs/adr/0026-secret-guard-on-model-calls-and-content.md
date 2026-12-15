# 0026 — No secret reaches an AI provider or a piece of content

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Founding maintainer
- **Builds on:** [ADR 0014](0014-ai-provider-abstraction.md), [ADR 0017](0017-source-grounded-content-generation.md)

## Context

Authors capture working notes: chat exports, Obsidian vaults, engineering logs, trading journals. These often contain credentials, such as an API key pasted into a note, a database URL with its password, or a broker access token. Wisdum sends that text to a hosted model to discover ideas and write drafts, so until now any credential in a note left the server, and a model could copy it into a draft that then got published.

ADR 0017 requires stored knowledge to be kept exactly as given, so removing secrets at capture is not an option.

## Decision

**A secret detector lives in the domain's shared kernel** (`packages/domain/src/shared/secrets/`), so the application layer and the AI runtime use the same rules. It is pure code. It reports each finding as a kind and a line number, never the value. It detects:

- **Known key formats:** OpenAI and Anthropic (`sk-`), Google (`AIza`), GitHub (`ghp_`, `gho_`, `github_pat_` and similar), Slack (`xox?-`), AWS access key ids (`AKIA`, `ASIA`), NVIDIA (`nvapi-`), Stripe live keys, and Wisdum's own API keys (`w_sk_`).
- **Private key blocks** (`-----BEGIN … PRIVATE KEY-----`).
- **JSON Web Tokens**, which is what many broker and session tokens are.
- **URLs and connection strings with a password** (`postgres://user:pass@host`).
- **`password`, `secret`, `token`, `api_key` and similar names assigned a long, random-looking value.**
- **The exact keys the server itself is configured with** (its AI provider keys), whatever their format.

Placeholders such as `sk-xxxx`, `YOUR_API_KEY` or `<token>`, and short or low-randomness values, are not secrets. So a post *about* API keys still works.

**It is enforced at four gates:**

1. **Every request to a hosted model is redacted.** The AI provider the API registers is wrapped in `SecretGuardLlmProvider`, which replaces each finding with `[secret removed]` in every message before it leaves the server. The remote embedding provider is wrapped the same way. The count of removals is logged, never the values.
2. **Every model reply is redacted** by the same wrapper, so nothing key-shaped is stored in a draft.
3. **Saves are refused.** Saving a draft edit, a voice sample or an edited prompt with a secret in it fails with a message naming the kind and line ("This looks like a GitHub token on line 12. Remove it and save again.").
4. **Publishing is refused.** Publishing checks the title and body one last time. This is the final gate before content goes public.

Stored knowledge is not changed.

## Consequences

- A credential in a note no longer reaches an AI vendor, and cannot reach published content through Wisdum.
- **Detection is by pattern, so it is not perfect.** A secret in an unknown format with no telling name around it can pass. A random string next to the word "token" can be refused, and the author then rewords it. The rules are tested against real formats and against docs-style examples, which must pass.
- **The model sees `[secret removed]`** where the secret was. Drafts about configuration may read slightly oddly; that is the intended trade.
- **Local providers are guarded too.** The wrapper sits on whichever provider is configured, including Ollama. That costs a little time for no exposure, and keeps one rule.
