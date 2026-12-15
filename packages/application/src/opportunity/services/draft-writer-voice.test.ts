import { describe, expect, it } from 'vitest';
import { PromptBody, PromptTemplate, PromptTemplateId } from '@wisdum/domain';
import type { PromptTemplateRepository } from '@wisdum/domain';
import type { IsoTimestamp, Option, TenantId } from '@wisdum/types';
import { PromptCatalog } from '../../ai/services/prompt-catalog.js';
import type { LlmCompletionPort } from '../../shared/ports.js';
import type { AuthorVoice, AuthorVoiceReader } from '../ports/author-voice-reader.js';
import { buildDraftPrompt } from '../prompts/draft-prompt.js';
import { DraftWriter } from './draft-writer.js';
import type { SourceMaterialLoader } from './source-material-loader.js';

const TENANT = '00000000-0000-4000-8000-000000000001' as TenantId;
const AUTHOR = '00000000-0000-4000-8000-0000000000aa';
const clock = { now: () => '2026-12-15T00:00:00.000Z' as IsoTimestamp };

const VOICE: AuthorVoice = {
  guide: '## Language mix\n- I mix Hindi words into English sentences, in English letters.',
  examples: [
    { platform: 'linkedin_post', text: 'Dekho, 90% traders plan ke bina trade karte hain.' },
  ],
  neverUse: ['delve', 'game-changer'],
  neverSay: ['guaranteed returns'],
};

class RecordingLlm implements LlmCompletionPort {
  readonly prompts: string[] = [];
  complete(prompt: string): Promise<string> {
    this.prompts.push(prompt);
    return Promise.resolve('A short draft.');
  }
}

class RecordingVoices implements AuthorVoiceReader {
  readonly calls: { authorUserId: string | undefined; platform: string }[] = [];
  constructor(private readonly voice: AuthorVoice | undefined) {}
  forAuthor(
    tenantId: TenantId,
    authorUserId: string | undefined,
    platform: string,
  ): Promise<AuthorVoice | undefined> {
    this.calls.push({ authorUserId, platform });
    return Promise.resolve(this.voice);
  }
}

const sources = {
  load: () =>
    Promise.resolve([
      { knowledgeId: 'k', title: 'notes.md', text: 'Plan first.', truncated: false },
    ]),
} as unknown as SourceMaterialLoader;

function oneTemplate(template: PromptTemplate): PromptTemplateRepository {
  const found: Option<PromptTemplate> = { some: true, value: template };
  const missing: Option<PromptTemplate> = { some: false };
  return {
    findById: () => Promise.resolve(found),
    findByName: (tenantId, name) =>
      Promise.resolve(tenantId === TENANT && name === template.name ? found : missing),
    findAll: () => Promise.resolve([template]),
    save: () => Promise.resolve(),
    delete: () => Promise.resolve(),
  } as PromptTemplateRepository;
}

const request = {
  tenantId: TENANT,
  title: 'Plan first',
  rationale: 'Beginners skip planning.',
  type: 'linkedin_post',
  insightSummary: undefined,
  sourceKnowledgeIds: ['k'],
  instructions: undefined,
  authorUserId: AUTHOR,
};

describe('DraftWriter with an author voice', () => {
  it("writes in the author's voice, asking for the author and the draft's platform", async () => {
    const llm = new RecordingLlm();
    const voices = new RecordingVoices(VOICE);
    await new DraftWriter(llm, sources, {}, new PromptCatalog(), voices).write(request);

    expect(voices.calls).toEqual([{ authorUserId: AUTHOR, platform: 'linkedin_post' }]);
    const prompt = llm.prompts[0] ?? '';
    expect(prompt).toContain(VOICE.guide);
    expect(prompt).toContain('Dekho, 90% traders plan ke bina trade karte hain.');
    expect(prompt).toContain('"delve", "game-changer"');
    expect(prompt).toContain('"guaranteed returns"');
  });

  it('puts the voice after the format and before the grounding rules', async () => {
    const llm = new RecordingLlm();
    await new DraftWriter(llm, sources, {}, new PromptCatalog(), new RecordingVoices(VOICE)).write(
      request,
    );
    const prompt = llm.prompts[0] ?? '';
    const format = prompt.indexOf('LINKEDIN');
    const voice = prompt.indexOf("AUTHOR'S VOICE");
    const grounding = prompt.indexOf('GROUNDING RULES');
    expect(format).toBeGreaterThan(-1);
    expect(voice).toBeGreaterThan(format);
    expect(grounding).toBeGreaterThan(voice);
    expect(prompt).toContain('every fact still comes from the SOURCE MATERIAL');
  });

  it('writes without a voice section when the author has no voice profile', async () => {
    const llm = new RecordingLlm();
    await new DraftWriter(
      llm,
      sources,
      {},
      new PromptCatalog(),
      new RecordingVoices(undefined),
    ).write(request);
    expect(llm.prompts[0]).not.toContain("AUTHOR'S VOICE");
  });

  it("uses the author's own version of the LinkedIn format prompt", async () => {
    const template = PromptTemplate.create(
      {
        id: PromptTemplateId.create('00000000-0000-4000-8000-000000000123'),
        tenantId: TENANT,
        name: 'draft.format.linkedin-post',
        description: 'mine',
        body: PromptBody.create('Write it as five short lines, no hashtags.'),
      },
      clock,
    );
    const llm = new RecordingLlm();
    await new DraftWriter(llm, sources, {}, new PromptCatalog(oneTemplate(template))).write(
      request,
    );
    const prompt = llm.prompts[0] ?? '';
    expect(prompt).toContain('Write it as five short lines, no hashtags.');
    expect(prompt).toContain('GROUNDING RULES');
  });
});

describe('buildDraftPrompt voice section', () => {
  it('keeps facts out of the examples even when there is no source', () => {
    const prompt = buildDraftPrompt({
      title: 'x',
      rationale: 'y',
      type: 'blog_post',
      insightSummary: undefined,
      sources: [],
      instructions: undefined,
      voice: VOICE,
    });
    expect(prompt).toContain('Take no fact, number, story or claim from them.');
    expect(prompt).not.toContain('SOURCE MATERIAL');
  });

  it('leaves out the never-use and never-say rules when the author gave none', () => {
    const prompt = buildDraftPrompt({
      title: 'x',
      rationale: 'y',
      type: 'blog_post',
      insightSummary: undefined,
      sources: [],
      instructions: undefined,
      voice: { ...VOICE, neverUse: [], neverSay: [] },
    });
    expect(prompt).not.toContain('Never use these words');
    expect(prompt).not.toContain('Never say');
  });
});

class ScriptedLlm implements LlmCompletionPort {
  readonly prompts: string[] = [];
  constructor(private readonly replies: string[]) {}
  complete(prompt: string): Promise<string> {
    this.prompts.push(prompt);
    return Promise.resolve(this.replies.shift() ?? '');
  }
}

describe('DraftWriter slop check', () => {
  const sloppy = 'Let us delve into planning. Plan before you trade, every single time.';
  const clean = 'Let us look at planning. Plan before you trade, every single time.';

  it('replaces AI-sounding phrases with one more request', async () => {
    const llm = new ScriptedLlm([sloppy, clean]);
    const body = await new DraftWriter(llm, sources, { slopCheck: true }).write({
      ...request,
      type: 'blog_post',
    });
    expect(body).toBe(clean);
    expect(llm.prompts).toHaveLength(2);
    expect(llm.prompts[1]).toContain('"delve"');
  });

  it("also replaces the author's own never-use words", async () => {
    const llm = new ScriptedLlm([
      'Plan first, yaar. Zabardast results follow every time.',
      'Plan first, yaar. Good results follow every time.',
    ]);
    const voice = { ...VOICE, neverUse: ['zabardast'] };
    const body = await new DraftWriter(
      llm,
      sources,
      { slopCheck: true },
      new PromptCatalog(),
      new RecordingVoices(voice),
    ).write({ ...request, type: 'blog_post' });
    expect(body).toBe('Plan first, yaar. Good results follow every time.');
  });

  it('makes no extra request for a clean draft, or when the check is off', async () => {
    const cleanLlm = new ScriptedLlm([clean]);
    await new DraftWriter(cleanLlm, sources, { slopCheck: true }).write({
      ...request,
      type: 'blog_post',
    });
    expect(cleanLlm.prompts).toHaveLength(1);

    const offLlm = new ScriptedLlm([sloppy]);
    const body = await new DraftWriter(offLlm, sources, {}).write({
      ...request,
      type: 'blog_post',
    });
    expect(offLlm.prompts).toHaveLength(1);
    expect(body).toBe(sloppy);
  });

  it('keeps the draft, and says why, when the fix is not usable', async () => {
    const reasons: string[] = [];
    const llm = new ScriptedLlm([sloppy, 'Short.']);
    const body = await new DraftWriter(llm, sources, {
      slopCheck: true,
      onSlopFixSkipped: (reason) => reasons.push(reason),
    }).write({ ...request, type: 'blog_post' });
    expect(body).toBe(sloppy);
    expect(reasons).toEqual(['the fix changed the length of the draft too much']);
  });

  it('does not flag a word the source uses', async () => {
    const leverageSources = {
      load: () =>
        Promise.resolve([
          { knowledgeId: 'k', title: 'n', text: 'Leverage magnifies losses.', truncated: false },
        ]),
    } as unknown as SourceMaterialLoader;
    const llm = new ScriptedLlm(['High leverage magnifies losses, so size small every time.']);
    await new DraftWriter(llm, leverageSources, { slopCheck: true }).write({
      ...request,
      type: 'blog_post',
    });
    expect(llm.prompts).toHaveLength(1);
  });
});
