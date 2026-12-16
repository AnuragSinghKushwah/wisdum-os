-- Author voice profiles (ADR 0024): one per author per tenant. The guide goes
-- into every draft prompt; answers and samples are what it is built from.
CREATE TABLE voice_profiles (
    id                     uuid PRIMARY KEY,
    tenant_id              uuid NOT NULL REFERENCES tenants (id),
    user_id                uuid NOT NULL,
    status                 text NOT NULL,
    onboarding_version     integer NOT NULL,
    answers                jsonb NOT NULL DEFAULT '{}'::jsonb,
    guide                  text,
    guide_edited_by_author boolean NOT NULL DEFAULT false,
    guide_built_at         timestamptz,
    created_at             timestamptz NOT NULL,
    updated_at             timestamptz NOT NULL,
    UNIQUE (tenant_id, user_id)
);

-- Writing samples: onboarding answers, past posts, and later edit pairs.
-- position keeps the profile's own order; two samples can share a timestamp.
CREATE TABLE voice_samples (
    id                uuid PRIMARY KEY,
    voice_profile_id  uuid NOT NULL REFERENCES voice_profiles (id) ON DELETE CASCADE,
    position          integer NOT NULL,
    kind              text NOT NULL,
    platform          text,
    prompt_id         text,
    text              text NOT NULL,
    created_at        timestamptz NOT NULL
);

CREATE INDEX voice_samples_voice_profile_id_idx ON voice_samples (voice_profile_id);
