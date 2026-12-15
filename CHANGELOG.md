# Changelog

All notable changes to Wisdum are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Your AI chats become Obsidian notes** (`tools/chats-to-vault`): one command reads your Claude Code sessions (`~/.claude/projects`) and your ChatGPT, claude.ai and Gemini exports (zips are opened for you), asks a Claude model for a short summary of each chat, and writes one note per chat into an Obsidian vault, with front matter, tags, an index and a hub note per Claude Code project. It saves progress after every chat, skips chats already done, summarizes a grown chat again only after 10 or more new messages, hides common secrets before sending, writes no note when a summary fails, and stops at a spending cap you set (`--dry-run` shows the rough cost first). A macOS timer (`tools/chats-to-vault/schedule`) can run it daily with the key kept in the Keychain. The chat readers moved out of `AiExportConnector` into `platform/inputs/src/chat-transcripts`, which now also reads Claude Code sessions and Gemini Takeout activity (not yet checked against a real Gemini export). `AiExportConnector` now follows `current_node` in ChatGPT exports, skips hidden messages and image parts instead of printing their JSON, and reads text from newer Claude content blocks. New `TranscriptSummarizer` and `redactSecrets` in `platform/ai`. Unlike the Obsidian input connector, which is still a stub that returns one made-up note, none of this is a mock.
- **Automatic discovery reads your source** ([ADR 0023](docs/adr/0023-discovery-reads-the-source.md)): when it proposed content ideas it saw only a one-line template, never the source, so titles and "why" lines were invented from a concept's name ("How to detect and eliminate…", benefits the source never states). It now shows the model the passages of the linked sources that are about the concept (up to 6,000 characters, tenant-scoped) and tells it a proposal may not promise results the passages do not state or call unfinished work done. No extra model call. Concept extraction still reads only the first 8,000 characters of a source.
- **Quora, Medium and short video formats**: "Create content from this source" now also writes a **Quora answer** (opens with the question it answers, then answers it directly), a **Medium article** (title, subtitle, story, up to five tags) and a **short video** for YouTube Shorts and Instagram Reels (a Shorts title, a timed 30-second script, on-screen text and an Instagram caption). One request can now ask for all nine formats (it was six). The new types also appear on the opportunities and dashboard pages, and X threads now show among the social opportunities, where they were missing. On a real model (`moonshotai/kimi-k3.1-pro` through NVIDIA NIM) the first Quora answer asked "What did your backtest… show?", which no one on Quora asks, and gave every number twice under bold labels, so a Quora answer now opens with a general question a stranger would type and is written in plain paragraphs with no number given twice. On Gemini (`gemini-flash-latest`) a short video script ran to 117 spoken words for 30 seconds, where people say about 75, and its Instagram caption opened on a detail, so each beat of the script now has a word limit (75 words in all, with numbers that do not fit moved on screen) and the caption opens with a line that works as a hook on its own, because Instagram shows only that line before "more".
- **Gemini tries again when Google is briefly overloaded**: a draft failed at once on "This model is currently experiencing high demand" (503), which is common on Gemini's free tier, because the Gemini provider, unlike the OpenAI, NVIDIA and Anthropic ones, never retried. It now waits 2 seconds, then 8, and tries again on a 429, 500, 502, 503 or 504 answer or when Google cannot be reached; any other error is reported at once.
- **More platform limits enforced in code** ([ADR 0021](docs/adr/0021-enforce-platform-limits-in-code.md)): a YouTube title (in a YouTube script or a short video) is cut at a word break to 100 characters and loses `<` and `>`, which YouTube refuses; a Medium article keeps its first five tags; an Instagram caption keeps its first five hashtags and stays within 2,200 characters, cut at a sentence break. A draft that already fits is saved exactly as written, and nothing is reworded or added. Quora answers have no hard limit, so nothing is enforced there. `apps/api/src/container/draft-formats.live.test.ts` writes the three new formats with the configured provider from a made-up note and checks them; it runs only when `WISDUM_LIVE_FORMATS` names the `.env` file to use.
- **Regenerate a draft** (`POST /v1/drafts/:id/regenerate`, and a "Regenerate" button on the draft page): writes the draft again from its source and replaces its text, with an optional angle or audience. It goes through the same writing, source check and X thread limit as a new draft, which now share one `DraftWriter`. Until now an opportunity could be drafted only once, so a draft that came out wrong could not be redone. The page asks before replacing, shows a clear error and leaves the draft unchanged if the provider fails, and offers "Restore previous text" (including edits you had not saved) until you leave the page. A published draft cannot be regenerated.
- **AI provider failures reach the person**: the single-draft endpoints returned "An unexpected error occurred" when the provider could not be reached or rejected the key. They now return `502 ai_provider_error` with the same instruction the start-up check gives (for example "Could not reach openai: Connection error.").
- **Drafts are checked against their source** ([ADR 0022](docs/adr/0022-check-drafts-against-their-source.md)): a draft written from your material said the opposite of it. One was headlined as if a fix reduced a problem to a stated percentage, when that percentage was the level measured before a migration that the source says is on hold, and it listed lower query latency and less manual effort that the source never mentions. Now (1) the title and rationale written by automatic discovery, which never reads the source, are passed to the model as hints that the source overrules; (2) the drafting rules add that status is reported as the source gives it, a measurement before a change is a baseline and not a result, and advice or benefits are not added; (3) the model checks each draft against its source in a second request and removes what the source does not support, keeping the original draft if the check fails or comes back unusable (front matter dropped, under half the length, or cut off). `WISDUM_DRAFT_REVIEW=false` turns the second request off. It adds about 20 to 45 seconds per draft.
- **The draft preview no longer clips**: it was a 450px box inside a much taller card, so it stopped mid-line with blank space below and its scrollbar was hidden. It now fits the window beside the editor, stays in view while you scroll, and scrolls inside. The metadata box shows a blog post's `description` and `tags`.
- **Drafts checked against a real model** ([ADR 0021](docs/adr/0021-enforce-platform-limits-in-code.md)): the first run with a live model (`nvidia/nemotron-3-super-120b-a12b` through NVIDIA NIM) wrote LinkedIn, X thread, newsletter, blog, YouTube and podcast drafts from a real document in about 40 seconds, and showed problems that the stub model could not. Fixed:
  - **X threads** had posts of up to about 1,200 characters although the prompt said 280, and asking the model to fix them failed again. Posts over 280 characters are now split between sentences in code and the numbers rewritten; a thread that already fits is left exactly as written.
  - **Look-alike characters** (a non-breaking hyphen, U+2011, in "open-source" and inside a URL, and a narrow no-break space) are replaced with plain ones, because a link copied out of a draft with one in it does not work.
  - **Newsletters** no longer invent a feedback poll or leave a `read_time` placeholder; **blog posts** have their own format (written to readers, not about the source file, with no table of contents) and their front matter is no longer put in a code block; the title is treated as a working label because an uploaded file's name is used as the title; X threads are asked for six to ten posts.
- **NVIDIA NIM as an AI provider** ([ADR 0020](docs/adr/0020-nvidia-nim-as-an-ai-provider.md)): set `NVIDIA_API_KEY` (a key from build.nvidia.com) and `REASONING_LLM_MODEL` (a model id as shown there, for example `nvidia/…`). `NVIDIA_BASE_URL` points it at a self-hosted NIM instead, which needs no key. There is no built-in model, because the hosted catalog retires models (`meta/llama-3.3-70b-instruct` answers `410` since 2026-08-26); the start-up check lists the models that can write text when the setting is missing or wrong, and says a retired model is retired. A leading `<think>…</think>` block from a reasoning model is kept out of drafts. Selection order is now Anthropic, OpenAI, Gemini, NVIDIA NIM, then Ollama.
- **AI provider check at start-up** ([ADR 0019](docs/adr/0019-verify-the-ai-provider-and-size-output-for-thinking-models.md)): the API asks the configured provider one tiny question to confirm the key and model work, logs the result, serves it on `GET /v1/system/capabilities` (`ai.check`), and shows a red banner on the dashboard when it fails, with the setting to fix and, for a missing model, the models the account can use. `WISDUM_AI_CHECK=false` turns it off.
- Provider failures while creating content are reported as what to do about them (for example "anthropic rejected the credentials. Check ANTHROPIC_API_KEY in .env") instead of a raw status code and JSON body.
- **Run it locally with two commands** ([ADR 0018](docs/adr/0018-usable-local-deployment-and-honest-output.md)): `npm run setup` (creates `.env`, a stable session secret, reports the AI provider) and `npm run local` (starts Postgres and Redis with Docker when needed, then the API and web app; `Ctrl-C` stops everything; the API listens on `127.0.0.1`). `npm run local -- --signup` opens sign-up for one run. A "Use it today" section at the top of the README.
- Source budget raised to 60,000 characters and configurable (`WISDUM_SOURCE_BUDGET_CHARS`); `POST /v1/knowledge/:id/generate` returns `sourceTruncated`, and the asset page says when a source was cut.
- LinkedIn and X drafts are paste-ready plain text. A code fence that wraps a whole model answer is removed (only when it cannot be confused with the draft's own code), and an empty answer fails that platform instead of saving a blank draft.
- `HOST` configures the address the API listens on (default `0.0.0.0`).
- Tests: PDF extraction, article extraction, publishing destinations, the hosted-page URL, model-output cleaning, the published DTO, client-error statuses, and a Playwright regression that saves a draft of every format and checks its text is unchanged. The suite grows from 461 to 483 passing tests, and Playwright from 19 to 24.
- **Source-grounded content generation and ingestion integrity** ([ADR 0017](docs/adr/0017-source-grounded-content-generation.md)):
  - `POST /v1/knowledge/:id/generate` writes one draft per chosen platform (LinkedIn post, X thread, newsletter, blog post, YouTube script, podcast outline) from a knowledge asset's own text, with an optional angle. Drafts from automatic discovery are grounded the same way. A "Create content from this source" panel on the asset page, and a "Copy text" button on drafts.
  - New `x_thread` content type. Drafts request up to 4,096 output tokens (they were capped at 1,500).
  - `GET /v1/system/capabilities` and a "Demo mode" banner when no AI provider is configured. The source-grounded action refuses to run against the offline mock model (`503 configuration_error`).
  - Gemini (`GEMINI_API_KEY`) and Ollama (`OLLAMA_HOST`) are selectable alongside Anthropic and OpenAI. The Claude default model is now `claude-sonnet-5-5`.
  - The API loads `.env` in development (shell variables win; nothing is loaded in production), and a failed start explains an unreachable `DATABASE_URL` or `REDIS_URL`.
  - `tools/stub-llm`, an OpenAI-compatible stub model for trying the flow without a key.
  - Tests: source loader, grounded drafting, tenant isolation, partial failure, permissions, content preprocessing (including private-address refusal), connectors and providers. The suite grows from 402 to 461 passing tests.
- **Authentication, authorization, and tenant isolation** ([ADR 0016](docs/adr/0016-authentication-authorization-and-tenant-isolation.md)):
  - Every endpoint now requires a credential unless it is explicitly public (nine routes, pinned by a test), and each has a permission requirement in `apps/api/src/security/route-permissions.ts`; a route missing from that table is refused. A completeness test checks the table against the registered routes.
  - Permission catalog, `PermissionSet`, and four system roles (`owner`, `admin`, `member`, `viewer`) in `@wisdum/domain`; `AccessPolicy` derives per-tenant role ids so no role rows are needed. Assigning a role or minting an API key cannot exceed what the caller holds.
  - API keys now authenticate: `x-api-key: w_sk_…` or `Authorization: Bearer w_sk_…`, scoped, tenant-bound, and revocable. `GET /v1/identity/roles` lists a tenant's roles. Webhook ingestion needs a key with the `capture:ingest` scope.
  - `403 authorization_error` response, and `AuthorizationError`.
  - `WISDUM_ALLOW_SIGNUP` (sign-up is closed once a tenant exists) and `WISDUM_DEV_SEED` / `NEXT_PUBLIC_WISDUM_DEV_SEED` (a development account and the web "Quick Dev Sign In", refused in production).
  - `tools/grant-system-role` to give users created before roles were enforced a role.
  - Tests: access policy, API key handlers, auth hook, secret resolution, route policy completeness, tenant isolation (two real tenants), and role/key escalation. The suite grows from 242 to 402 passing tests.
- ADRs 0008 to 0015 recording decisions already implemented since ADR 0007: layering, PostgreSQL persistence, search, event delivery, the HTTP API and authentication, the plugin system, AI providers, and blob storage. Each states its known gaps. ADR 0003 is marked partially superseded.
- Design documents in `docs/domains/` for the ten bounded contexts that lacked one (agent, ai, document, graph, identity, opportunity, organization, plugin, search, workspace), and an index; `knowledge.md` brought up to date with the code.
- `cwd` option on the CLI's `runInit`, and tests that write to a temporary directory.
- Committed in-progress platform work: Gemini and Ollama LLM providers with a provider factory, a password hasher, web-scraper and YouTube-transcript input connectors, and an in-process job queue processor.
- **Sprint 019:** End-to-End (E2E) UI Automation Test Suite (`apps/web/playwright.config.ts`, `apps/web/e2e/`).
  - Configured Playwright E2E UI automation test runner for `@wisdum/web`.
  - Added E2E test suite `apps/web/e2e/dashboard.spec.ts` testing Knowledge Graph, Hybrid Search, and SSE stream indicators.
- **Sprint 018:** Production Observability & Health Metrics (`apps/api/src/routes/health-routes.ts`).
  - Implemented `/healthz` (liveness probe), `/readyz` (database & redis readiness probe), and `/metrics` (Prometheus text format counter & memory gauge metrics).
  - Added unit test suite in `apps/api/src/routes/__tests__/health-routes.test.ts`.
- **Sprint 017:** Wisdum Developer CLI Tooling (`packages/cli/`).
  - Created `@wisdum/cli` workspace package exporting executable binary `wisdum`.
  - Implemented CLI commands: `wisdum init`, `wisdum plugin create <name>`, `wisdum sync`, and `wisdum status`.
  - Added CLI unit test suite in `packages/cli/src/__tests__/cli.test.ts`.
- **Sprint 016:** Production Containerization & Infrastructure Setup (`docker-compose.prod.yml`, `tools/docker/entrypoint-api.sh`, `.env.production.example`).

  - Added enterprise-grade production multi-container Docker Compose orchestration (`docker-compose.prod.yml`) with PostgreSQL (pgvector), Redis, Fastify API, and Next.js standalone web frontend.
  - Implemented production API container entrypoint script (`tools/docker/entrypoint-api.sh`) managing database migrations and readiness checks.
  - Created `.env.production.example` detailing security, database, Redis, AI model, and publishing credentials.
  - Added `npm run docker:prod` and `npm run docker:prod:down` scripts to root `package.json`.
- **Application Layer Unit Test Backfill & Complete API Documentation Spec Expansion (`packages/application/src/*/handlers/__tests__/`, `docs/api/`).**

  - Added unit test suites for `ai`, `organization`, `search`, and `workspace` CQRS application handlers bringing application layer unit test coverage to 100% (229 unit tests passing).
  - Authored complete API markdown specifications covering all 14 Fastify route modules in `docs/api/` (`documents.md`, `identity.md`, `opportunities.md`, `graph.md`, `search.md`, `agents.md`, `reasoning.md`, `events.md`, `plugins.md`, `ai.md`, `organizations.md`, `workspaces.md`).
  - Updated `docs/api/README.md` index linking all REST and event specifications.
- **Sprint 015:** Plugin SDK & Dynamic Capability Provisioning Engine (`packages/plugin-sdk/`, `platform/plugins/src/manifest/`).

  - Created `@wisdum/plugin-sdk` workspace package exporting `defineWisdumPlugin()`, `WisdumPluginManifest` interface, and permission contracts (`read_content`, `publish_content`, `network_access`).
  - Implemented `PluginManifestValidator` in `platform/plugins/src/manifest/plugin-manifest-validator.ts` for automated plugin manifest specification, semver, and capability checking.
  - Added REST API validation endpoint `POST /v1/plugins/manifest/validate` in `apps/api/src/routes/plugin-routes.ts`.
- **Sprint 014:** Real-Time Event Streaming & SSE Engine (`apps/api/src/routes/event-routes.ts`, `apps/api/src/validation/event-schemas.ts`).

  - Added Server-Sent Events (SSE) streaming endpoint `GET /v1/events/stream` for real-time client event push updates.
  - Connected SSE response streams directly to `EVENT_BUS` domain event publications (`knowledge.asset.*`, `opportunity.*`, `agent.task.*`) with tenant boundary isolation.
  - Implemented automatic heartbeat pings and listener cleanup on client connection disconnect.
- **Sprint 013:** Automated Input Connectors & Integration Sync Engine (`platform/inputs/`, `packages/application/src/capture/`).

  - Added input connectors for external sources: GitHub, Notion, Slack, Email, Obsidian, AI Export.
  - Implemented `SyncInputConnectorHandler` application orchestrator folding captured items into Document deduplication and Knowledge creation pipelines.
  - Registered interval scheduler support in `platform/jobs/src/interval-scheduler.ts` for background connector sync.
- **Sprint 012:** Vector Store Semantic Indexing & Hybrid Search Engine (`packages/infrastructure/src/persistence/postgres/vector-store.postgres.ts`, `apps/api/src/routes/search-routes.ts`, `apps/web/src/app/(dashboard)/search/page.tsx`).
  - Added dense vector search using `PostgresVectorStore` with cosine similarity distance ranking (`0026_add_vector_store.up.sql`).
  - Implemented unified hybrid search (`GET /v1/search?q=...&mode=hybrid|semantic|keyword`) combining BM25 keyword matches with dense embedding search.
  - Upgraded Next.js Cognitive Search dashboard (`apps/web/src/app/(dashboard)/search/page.tsx`) with search mode toggle tabs, match percentage scoring, and asset preview drawer.
- **Sprint 011:** Analytics & Learning Engine Feedback Loop (`packages/application/src/opportunity/`, `packages/application/src/reasoning/`).
  - Added engagement and view-count analytics collection via `GetPublishedContentHandler` (Product Bible §11: Measure step).
  - Integrated historical performance metrics (average view counts per content type) into `RunReasoningPassHandler` to prioritize high-leverage content types during opportunity generation (Product Bible §11: Learn step).
- **Sprint 010:** Multi-Channel Publishing Engine & External Platform Sync (`platform/publishing/`, `packages/application/src/opportunity/`).
  - Implemented multi-platform publishing providers: `DevToPublishingProvider`, `GhostPublishingProvider`, `SubstackPublishingProvider`, `TwitterPublishingProvider`, `LinkedInPublishingProvider`, `WebsitePublishingProvider`.
  - Added `PublishContentDraftHandler` CQRS handler linking opportunity drafts to external multi-channel publishing targets.
- **Sprint 009:** Specialized Autonomous Agents & Background Automations Engine (`packages/domain/src/agent/`, `packages/application/src/agent/`, `apps/api/src/routes/agent-routes.ts`).
  - Added Agent aggregate lifecycle state machine: `AgentTask`, `AgentTaskId`, `AgentTaskRepository`, and task event publisher.
  - Implemented application handlers: `CreateAgentTaskHandler`, `ExecuteAgentTaskHandler`, `ListAgentTasksHandler`.
  - Registered Fastify endpoints `GET /v1/agents/tasks` and `POST /v1/agents/tasks`.
  - Added Vitest unit test suite `packages/application/src/agent/handlers/__tests__/agent-handlers.test.ts`.
- **Sprint 008:** Knowledge Graph Persistence & Multi-Layer Reasoning Engine (`packages/domain/src/graph/`, `packages/application/src/reasoning/`, `packages/infrastructure/src/read-models/postgres/`).
  - Extended `GraphReadModel` port with `getConcepts` and `getRelationships` methods.
  - Implemented `getConcepts` and `getRelationships` on `PostgresGraphReadModel` querying Postgres `concepts` and `concept_relationships` tables.
  - Registered `/v1/graph/concepts` and `/v1/graph/relationships` REST endpoints in `apps/api/src/routes/graph-routes.ts`.
  - Added unit test coverage for Graph topology read models in `get-graph-topology-handler.test.ts`.
- **Sprint 007:** Ingestion Engine & Public Webhook API (`packages/application/src/capture/` & `apps/api/src/routes/webhook-routes.ts`).
  - Added CQRS command & handler: `IngestWebhookCommand`, `IngestWebhookHandler` with content-hash deduplication and optional reasoning pass trigger.
  - Added Vitest unit test suite: `packages/application/src/capture/handlers/__tests__/ingest-webhook-handler.test.ts`.
  - Added Fastify public endpoint: `POST /v1/webhooks/ingest` with `x-api-key` validation and tenant context resolution.
  - Added body validation schemas in `apps/api/src/validation/webhook-schemas.ts`.
  - Updated DI container module: `CaptureModule` in `apps/api/src/container/modules/capture-module.ts` and `CAPTURE_HANDLERS` token in `apps/api/src/container/tokens.ts`.
  - Added Webhook Ingestion API specification in `docs/api/webhooks.md`.
- **Sprint 006:** Opportunity Engine Application Layer & HTTP Integration (`packages/application/src/opportunity/`).
  - CQRS commands & helper functions: `CreateOpportunityCommand`, `DismissOpportunityCommand`.
  - Application command handlers: `CreateOpportunityHandler`, `DismissOpportunityHandler`.
  - Unit test suite: Comprehensive Vitest handler tests (`packages/application/src/opportunity/handlers/__tests__/opportunity-handlers.test.ts`).
  - Refactored `POST /v1/opportunities` and added `POST /v1/opportunities/:id/dismiss` in `apps/api/src/routes/opportunity-routes.ts`.
- **Sprint 005:** Knowledge REST API Endpoints & Fastify Integration (`apps/api/src/routes/knowledge-routes.ts`).
  - Added REST API routes: `PATCH /v1/knowledge/:id`, `DELETE /v1/knowledge/:id`, `POST /v1/knowledge/:id/visibility`, `POST /v1/knowledge/:id/import`.
  - Added Fastify body validation schemas in `apps/api/src/validation/knowledge-schemas.ts`.
  - Updated DI container registrations in `apps/api/src/container/modules/knowledge-module.ts` and `apps/api/src/container/tokens.ts`.
  - Documented Knowledge REST API specification in `docs/api/knowledge.md`.
- **Sprint 004:** Knowledge Application Layer (`packages/application/src/knowledge/`).
  - CQRS commands and helper functions: `UpdateKnowledgeCommand`, `DeleteKnowledgeCommand`, `ChangeKnowledgeVisibilityCommand`, `ImportKnowledgeCommand`.
  - Application command handlers: `UpdateKnowledgeHandler`, `DeleteKnowledgeHandler`, `ChangeKnowledgeVisibilityHandler`, `ImportKnowledgeHandler`.
  - Unit test suite: Comprehensive Vitest handler tests (`packages/application/src/knowledge/handlers/__tests__/knowledge-handlers.test.ts`).
- **Sprint 003:** Knowledge bounded context (`packages/domain/src/knowledge/`).
  - `Knowledge` aggregate root: lifecycle state machine (draft/importing/processing/active/archived/deleted), invariant enforcement, domain event recording.
  - Self-validating value objects: `KnowledgeId`, `KnowledgeTitle`, `KnowledgeSlug`, `KnowledgeDescription`, `KnowledgeType`, `KnowledgeStatus`, `KnowledgeVisibility`, `KnowledgeSource`, `KnowledgeVersion`, `KnowledgeLabel`, `ContentReference`.
  - Domain events: created, updated, archived, deleted, imported, processing-started, processing-completed, visibility-changed (`knowledge.asset.*`).
  - Ports: `KnowledgeRepository` and `KnowledgeLifecycleService` (interfaces only).
  - Specifications: `KnowledgeIsActive`, `KnowledgeIsPublic`, `KnowledgeCanBeArchived`, `KnowledgeCanBeDeleted`, `KnowledgeIsProcessable`.
  - Shared primitives fixed: `PendingDomainEvent` (domain events carry no `eventId` until publication), `eventType` discriminator on `DomainEvent`, `Identifier` brand made truly nominal.
  - Domain documentation: `docs/domains/knowledge.md`.
- **Sprint 002:** Domain-Driven Design foundation.
  - Tactical DDD primitives in `packages/domain/src/shared/`: `Entity<TId>`, `AggregateRoot<TId>`, `ValueObject<T>`, `Identifier<TBrand>`, `DomainEvent<T>`, `Repository<T>`, `DomainService`, `Specification<T>`, `Clock` and `SystemClock`.
  - Extended `packages/types` with `Option<T>`, `Maybe<T>`, `Either<L,R>`.
  - Extended `packages/errors` with `DomainError`, `ValidationError`, `InvariantViolationError`.
  - Added generic-only contracts to `packages/contracts/src/shared/`: `Searchable`, `Versioned`, `SoftDeletable`, `BulkOperationResult<T>`.
  - ADR 0005: Core runtime language (TypeScript for domain, Python reserved for ML/AI/OCR).
  - ADR 0006: Kernel architecture (future `packages/kernel` with identity, multi-tenancy, persistence, events, caching, plugins).
  - ADR 0007: Domain-Driven Design (entities, aggregates, value objects, domain events, repositories, domain services, specifications).
- **Sprint 001:** Production monorepo workspace.
  - npm workspaces + TypeScript project references building from the root (`build`, `typecheck`, `lint`, `format`, `test`).
  - Shared packages: `types`, `errors`, `logger`, `config`, `contracts`, `events`, `domain`, `database` — public APIs via `src/index.ts` only.
  - Platform capability scaffolds under `platform/`: `auth`, `ai`, `plugins`, `search`, `storage`, `jobs`.
  - App composition roots: `apps/web`, `apps/api` (bootstrap placeholders).
  - CI workflow validating install, typecheck, build, and lint on every push/PR.
  - ADR 0004: TypeScript workspace topology and package boundaries.
- Repository skeleton: `product/`, `docs/`, `apps/`, `packages/`, `services/`, `plugins/`, `tools/`, `examples/`.
- Foundational documentation: README, architecture overview, domain and API documentation structure.
- Architecture Decision Record (ADR) process with founding decisions (ADR 0001–0003).
- Contribution files: CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, GOVERNANCE, issue and PR templates.
- Apache License 2.0.

### Changed

- **Breaking:** requests without a bearer token or API key are rejected with `401`. An `x-tenant-id` header no longer selects a tenant (it is read only on `POST /v1/auth/login`); the tenant comes from the credential. The shared `WISDUM_API_KEY` webhook key is removed in favour of scoped API keys, and keys created earlier must be revoked and re-issued because they could never authenticate.
- **Breaking:** users created before this release have no role and receive `403` until given one (`tools/grant-system-role`). Tokens issued by sign-up now carry the owner role.
- `JWT_SECRET` must be at least 32 characters and not a known default or placeholder. It is required in production; in development an unset secret becomes a random per-process one. `NODE_ENV=production` now counts as production. `docker-compose.prod.yml` requires `JWT_SECRET` and `POSTGRES_PASSWORD` and sets `WISDUM_ENV`; `.env.production.example` no longer contains a usable secret.
- `POST /v1/onboarding/setup` validates its input and, after the first tenant, is closed unless `WISDUM_ALLOW_SIGNUP=true`. `createdBy` (workspaces) and `ownerId` (conversations) are optional and must match the caller.
- Read-model `findById` ports take a tenant; `AttachWorkspace`, `CreateWorkspace`, and `AddWorkspaceMember` check the referenced organization, workspace, or user is in the caller's tenant.
- `GET /v1/published/:id` is an explicit public route (the web app has a public page for it).
- `docs/api/*` examples use bearer tokens; `docs/api/identity.md` rewritten to match the real endpoints.
- ESLint resolves its 112 outstanding errors: unused imports and variables removed, `any` replaced with real types, type-only imports marked. `no-console` is now allowed in `packages/cli` (terminal output is its interface) and for `console.warn` and `console.error` in `apps/web/src` (browser code has no log transport).
- `QueueProcessor` logs job failures through `@wisdum/logger` (accepting an injected `Logger`) instead of `console`; `@wisdum/platform-jobs` now depends on `@wisdum/logger`.
- `search-routes.ts` and `core-module.ts` use the real `VectorStore` and `EmbeddingProvider` types instead of `any` or ad-hoc shapes.

### Fixed

- **The "AI provider is not working" notice clears by itself after a temporary failure** ([ADR 0019](docs/adr/0019-verify-the-ai-provider-and-size-output-for-thinking-models.md)): the app was started while Gemini's free daily quota was used up, and the red notice stayed after the quota reset until the API was restarted, because a failed start-up check was never run again. A failure that clears by itself (a rate limit or used-up quota, an overloaded provider, no connection) is now checked again after 1, 2, 5 and 10 minutes, then every 15 minutes, until the provider answers; the notice says when the next check is, and the page keeps looking. `GET /v1/system/capabilities` adds `temporary` and `recheckAt` to a failed check. A rejected key or a missing or retired model is still reported once and needs a restart after the fix.
- **Found in a browser test on Gemini's free tier** (14 December 2026):
  - **Discovery could not suggest the newer formats.** The list of formats in its prompt was typed out by hand and missed `x_thread`, `quora_answer`, `medium_article` and `short_video`. It now comes from the domain's own list, and the prompt says a single finding suits a short format.
  - **The draft preview left out the newer formats' fields.** A short video's box was empty, and a Medium article showed its title but not its subtitle or tags. The preview now reads tags written as a list, shows `youtube_title` and `subtitle`, and shows any other field under its own name.
  - **Short video scripts read out directions.** The prompt asked the main beat to name "the chart, number or screen to show", and the model wrote "On screen:" into a spoken line; the opening line ran to 12 words against a limit of 6. What to show now goes only in the on-screen text, spoken lines carry no labels, and the model is told to count each beat's words. The live check fails on a labelled line and reports the opening line's length.
  - **A slow provider was reported as broken.** When the start-up check got no answer in 30 seconds, every page said "The AI provider is not working… Creating content will fail", while drafts were written without error. A timeout is now `slow`, shown as an amber notice, the API asks once more with five minutes to answer, and the page looks again every 30 seconds so the notice clears ([ADR 0019](docs/adr/0019-verify-the-ai-provider-and-size-output-for-thinking-models.md)).
- **Gemini has no built-in model.** The default (`gemini-2.5-flash`) is scheduled for shutdown on 16 October 2026. Set `REASONING_LLM_MODEL`; the start-up check lists the models the key can use if it is missing or wrong. The Gemini key is now sent in a header rather than the URL, and a bad key (an HTTP 400) is recognised.
- OpenAI's o-series and GPT-5 models rejected `max_tokens`; they now get `max_completion_tokens`.
- Output budgets allow for models that think before answering (thinking tokens count toward the limit): 16,000 tokens for drafts and 4,096 otherwise, up from 4,096 and 1,500. A draft the model cut off at its limit now ends with a visible notice.
- **PDF upload returned a 500 for every file.** The route used the version 1 `pdf-parse` API; version 2 is installed. It now reads PDFs, and says so when a PDF is corrupt, password-protected or a scan with no text. Web pages keep their article text and drop navigation and footers.
- **Saving a LinkedIn, YouTube or podcast draft discarded its text.** The editor rebuilt the body from guessed "slides" and "script" fields with placeholder headers. Save now sends exactly what is in the editor, for every format.
- **"Publish" no longer claims to post where it cannot.** The LinkedIn and X providers returned a fabricated URL and the draft was recorded as published; blog posts always failed against a placeholder Ghost key. Only the hosted page, and Dev.to, Ghost or Substack when configured, are offered, and the hosted page links to the shareable web page rather than the API.
- **Published content no longer shows invented numbers** (likes, comments, shares, CTR, read time and conversions were computed from the view count). Only the view count is shown.
- Sign-up said "ask an administrator" to someone running their own instance whose database already held a tenant; the message now says how to open it once.
- A Fastify client error (for example a JSON request with no body) returned `500`; it now returns its `4xx`.
- **Ingestion no longer changes or invents source text.** Prose with a comma on its first line was rewritten as a "Parsed Dataset Table"; a YouTube link became a hard-coded fake transcript; a link that failed to load became a made-up article; a page that loaded was cut to 1,000 characters. Content is now stored as given, links are fetched in full, and anything unreadable is rejected with what to do instead. Fetching refuses private and local addresses.
- The web-scraper and YouTube connectors and the Gemini and Ollama providers returned made-up text as a successful result when they failed. They now fail with the reason. The scraper no longer includes the page title in the body, and YouTube captions carry real timestamps.
- The Knowledge page showed "Text Chunked / Vector Embedded / Knowledge Graph Linked" for every asset. Removed. Each asset now links to its detail page.
- `configuration_error` maps to `503` rather than `500`.
- **Security:** removed the hard-coded bearer tokens (`dev-token`, `dev-session-token`, `mock-jwt-token`), the public signing secrets (`dev-secret-change-me` and the one in `docker-compose.prod.yml`), the default webhook key (`dev-webhook-key`), and the default production database password.
- **Security:** a user of one tenant could read, change, or delete another tenant's knowledge, documents, organizations, workspaces, plugins, search indexes, conversations, opportunities, and users, by id; every id-based handler now treats another tenant's resource as not found.
- **Security:** most routes trusted a caller-supplied `x-tenant-id` header and needed no credential.
- `POST /v1/conversations/:id/turns` returned `500` for a missing conversation; it now returns `404`.
- `GET` and `POST /v1/agents/tasks` are served again. The `registerAgentRoutes` call was dropped from `server.ts` in `8a89aa0`, so the documented endpoints returned 404.
- `npm test` no longer overwrites a developer's `.wisdumrc.json` or leaves `.temp-test-plugins-*` directories in the repository root; `.wisdumrc.json` is now gitignored.
- `ExecuteAgentTaskHandler` falls back to a default message when a thrown error has an empty message.
