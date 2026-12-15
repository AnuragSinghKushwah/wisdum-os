import type { TenantId } from '@wisdum/types';
import type { LlmCompletionPort } from '../../shared/ports.js';
import { PromptCatalog } from '../../ai/services/prompt-catalog.js';
import { buildDraftPrompt } from '../prompts/draft-prompt.js';
import {
  DRAFT_OPENING_PROMPT,
  draftFormatPromptName,
} from '../prompts/draft-prompt-definitions.js';
import { cleanModelOutput } from './clean-model-output.js';
import { SOURCE_REVIEW_PROMPT, buildDraftReviewPrompt, judgeReview } from './draft-review.js';
import { fitToPlatform } from './platform-fit.js';
import { findSlop } from './slop-check.js';
import type { SlopCheckOptions } from './slop-check.js';
import { SLOP_FIX_PROMPT, buildSlopFixPrompt, judgeSlopFix } from './slop-fix.js';
import type { AuthorVoiceReader } from '../ports/author-voice-reader.js';
import type { SourceExcerpt, SourceMaterialLoader } from './source-material-loader.js';

/**
 * Room for a full first draft plus any thinking the model does first: some models spend part of
 * this budget thinking (Claude counts thinking tokens toward the limit), and a long blog post or
 * script runs to a few thousand words. Only tokens actually produced are billed.
 */
const DRAFT_MAX_OUTPUT_TOKENS = 16_000;

export interface DraftWriterOptions {
  /**
   * Have the model check each draft against its source and take out what the source does not
   * support. One more request per draft. Off unless enabled.
   */
  readonly reviewDrafts?: boolean;
  /** Told why a draft was saved unreviewed (the review failed, or its result was not usable). */
  readonly onReviewSkipped?: (reason: string) => void;
  /**
   * Look for AI-sounding phrases and the author's "never use" words, and when there are any, have
   * the model replace just those (ADR 0024). One more request, only for drafts that need it.
   */
  readonly slopCheck?: boolean;
  /** Told why a draft kept its AI-sounding phrases (the fix failed, or its result was not usable). */
  readonly onSlopFixSkipped?: (reason: string) => void;
}

/** What a draft is written from. */
export interface DraftWriteRequest {
  readonly tenantId: TenantId;
  readonly title: string;
  readonly rationale: string;
  readonly type: string;
  readonly insightSummary: string | undefined;
  /** The knowledge assets whose text the draft is written from; may be empty. */
  readonly sourceKnowledgeIds: readonly string[];
  /** Free-text steer from the author, e.g. the angle or audience. */
  readonly instructions: string | undefined;
  /** The author the draft is written for, so it is written in their voice (ADR 0024). */
  readonly authorUserId?: string;
}

/** For callers that have no voice profiles to read: drafts are written without a voice. */
const NO_AUTHOR_VOICE: AuthorVoiceReader = {
  forAuthor: () => Promise.resolve(undefined),
};

/**
 * Writes the text of a draft: loads the author's source, asks the model, has it checked against the
 * source, and fits the result to the platform. Shared by creating a draft and regenerating one, so
 * both behave the same.
 */
export class DraftWriter {
  constructor(
    private readonly llm: LlmCompletionPort,
    private readonly sources: SourceMaterialLoader,
    private readonly options: DraftWriterOptions = {},
    private readonly prompts: PromptCatalog = new PromptCatalog(),
    private readonly voices: AuthorVoiceReader = NO_AUTHOR_VOICE,
  ) {}

  /** True when the model is the offline demo one, which only returns canned sample text. */
  get usesMockModel(): boolean {
    return this.llm.isMock === true;
  }

  async write(request: DraftWriteRequest): Promise<string> {
    const sources = await this.sources.load(request.tenantId, request.sourceKnowledgeIds);
    // The opening line and the format rules are the author's to edit (ADR 0025).
    const opening = await this.prompts.text(request.tenantId, DRAFT_OPENING_PROMPT, {
      type: request.type.replace(/_/g, ' '),
      title: request.title,
    });
    const format = await this.prompts.text(request.tenantId, draftFormatPromptName(request.type));
    // Every draft is written in the author's voice when they have one (ADR 0024).
    const voice = await this.voices.forAuthor(request.tenantId, request.authorUserId, request.type);

    const rawBody = await this.llm.complete(
      buildDraftPrompt({
        title: request.title,
        rationale: request.rationale,
        type: request.type,
        insightSummary: request.insightSummary,
        sources,
        instructions: request.instructions,
        opening,
        format,
        voice,
      }),
      { maxOutputTokens: DRAFT_MAX_OUTPUT_TOKENS, markTruncation: true },
    );
    let bodyText = cleanModelOutput(rawBody);
    if (bodyText.length === 0) {
      throw new Error('The model returned an empty draft. Try again.');
    }
    if (this.options.reviewDrafts === true && sources.length > 0 && !this.usesMockModel) {
      bodyText = await this.reviewAgainstSources(request.tenantId, sources, bodyText);
    }
    if (this.options.slopCheck === true && !this.usesMockModel) {
      bodyText = await this.removeSlop(request.tenantId, bodyText, {
        neverUse: voice?.neverUse ?? [],
        ...(voice?.habits !== undefined ? { habits: voice.habits } : {}),
        allowedText: [voice?.ownWriting ?? '', ...sources.map((source) => source.text)].join(
          '\n\n',
        ),
      });
    }
    // Platforms reject text past their hard limits (an X post over 280 characters, a YouTube title
    // over 100, more than five Medium tags) and models write it anyway, so drafts are fitted in
    // code. The offline demo model's canned sample text is left as it is.
    if (!this.usesMockModel) {
      bodyText = fitToPlatform(request.type, bodyText);
    }
    return bodyText;
  }

  /**
   * Has the model take out what the source does not support. A review that fails, or that comes back
   * unusable, leaves the draft as first written and says why; it never fails the draft.
   */
  private async reviewAgainstSources(
    tenantId: TenantId,
    sources: readonly SourceExcerpt[],
    draft: string,
  ): Promise<string> {
    try {
      const instructions = await this.prompts.text(tenantId, SOURCE_REVIEW_PROMPT);
      const reviewed = cleanModelOutput(
        await this.llm.complete(buildDraftReviewPrompt(sources, draft, instructions), {
          maxOutputTokens: DRAFT_MAX_OUTPUT_TOKENS,
          markTruncation: true,
        }),
      );
      const verdict = judgeReview(draft, reviewed);
      if (verdict.accepted) return verdict.text;
      this.options.onReviewSkipped?.(verdict.reason);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.options.onReviewSkipped?.(`the review failed: ${reason}`);
    }
    return draft;
  }

  /**
   * Has the model replace the AI-sounding phrases found in code. A fix that fails, or that changes
   * more than it should, leaves the draft as it was and says why; it never fails the draft.
   */
  private async removeSlop(
    tenantId: TenantId,
    draft: string,
    options: SlopCheckOptions,
  ): Promise<string> {
    const hits = findSlop(draft, options);
    if (hits.length === 0) return draft;
    try {
      const instructions = await this.prompts.text(tenantId, SLOP_FIX_PROMPT);
      const fixed = cleanModelOutput(
        await this.llm.complete(buildSlopFixPrompt(draft, hits, instructions), {
          maxOutputTokens: DRAFT_MAX_OUTPUT_TOKENS,
          markTruncation: true,
        }),
      );
      const verdict = judgeSlopFix(draft, fixed, hits.length, findSlop(fixed, options).length);
      if (verdict.accepted) return verdict.text;
      this.options.onSlopFixSkipped?.(verdict.reason);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.options.onSlopFixSkipped?.(`the fix failed: ${reason}`);
    }
    return draft;
  }
}
