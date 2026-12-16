import type { PromptDefinition } from '../../ai/prompts/prompt-definition.js';

/**
 * The prompts a draft is written with (ADR 0025): the opening line and the format rules for each
 * content type are the author's to edit; the rules after them stay locked in `draft-prompt.ts`.
 */

/** The opening line of every draft prompt. */
export const DRAFT_OPENING_PROMPT = 'draft.opening';

export const DEFAULT_DRAFT_OPENING =
  'Write a first draft, in Markdown, in the author\'s own voice, for a "{{type}}" titled "{{title}}".';

/** Format rules for each content type: the default text of `draft.format.<type>`. */
export const DRAFT_FORMAT_DEFAULTS: Readonly<Record<string, string>> = {
  youtube_script: `This is a TELEPROMPTER VIDEO SCRIPT for YouTube. Structure it with:
1. **YAML Frontmatter**: title (100 characters or fewer), video_duration ("10-12 mins"), target_audience, keywords, thumbnail_idea.
2. **Video Intro & Hook (00:00 - 01:30)**: Attention-grabbing opening statement, problem overview, and subscribe callout.
3. **Scene Breakdown & Visual Cues**: For each section, use:
   - \`[Timestamp: 00:00]\`
   - \`[Visual Cue: B-roll showing X / Screen Recording of Y / Motion Graphic Z]\`
   - \`[Host Dialogue]: Spoken transcript lines for the presenter.\`
4. **Key Takeaways & Summary (08:00 - 10:00)**: Final recap.
5. **Call to Action (CTA)**: Specific subscribe, comment, and link click prompt.
6. **YouTube Video Description & Tags**: Copy-pasteable YouTube description box text and comma-separated tags.`,
  podcast_outline: `This is a PODCAST SHOW OUTLINE & SCRIPT. Structure it with:
1. **YAML Frontmatter**: show_name, episode_title, duration, target_listeners.
2. **Episode Intro & Hook**: Cold open audio clip, show intro, topic announcement.
3. **Segment Timestamps**:
   - \`[00:00 - Segment 1: Context & Problem Setup]\`
   - \`[05:00 - Segment 2: Deep Dive & Discussion Prompts]\`
   - \`[15:00 - Segment 3: Practical Takeaways & Q&A]\`
4. **Host Talking Points & Guest Discussion Prompts**: Bulleted prompts and quotes.
5. **Outro & Sponsor Reads**: Mid-roll/outro message and social handles.`,
  linkedin_post: `This is a LINKEDIN POST, written to be pasted into LinkedIn exactly as it is. Write only the post:
1. A hook in the first two lines (they show before "see more"): a specific claim or question, not a greeting.
2. Short paragraphs of one to three sentences, with a blank line between them.
3. One concrete detail or example taken from the source material.
4. A closing line that invites a reply.
5. Three to five relevant hashtags on the last line.
Keep it under 1,300 characters. Plain text only: LinkedIn does not render Markdown, so no headings, no bold, no frontmatter.`,
  newsletter: `This is an EMAIL NEWSLETTER EDITION. Structure it with:
1. **Frontmatter**: subject_line_options (three distinct subject lines) and preheader_text.
2. **Opening**: a short editorial intro drawn from the source material.
3. **Core insight**: the main lesson, with actionable tips from the source material.
4. **Key takeaways**: three to five, from the source material. Link only to sources the material itself names.
5. **Closing**: one line inviting a reply or a forward. Do not mention polls, surveys, forms or links that the source material does not contain.`,
  blog_post: `This is a BLOG POST for the author's readers. Structure it with:
1. **Frontmatter**: title (a real headline), description (one sentence) and tags (three to five keywords), all written from the post itself.
2. An opening that puts the problem or claim the reader cares about in its first two sentences.
3. Sections under "##" headings, each making one point with a concrete detail from the source material.
4. A conclusion that restates the source's own takeaway. Add advice for the reader only where the source gives it.
Write directly to the reader. Do not describe the source document itself ("this post summarizes…"), and do not add a table of contents or a references section the source does not call for.`,
  x_thread: `This is an X (TWITTER) THREAD, written to be pasted post by post. Write only the thread:
1. A hook post that stands on its own and earns the click.
2. Numbered posts ("2/", "3/", ...), one idea each, one post per paragraph. Aim for six to ten posts in all: choose the ideas that matter most rather than covering everything.
3. A closing post with the takeaway.
Every post must be 280 characters or fewer. Plain text only: no Markdown, no frontmatter, and at most one hashtag in the whole thread.`,
  quora_answer: `This is a QUORA ANSWER, written to be pasted into Quora as it is. Write only the answer:
1. The first line is the question it answers, starting "Question:". Make it a general question a stranger would type into Quora about the subject, in their words ("Is it worth…?", "How does…?", "Why does…?"), and never a question about the author, their notes or their project. Pick one the source material answers.
2. A first paragraph that answers the question directly, in two or three sentences.
3. The reasoning or the steps behind the answer, with one concrete example from the source material, told as what the author did and saw.
4. A closing line with the takeaway.
Keep it between 150 and 600 words. Write it as one person explaining to another: plain paragraphs, no bold labels, and no number given twice. Write as the person who did the work, in first person where the source does, not as a marketer. No headings, no frontmatter, no hashtags and no links. A short numbered list is fine only for real steps.`,
  medium_article: `This is a MEDIUM ARTICLE. Structure it with:
1. **Frontmatter**: title (a real headline), subtitle (one sentence that adds to the title rather than repeating it) and tags (up to five topic words: Medium accepts no more than five).
2. An opening that starts from a specific moment, problem or result in the source material, not from a definition.
3. Sections under "##" headings, each making one point with a concrete detail from the source material.
4. A closing section with the source's own takeaway.
Write to the reader in a personal voice, in first person where the source does. Do not describe the source document itself, and do not add a table of contents or a references section the source does not call for.`,
  short_video: `This is a SHORT VERTICAL VIDEO of 20 to 45 seconds, posted to both YouTube Shorts and Instagram Reels. It makes ONE point from the source material. Structure it with:
1. **Frontmatter**: youtube_title only: the Shorts title, 100 characters or fewer, starting with the words people would search for.
2. **## Script**: the spoken lines, one beat per line, each with its rough timing. People speak about 2.5 words a second, so each beat has a word limit and the whole script is 75 words or fewer:
   - [0-2s] The hook: the result, the question or the common belief, in one breath (6 words or fewer).
   - [2-6s] One line of context (10 words or fewer).
   - [6-16s] The point, in the words a viewer hears (25 words or fewer). The chart or number to show goes in the on-screen text, not in the spoken line.
   - [16-24s] The catch: the limit, risk or exception the source gives (20 words or fewer). Leave this beat out if the source gives none.
   - [24-30s] The payoff: the one thing to remember (15 words or fewer).
   A spoken line holds only the words said aloud: after its timing, no labels such as "On screen:" and no directions. Count the words of each beat against its limit before writing the next one; a hook longer than 6 words loses the viewer before it lands. Cut detail rather than squeeze it in: a number that does not fit the spoken line goes on screen instead.
3. **## On-screen text**: the words on screen at second 0 (eight words or fewer: count them), then one short line per beat.
4. **## Instagram caption**: a first line that works as a hook on its own, because Instagram shows only that line before "more"; then one to three short lines that add to the video rather than repeat it; then three to five hashtags on the last line. Plain text, no Markdown.`,
  architecture_document: `This is an ENGINEERING ARCHITECTURE SPECIFICATION (ADR / RFC). Structure it with:
1. **YAML Frontmatter**: status ("Proposed / Accepted"), authors, date, domain.
2. **Executive Summary & Context**: Background and technical problem description.
3. **System Architecture Diagram (Mermaid)**: Valid \`\`\`mermaid sequenceDiagram or flowchart TD\`\`\` block.
4. **Component Responsibilities & Data Boundaries**: Data models, tables, and API endpoints.
5. **Trade-offs & Alternatives Considered**: Pros vs cons analysis.
6. **Security & Performance Considerations**: Latency, auth, scaling metrics.`,
  trading_report: `This is a TRADING & MARKET ANALYSIS REPORT. Structure it with:
1. **YAML Frontmatter**: asset_pair, market_bias ("Bullish/Bearish/Neutral"), timeframe, risk_level.
2. **Executive Summary**: Core market thesis and price action setup.
3. **Technical Pattern & Key Levels**: Resistance, support, liquidity pools, moving averages.
4. **Trade Execution Parameters**:
   - Entry Range
   - Stop Loss Level
   - Take Profit Targets (TP1, TP2, TP3)
   - Risk-to-Reward Ratio (RRR)
5. **Macro & Fundamental Drivers**: Underlying catalysts.
6. **Risk Management Warning**: Mandatory risk disclaimer.`,
  course_module: `This is an EDUCATIONAL COURSE MODULE. Structure it with:
1. **YAML Frontmatter**: module_title, difficulty_level, estimated_time, prerequisites.
2. **Learning Objectives**: 3-5 clear "After this module, you will be able to..." outcomes.
3. **Core Lesson Text**: In-depth concepts with code or visual examples.
4. **Hands-On Lab / Practical Exercise**: Step-by-step student exercise.
5. **Knowledge Check Quiz**: 3 multiple-choice questions with answer explanations.`,
  product_specification: `This is a PRODUCT REQUIREMENTS DOCUMENT (PRD). Structure it with:
1. **YAML Frontmatter**: prd_title, owner, status, target_release.
2. **Problem Statement & User Needs**: Why build this feature.
3. **User Stories & Acceptance Criteria**: Given/When/Then scenarios.
4. **Functional & Non-Functional Requirements**: Detailed specs.
5. **Edge Cases & Out of Scope**: Boundaries and potential error states.`,
};

/** Format rules for any type without its own. */
export const DEFAULT_DRAFT_FORMAT = `This is a structured Markdown document. Structure it with:
1. **YAML Frontmatter**: title, seo_description, seo_keywords, target_audience.
2. **Table of Contents / Outline**: Bulleted section overview.
3. **Detailed Body Sections**: Comprehensive analysis and evidence.
4. **Code Snippets or Diagrams**: If applicable, provide concrete examples.
5. **Conclusion & References**: Summary and source citations.`;

const FORMAT_TITLES: Readonly<Record<string, string>> = {
  youtube_script: 'YouTube script',
  podcast_outline: 'Podcast outline',
  linkedin_post: 'LinkedIn post',
  newsletter: 'Newsletter',
  blog_post: 'Blog post',
  x_thread: 'X thread',
  quora_answer: 'Quora answer',
  medium_article: 'Medium article',
  short_video: 'Short video (Shorts and Reels)',
  architecture_document: 'Architecture document',
  trading_report: 'Trading report',
  course_module: 'Course module',
  product_specification: 'Product specification',
};

/** The prompt name holding the format rules for a content type. */
export function draftFormatPromptName(type: string): string {
  const normalized = type.toLowerCase();
  return DRAFT_FORMAT_DEFAULTS[normalized] !== undefined
    ? `draft.format.${normalized.replace(/_/g, '-')}`
    : 'draft.format.other';
}

/** The default format rules for a content type. */
export function defaultDraftFormat(type: string): string {
  return DRAFT_FORMAT_DEFAULTS[type.toLowerCase()] ?? DEFAULT_DRAFT_FORMAT;
}

/**
 * Builds the definitions with the locked text the draft prompt adds after them, passed in by
 * `draft-prompt.ts` so the settings page shows exactly what is sent.
 */
export function draftPromptDefinitions(locked: string): readonly PromptDefinition[] {
  return [
    {
      name: DRAFT_OPENING_PROMPT,
      group: 'drafts',
      title: 'Opening line',
      description:
        'The first instruction of every draft. {{type}} is the format, {{title}} the working title.',
      defaultText: DEFAULT_DRAFT_OPENING,
      variables: ['type', 'title'],
      locked,
    },
    ...Object.keys(DRAFT_FORMAT_DEFAULTS).map((type): PromptDefinition => ({
      name: draftFormatPromptName(type),
      group: 'drafts',
      title: `${FORMAT_TITLES[type] ?? type} format`,
      description: `How a ${(FORMAT_TITLES[type] ?? type).toLowerCase()} is shaped: structure, length, hooks and hashtags.`,
      defaultText: defaultDraftFormat(type),
      variables: [],
      locked,
    })),
    {
      name: 'draft.format.other',
      group: 'drafts',
      title: 'Other formats',
      description: 'How any other kind of document is shaped.',
      defaultText: DEFAULT_DRAFT_FORMAT,
      variables: [],
      locked,
    },
  ];
}
