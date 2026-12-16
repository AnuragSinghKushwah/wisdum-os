import { describe, expect, it } from 'vitest';
import type { VoiceProfile, VoiceProfileId, VoiceProfileRepository } from '@wisdum/domain';
import { ConfigurationError, ValidationError } from '@wisdum/errors';
import type { IsoTimestamp, Option, TenantId, UUID } from '@wisdum/types';
import { PromptCatalog } from '../../ai/services/prompt-catalog.js';
import { ConflictError, NotFoundError } from '../../shared/errors.js';
import type { LlmCompletionPort } from '../../shared/ports.js';
import { SecretGuard } from '../../shared/secret-guard.js';
import {
  addVoiceSampleCommand,
  buildVoiceGuideCommand,
  getVoiceProfileQuery,
  removeVoiceSampleCommand,
  saveVoiceAnswersCommand,
  saveVoiceGuideCommand,
} from '../commands/voice-commands.js';
import { VOICE_GUIDE_HEADINGS } from '../prompts/voice-guide-prompt.js';
import {
  AddVoiceSampleHandler,
  BuildVoiceGuideHandler,
  GetVoiceProfileHandler,
  RemoveVoiceSampleHandler,
  SaveVoiceAnswersHandler,
  SaveVoiceGuideHandler,
} from './voice-handlers.js';
import type { VoiceHandlerDeps } from './voice-handlers.js';

const TENANT = '00000000-0000-4000-8000-000000000001' as TenantId;
const USER = '00000000-0000-4000-8000-0000000000aa' as UUID;
const OTHER_USER = '00000000-0000-4000-8000-0000000000bb' as UUID;
const AUTHOR = { tenantId: TENANT, userId: USER };
const PIECE =
  'Dekho, most beginners lose money because they trade without a plan. Simple baat hai, plan pehle.';
const BUILT_GUIDE = VOICE_GUIDE_HEADINGS.map((heading) => `## ${heading}\n- I keep it short.`).join(
  '\n\n',
);

class FakeVoiceProfiles implements VoiceProfileRepository {
  readonly byId = new Map<string, VoiceProfile>();
  findById(id: VoiceProfileId): Promise<Option<VoiceProfile>> {
    return Promise.resolve(wrap(this.byId.get(id.value())));
  }
  findByAuthor(tenantId: TenantId, userId: UUID): Promise<Option<VoiceProfile>> {
    return Promise.resolve(
      wrap([...this.byId.values()].find((p) => p.tenantId === tenantId && p.userId === userId)),
    );
  }
  findAll(tenantId: TenantId): Promise<readonly VoiceProfile[]> {
    return Promise.resolve([...this.byId.values()].filter((p) => p.tenantId === tenantId));
  }
  save(profile: VoiceProfile): Promise<void> {
    this.byId.set(profile.getId().value(), profile);
    return Promise.resolve();
  }
  delete(profile: VoiceProfile): Promise<void> {
    this.byId.delete(profile.getId().value());
    return Promise.resolve();
  }
}

function wrap<T>(value: T | undefined): Option<T> {
  return value === undefined ? { some: false } : { some: true, value };
}

/** A GitHub-shaped token built at run time, so no key-shaped text sits in the repository. */
function fakeGithubToken(): string {
  const letters = 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7cF0iLxR2uQ';
  return ['gh', 'p_', letters.slice(0, 36)].join('');
}

class FakeLlm implements LlmCompletionPort {
  readonly prompts: string[] = [];
  constructor(
    private readonly reply: string,
    readonly isMock = false,
  ) {}
  complete(prompt: string): Promise<string> {
    this.prompts.push(prompt);
    return Promise.resolve(this.reply);
  }
}

function setup(llm: LlmCompletionPort = new FakeLlm(BUILT_GUIDE)) {
  const profiles = new FakeVoiceProfiles();
  const published: string[] = [];
  let counter = 0;
  const deps: VoiceHandlerDeps = {
    profiles,
    secrets: new SecretGuard(),
    ids: { nextId: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}` as UUID },
    events: {
      publishAll: (events) => {
        published.push(...events.map((event) => event.eventType));
        return Promise.resolve();
      },
    },
    clock: { now: () => '2026-12-15T00:00:00.000Z' as IsoTimestamp },
  };
  return {
    profiles,
    published,
    get: new GetVoiceProfileHandler(profiles),
    answers: new SaveVoiceAnswersHandler(deps),
    add: new AddVoiceSampleHandler(deps),
    remove: new RemoveVoiceSampleHandler(deps),
    saveGuide: new SaveVoiceGuideHandler(deps),
    build: new BuildVoiceGuideHandler(deps, llm, new PromptCatalog()),
  };
}

async function addPieces(handlers: ReturnType<typeof setup>, count: number): Promise<void> {
  const prompts = ['beginner-mistakes', 'own-mistake', 'on-camera', 'unpopular-opinion'];
  for (const promptId of prompts.slice(0, count)) {
    await handlers.add.execute(
      addVoiceSampleCommand({ ...AUTHOR, sampleKind: 'onboarding_answer', promptId, text: PIECE }),
    );
  }
}

describe('voice handlers', () => {
  it('returns null before the author starts, and a profile after their first answer', async () => {
    const handlers = setup();
    expect(await handlers.get.execute(getVoiceProfileQuery(AUTHOR))).toBeNull();

    await handlers.answers.execute(
      saveVoiceAnswersCommand({
        ...AUTHOR,
        answers: { formality: 'Like talking to a friend', 'never-use': ['delve', 'leverage'] },
      }),
    );
    const profile = await handlers.get.execute(getVoiceProfileQuery(AUTHOR));
    expect(profile?.answers).toEqual({
      formality: 'Like talking to a friend',
      'never-use': ['delve', 'leverage'],
    });
    expect(profile?.status).toBe('onboarding');
    expect(handlers.published).toContain('voice.profile.created');
  });

  it('keeps one profile per author', async () => {
    const handlers = setup();
    await addPieces(handlers, 2);
    await handlers.add.execute(
      addVoiceSampleCommand({
        ...{ tenantId: TENANT, userId: OTHER_USER },
        sampleKind: 'past_post',
        text: PIECE,
      }),
    );
    expect(handlers.profiles.byId.size).toBe(2);
    const mine = await handlers.get.execute(getVoiceProfileQuery(AUTHOR));
    expect(mine?.samples).toHaveLength(2);
  });

  it('refuses unknown questions and choices the question does not offer', async () => {
    const handlers = setup();
    await expect(
      handlers.answers.execute(saveVoiceAnswersCommand({ ...AUTHOR, answers: { shoe: 'x' } })),
    ).rejects.toThrow(ValidationError);
    await expect(
      handlers.answers.execute(
        saveVoiceAnswersCommand({ ...AUTHOR, answers: { emojis: 'Always' } }),
      ),
    ).rejects.toThrow(/not a choice/);
    await expect(
      handlers.answers.execute(
        saveVoiceAnswersCommand({ ...AUTHOR, answers: { opening: ['A dance'] } }),
      ),
    ).rejects.toThrow(/not a choice/);
  });

  it('takes the platform of an onboarding answer from its writing prompt', async () => {
    const handlers = setup();
    const profile = await handlers.add.execute(
      addVoiceSampleCommand({
        ...AUTHOR,
        sampleKind: 'onboarding_answer',
        promptId: 'on-camera',
        platform: 'blog_post',
        text: PIECE,
      }),
    );
    expect(profile.samples[0]?.platform).toBe('youtube_script');
  });

  it('refuses an unknown writing prompt and an unknown platform', async () => {
    const handlers = setup();
    await expect(
      handlers.add.execute(
        addVoiceSampleCommand({
          ...AUTHOR,
          sampleKind: 'onboarding_answer',
          promptId: 'nope',
          text: PIECE,
        }),
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      handlers.add.execute(
        addVoiceSampleCommand({
          ...AUTHOR,
          sampleKind: 'past_post',
          platform: 'myspace',
          text: PIECE,
        }),
      ),
    ).rejects.toThrow(ValidationError);
  });

  it('refuses a sample, an answer or a guide that holds a credential, and says where', async () => {
    const handlers = setup();
    const token = fakeGithubToken();
    await expect(
      handlers.add.execute(
        addVoiceSampleCommand({
          ...AUTHOR,
          sampleKind: 'past_post',
          text: `${PIECE}\nMy token: ${token}`,
        }),
      ),
    ).rejects.toThrow(/GitHub token on line 2/);
    await expect(
      handlers.answers.execute(saveVoiceAnswersCommand({ ...AUTHOR, answers: { field: token } })),
    ).rejects.toThrow(ValidationError);
    await expect(
      handlers.saveGuide.execute(saveVoiceGuideCommand({ ...AUTHOR, guide: `Use ${token}` })),
    ).rejects.toThrow(ValidationError);
    expect(handlers.profiles.byId.size).toBe(0);
  });

  it('removes a sample, and says when the sample is not there', async () => {
    const handlers = setup();
    await addPieces(handlers, 1);
    const profile = await handlers.get.execute(getVoiceProfileQuery(AUTHOR));
    const sampleId = profile?.samples[0]?.id ?? '';
    const after = await handlers.remove.execute(removeVoiceSampleCommand({ ...AUTHOR, sampleId }));
    expect(after.samples).toHaveLength(0);
    await expect(
      handlers.remove.execute(removeVoiceSampleCommand({ ...AUTHOR, sampleId })),
    ).rejects.toThrow(NotFoundError);
  });

  it('needs enough samples before building a guide', async () => {
    const handlers = setup();
    await addPieces(handlers, 2);
    await expect(handlers.build.execute(buildVoiceGuideCommand(AUTHOR))).rejects.toThrow(
      /at least 3 pieces/,
    );
  });

  it('refuses to build a guide on the offline demo model', async () => {
    const handlers = setup(new FakeLlm(BUILT_GUIDE, true));
    await addPieces(handlers, 3);
    await expect(handlers.build.execute(buildVoiceGuideCommand(AUTHOR))).rejects.toThrow(
      ConfigurationError,
    );
  });

  it('builds the guide from answers, measures and samples, and marks the profile ready', async () => {
    const llm = new FakeLlm(`\`\`\`markdown\n${BUILT_GUIDE}\n\`\`\``);
    const handlers = setup(llm);
    await handlers.answers.execute(
      saveVoiceAnswersCommand({ ...AUTHOR, answers: { 'never-say': ['guaranteed returns'] } }),
    );
    await addPieces(handlers, 3);

    const profile = await handlers.build.execute(buildVoiceGuideCommand(AUTHOR));
    expect(profile.ready).toBe(true);
    expect(profile.guide).toBe(BUILT_GUIDE);
    const prompt = llm.prompts[0] ?? '';
    expect(prompt).toContain('Things never to say in your name: guaranteed returns');
    expect(prompt).toContain('Hindi words:');
    expect(prompt).toContain(PIECE);
    expect(prompt.trimEnd().endsWith('no code fence.')).toBe(true);
    expect(handlers.published).toContain('voice.guide.built');
  });

  it('protects a guide the author edited until they ask to overwrite it', async () => {
    const handlers = setup();
    await addPieces(handlers, 3);
    await handlers.saveGuide.execute(saveVoiceGuideCommand({ ...AUTHOR, guide: 'My own guide.' }));

    await expect(handlers.build.execute(buildVoiceGuideCommand(AUTHOR))).rejects.toThrow(
      ConflictError,
    );
    const rebuilt = await handlers.build.execute(
      buildVoiceGuideCommand({ ...AUTHOR, overwrite: true }),
    );
    expect(rebuilt.guide).toBe(BUILT_GUIDE);
    expect(rebuilt.guideEditedByAuthor).toBe(false);
  });
});
