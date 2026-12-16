-- The text as the model last wrote it (ADR 0024). The author's edits change `body` only, so the
-- pair can later teach the voice profile what the author changes. Older drafts keep NULL.
ALTER TABLE content_drafts ADD COLUMN generated_body text;
