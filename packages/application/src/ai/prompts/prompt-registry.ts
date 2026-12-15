import { DRAFT_PROMPT_DEFINITIONS } from '../../opportunity/prompts/draft-prompt.js';
import { SOURCE_REVIEW_DEFINITION } from '../../opportunity/services/draft-review.js';
import { SLOP_FIX_DEFINITION } from '../../opportunity/services/slop-fix.js';
import { REASONING_PROMPT_DEFINITIONS } from '../../reasoning/prompts/reasoning-prompts.js';
import { VOICE_GUIDE_DEFINITION } from '../../voice/prompts/voice-guide-prompt.js';
import type { PromptDefinition } from './prompt-definition.js';

/**
 * Every prompt an author may edit, in the order the settings page shows them (ADR 0025). Each
 * context owns its prompts' definitions; this list only gathers them.
 */
export const PROMPT_DEFINITIONS: readonly PromptDefinition[] = [
  ...REASONING_PROMPT_DEFINITIONS,
  ...DRAFT_PROMPT_DEFINITIONS,
  SOURCE_REVIEW_DEFINITION,
  SLOP_FIX_DEFINITION,
  VOICE_GUIDE_DEFINITION,
];
