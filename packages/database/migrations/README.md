# migrations/

Versioned, sequential schema migrations. Every migration is reversible: each
`NNNN_description.up.sql` has a matching `NNNN_description.down.sql`, and the
down script is tested before merge (see CLAUDE.md).

Migrations never assign primary keys or timestamps by default — identifiers
come from the application's `IdGenerator` and timestamps from its `Clock`
(ADR 0007: the domain generates neither).

| Migration | Tables |
| --- | --- |
| `0001_create_tenants` | `tenants` |
| `0002_create_organizations` | `organizations`, `organization_policies`, `organization_workspaces` |
| `0003_create_workspaces` | `workspaces`, `workspace_members`, `workspace_settings`, `workspace_feature_flags` |
| `0004_create_users` | `users` |
| `0005_create_knowledge` | `knowledge`, `knowledge_labels`, `knowledge_content_references` |
| `0006_create_documents` | `documents` |
| `0007_create_plugins` | `plugins` |
| `0008_create_conversations` | `conversations`, `conversation_messages`, `conversation_message_tool_calls` |
| `0009_create_prompt_templates` | `prompt_templates` |
| `0010_create_search_indexes` | `search_indexes`, `search_index_documents` |
| `0011_create_roles` | `roles` |
| `0012_create_permissions` | `permissions` |
| `0013_create_api_keys` | `api_keys` |
| `0014_create_service_accounts` | `service_accounts` |
| `0015_create_ai_providers` | `ai_providers` |
| `0016_create_ai_models` | `ai_models` |
| `0017_create_search_provider_documents` | `search_provider_documents` |
| `0018_create_concepts` | `concepts` |
| `0019_create_concept_mentions` | `concept_mentions` |
| `0020_create_concept_relationships` | `concept_relationships` |
| `0021_create_insights` | `insights` |
| `0022_create_opportunities` | `opportunities` |
| `0023_create_content_drafts` | `content_drafts` |
| `0024_create_published_content` | `published_content` |
| `0025_add_published_content_provider` | `published_content` (adds the provider columns) |
| `0026_add_vector_store` | `vector_records` |
| `0027_create_agent_tasks` | `agent_tasks` |
| `0028_create_voice_profiles` | `voice_profiles`, `voice_samples` |
| `0029_add_content_draft_generated_body` | `content_drafts` (adds `generated_body`) |
