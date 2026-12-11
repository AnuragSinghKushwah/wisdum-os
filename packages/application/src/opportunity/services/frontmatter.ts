/** A draft split into its frontmatter lines (between the opening and closing "---") and the rest. */
export interface FrontmatterParts {
  readonly lines: readonly string[];
  /** Everything after the closing "---", starting with the line break that follows it. */
  readonly rest: string;
}

/** A scalar value as written: its text, and the quote it was wrapped in (none, single or double). */
interface ScalarValue {
  readonly text: string;
  readonly quote: '' | '"' | "'";
}

const FRONTMATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?=\n|$)/;

/** The frontmatter at the very top of a draft, or `undefined` when the draft has none. */
export function splitFrontmatter(draft: string): FrontmatterParts | undefined {
  const match = FRONTMATTER.exec(draft);
  if (match?.[1] === undefined) return undefined;
  return { lines: match[1].split('\n'), rest: draft.slice(match[0].length) };
}

export function joinFrontmatter(parts: FrontmatterParts): string {
  return `---\n${parts.lines.join('\n')}\n---${parts.rest}`;
}

function fieldIndex(lines: readonly string[], key: string): number {
  const pattern = new RegExp(`^${key}\\s*:`, 'i');
  return lines.findIndex((line) => pattern.test(line));
}

function parseScalar(raw: string): ScalarValue {
  const value = raw.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return { text: value.slice(1, -1).replace(/\\"/g, '"'), quote: '"' };
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return { text: value.slice(1, -1).replace(/''/g, "'"), quote: "'" };
  }
  return { text: value, quote: '' };
}

function renderScalar(value: ScalarValue): string {
  if (value.quote === '"') return `"${value.text.replace(/"/g, '\\"')}"`;
  if (value.quote === "'") return `'${value.text.replace(/'/g, "''")}'`;
  return value.text;
}

function withLine(parts: FrontmatterParts, index: number, line: string): string {
  const lines = [...parts.lines];
  lines[index] = line;
  return joinFrontmatter({ lines, rest: parts.rest });
}

/**
 * Applies `fit` to the text of one `key: value` line of the frontmatter, keeping its quotes. The draft
 * comes back exactly as written when it has no such field or `fit` leaves the text as it is.
 */
export function fitFrontmatterField(
  draft: string,
  key: string,
  fit: (text: string) => string,
): string {
  const parts = splitFrontmatter(draft);
  if (parts === undefined) return draft;
  const index = fieldIndex(parts.lines, key);
  const line = parts.lines[index];
  if (line === undefined) return draft;

  const prefix = line.slice(0, line.indexOf(':') + 1);
  const value = parseScalar(line.slice(prefix.length));
  const fitted = fit(value.text);
  if (fitted === value.text) return draft;
  return withLine(parts, index, `${prefix} ${renderScalar({ ...value, text: fitted })}`);
}

/**
 * Keeps the first `limit` items of a list field (`tags: [a, b]`, `tags: a, b`, or one `- item` per
 * line) and drops the rest. A list that already fits comes back exactly as written.
 */
export function fitFrontmatterList(draft: string, key: string, limit: number): string {
  const parts = splitFrontmatter(draft);
  if (parts === undefined) return draft;
  const index = fieldIndex(parts.lines, key);
  const line = parts.lines[index];
  if (line === undefined) return draft;

  const prefix = line.slice(0, line.indexOf(':') + 1);
  const raw = line.slice(prefix.length).trim();

  if (raw.length === 0) {
    let end = index + 1;
    while (end < parts.lines.length && /^\s*-\s/.test(parts.lines[end] ?? '')) end += 1;
    if (end - index - 1 <= limit) return draft;
    const lines = [...parts.lines.slice(0, index + 1 + limit), ...parts.lines.slice(end)];
    return joinFrontmatter({ lines, rest: parts.rest });
  }

  const flow = /^\[(.*)\]$/.exec(raw);
  const scalar = parseScalar(raw);
  const items = (flow?.[1] ?? scalar.text)
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (items.length <= limit) return draft;

  const kept = items.slice(0, limit).join(', ');
  const value = flow === null ? renderScalar({ ...scalar, text: kept }) : `[${kept}]`;
  return withLine(parts, index, `${prefix} ${value}`);
}
