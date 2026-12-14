/**
 * Reads the front matter a draft may start with (the lines between two `---`), so the draft page can
 * show it as labelled fields instead of raw text. Each format uses its own fields: a blog post has a
 * title, description and tags, a Medium article a title, subtitle and tags, a short video a
 * `youtube_title`. Only simple `key: value` lines and lists are read, which is all drafts use.
 */

export interface DraftFrontmatter {
  /** Each field in the order written: a list for `tags:` followed by `- item` lines or `[a, b]`. */
  readonly fields: readonly DraftField[];
  /** The draft without its front matter. */
  readonly body: string;
}

export interface DraftField {
  readonly key: string;
  readonly value: string | readonly string[];
}

/** How the preview names a field; any other field is shown under its own key. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  title: 'Title',
  youtube_title: 'YouTube title',
  subtitle: 'Subtitle',
  description: 'Description',
  seo_description: 'Description',
  seo_keywords: 'Keywords',
  tags: 'Tags',
  target_audience: 'Audience',
};

function unquote(value: string): string {
  return value.trim().replace(/^(["'])(.*)\1$/, '$2');
}

/** Splits a draft into its front matter fields and its body. A draft without front matter has no fields. */
export function readDraftFrontmatter(draft: string): DraftFrontmatter {
  const lines = draft.split('\n');
  if (lines[0]?.trim() !== '---') return { fields: [], body: draft };
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  if (end === -1) return { fields: [], body: draft };

  const fields: { key: string; value: string | string[] }[] = [];
  for (const line of lines.slice(1, end)) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    const last = fields.at(-1);
    if (item !== null) {
      if (last !== undefined && Array.isArray(last.value)) last.value.push(unquote(item[1] ?? ''));
      continue;
    }
    const pair = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (pair === null) continue;
    const key = pair[1] ?? '';
    const raw = (pair[2] ?? '').trim();
    if (raw.length === 0) {
      fields.push({ key, value: [] });
    } else if (raw.startsWith('[') && raw.endsWith(']')) {
      const items = raw.slice(1, -1).split(',').map(unquote).filter(Boolean);
      fields.push({ key, value: items });
    } else {
      fields.push({ key, value: unquote(raw) });
    }
  }

  return {
    fields: fields.filter((field) => field.value.length > 0),
    body: lines
      .slice(end + 1)
      .join('\n')
      .trim(),
  };
}

/** The label the preview shows for a field. */
export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key.replace(/_/g, ' ');
}

/** A field's value as one line of text: list items are joined with commas. */
export function fieldText(value: string | readonly string[]): string {
  return typeof value === 'string' ? value : value.join(', ');
}
