/** Where a prompt shows on the settings page. */
export type PromptGroup = 'ideas' | 'drafts' | 'checks' | 'voice';

/**
 * One prompt the author may edit (ADR 0025). The default text ships in code; an author's edit is
 * stored as a `PromptTemplate` under the same name. The locked part is added by code after the
 * editable part, so an edit can change tone and format but never the grounding rules, the output
 * contract or the secret guard.
 */
export interface PromptDefinition {
  /** Dot-namespaced kebab-case, the `PromptTemplate` name: `draft.format.linkedin-post`. */
  readonly name: string;
  readonly group: PromptGroup;
  /** Short label for the settings page. */
  readonly title: string;
  /** What the prompt does, in a sentence. */
  readonly description: string;
  readonly defaultText: string;
  /** The `{{variables}}` the text may use; any other is refused on save. */
  readonly variables: readonly string[];
  /** What Wisdum always adds after this text, shown read-only. */
  readonly locked: string;
}
