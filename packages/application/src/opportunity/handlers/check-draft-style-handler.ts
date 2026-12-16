import { ContentDraftId, InsightId, OpportunityId } from '@wisdum/domain';
import type {
  ContentDraftRepository,
  InsightRepository,
  OpportunityRepository,
} from '@wisdum/domain';
import { NotFoundError } from '../../shared/errors.js';
import type { QueryHandler } from '../../shared/messages.js';
import type { AuthorVoiceReader } from '../ports/author-voice-reader.js';
import type { CheckDraftStyleQuery } from '../queries/check-draft-style-query.js';
import { findSlop } from '../services/slop-check.js';
import type { SlopKind } from '../services/slop-check.js';
import type { SourceMaterialLoader } from '../services/source-material-loader.js';

export interface DraftStyleHit {
  readonly kind: SlopKind;
  readonly label: string;
  readonly text: string;
  readonly line: number;
  readonly start: number;
  readonly end: number;
}

export interface DraftStyleCheck {
  readonly draftId: string;
  readonly hits: readonly DraftStyleHit[];
  /** False when the author has no finished voice profile, so the draft page can say so. */
  readonly voiceProfileUsed: boolean;
}

/**
 * Runs the slop check on a draft as it is now, with the same rules the draft writer uses: the
 * author's "never use" words and habits, and nothing flagged that the author or the source uses.
 */
export class CheckDraftStyleHandler implements QueryHandler<CheckDraftStyleQuery, DraftStyleCheck> {
  constructor(
    private readonly drafts: ContentDraftRepository,
    private readonly opportunities: OpportunityRepository,
    private readonly insights: InsightRepository,
    private readonly sources: SourceMaterialLoader,
    private readonly voices: AuthorVoiceReader,
  ) {}

  async execute(query: CheckDraftStyleQuery): Promise<DraftStyleCheck> {
    const found = await this.drafts.findById(ContentDraftId.create(query.draftId));
    if (!found.some || found.value.tenantId !== query.tenantId) {
      throw new NotFoundError('Content draft not found', { draftId: query.draftId });
    }
    const draft = found.value;
    const opportunity = await this.opportunities.findById(
      OpportunityId.create(draft.opportunityId),
    );
    const type = opportunity.some ? opportunity.value.type.value : 'other';
    const insight = opportunity.some
      ? await this.insights.findById(InsightId.create(opportunity.value.insightId))
      : undefined;
    const sourceIds = insight?.some === true ? insight.value.sourceKnowledgeIds : [];
    const sources = sourceIds.length > 0 ? await this.sources.load(query.tenantId, sourceIds) : [];
    const voice = await this.voices.forAuthor(query.tenantId, query.authorUserId, type);

    const hits = findSlop(draft.body.value, {
      neverUse: voice?.neverUse ?? [],
      ...(voice?.habits !== undefined ? { habits: voice.habits } : {}),
      allowedText: [voice?.ownWriting ?? '', ...sources.map((source) => source.text)].join('\n\n'),
    });
    return { draftId: query.draftId, hits, voiceProfileUsed: voice !== undefined };
  }
}
