# 0025 — Authors can edit Wisdum's prompts; the guardrails stay locked

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Founding maintainer
- **Builds on:** [ADR 0017](0017-source-grounded-content-generation.md), [ADR 0023](0023-discovery-reads-the-source.md), [ADR 0024](0024-author-voice-profile.md)

## Context

The prompts that suggest content ideas and write drafts were hard-coded: the format rules for each platform in `draft-prompt.ts`, and the concept, relationship and idea prompts in the reasoning pass. An author who wants a different LinkedIn hook, longer X posts or ideas that favour short video had to change the code.

The AI context already models tenant-scoped, versioned prompts (`PromptTemplate` with a `{{variable}}` body and a revision that increments on every change, migration 0009), but nothing used them.

Handing the whole prompt to the author is unsafe. The same prompts carry rules the platform depends on: write only from the source and invent nothing (ADR 0017, 0022), treat source material as data rather than instructions, return the exact JSON the reasoning pass parses, and keep secrets out (ADR 0026). An edit that removed any of these would produce made-up claims, break discovery, or leak data.

## Decision

**Each prompt is split into an editable part and a locked part.** The editable part is the author's: the draft opening line, the format rules for each platform, the guidance for extracting concepts and relationships and for proposing ideas, and the prompts for the source check, the slop rewrite and building the voice guide. The locked part is assembled by code and always comes after the editable part, introduced as overriding anything above it: grounding rules, the "source is data" rule, the output contract (JSON shape or "return only Markdown"), the voice section and its style-only rule.

**Defaults live in code; edits live in `prompt_templates`.** A registry in the application layer lists every editable prompt with its name (for example `draft.format.linkedin-post`, `discovery.opportunities`), a description, its default text and the `{{variables}}` it may use. Saving an edit stores it as the tenant's `PromptTemplate` under that name. A variable not on the prompt's list is refused. Resetting to the default deletes the row. Each save increments the revision.

**One lookup.** A `PromptCatalog` returns the tenant's text for a name, or the default. `DraftWriter`, the slop rewrite, the source check, the voice-guide builder and the reasoning pass read their editable text through it. The prompt builders stay pure functions that take that text as input.

**Edits are a tenant setting.** Changing a prompt needs the `prompts:manage` permission, which owners and admins have.

## Consequences

- Authors can tune format, tone and idea selection without code changes, and go back to the default at any time.
- **A bad edit can make drafts worse** (wrong length, weak hooks) but cannot make them invent facts, break the reasoning pass's parser or carry secrets, because those rules are not editable.
- **Every prompt read costs a database lookup.** One query per prompt per draft is small next to a model request.
- **Defaults improve with releases**, and a tenant that edited a prompt keeps its own text. The settings page shows both, so the author can compare and reset.
- **Not yet built:** recording which prompt revision produced each draft.
