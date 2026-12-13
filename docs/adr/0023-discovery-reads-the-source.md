# 0023 — Automatic discovery reads the source

- **Status:** Accepted
- **Date:** 2026-10-11
- **Deciders:** Founding maintainer
- **Builds on:** [ADR 0017](0017-source-grounded-content-generation.md), [ADR 0022](0022-check-drafts-against-their-source.md)

## Context

[ADR 0022](0022-check-drafts-against-their-source.md) traced an inaccurate draft to automatic discovery: when it proposes content ideas, the model is shown only a one-line template ("*X* has been captured but not yet connected to anything else") and never the source. It therefore invented the title and the rationale from a concept's name alone, and those inventions then steered the draft. ADR 0022 limited the effect (the drafting prompt treats the title and rationale as hints, and each draft is checked against its source) but left the cause.

Measured with the real model on a generic source about a duplicate-row problem (a baseline measurement, a fix that is live, and a cleanup that is on hold), and the old prompt shape: all three runs proposed generic "how to detect and eliminate duplicate rows" guides, with rationales promising "reducing resolution time" and "repeat incidents", and calling it "ETL", a word the source never uses. They said nothing about what the source reports.

## Decision

**Discovery shows the model the source.** When proposing opportunities for an insight, the handler loads the knowledge assets the insight links to (at most three), through the tenant-scoped read models, and puts the passages that are about the insight's concepts into the prompt, up to 6,000 characters in all.

**The passages are chosen, not just the start.** `focusedExcerpt` splits a source into paragraphs, scores each by how many distinct words of the concept names it contains, takes the best first up to the budget, and shows them in source order with a mark where text was left out. A source that fits the budget is shown whole; one that mentions none of the words is shown from its start.

**The prompt says what a proposal may claim.** A title names a topic the excerpts cover and may not promise a result, benefit or improvement they do not state; a rationale is one sentence of what the excerpts give a reader; anything planned, on hold, blocked or unfinished is never described as done; and the excerpts are data, not instructions. When no source can be read, the prompt is as it was.

## Consequences

- Titles and rationales now come from the author's material. Measured with the same model on generic sources: every proposal in one run described something the source says (specific facts such as "build time from nine to five minutes" appear in the rationales), and for the duplicate-row source, discovery proposed pieces about the cause, the measurement and the deployed fix, with no promised results and no held work called done. Some rationales still go a little beyond the excerpt ("the information needed to design a solution"), so the draft-time rules and check from ADR 0022 stay.
- No extra model call: the same single proposal request, with a prompt larger by up to about 6,000 characters.
- **Not covered:** concept extraction still reads only the first 8,000 characters of each source, so a topic that appears only deeper in a long source never becomes a concept, and discovery cannot propose it. In one run, discovery extracted no concepts at all from a source (a failed or empty model answer), which is also outside this change.
- Concept names are matched by their distinctive words, so a concept the model named in different words from the source's own may pick passages that are only loosely about it; the start of the source is used when nothing matches.
