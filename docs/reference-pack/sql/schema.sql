-- Reference schema (EXTERNAL DROP, 2026-10-13) — see docs/reference-pack/OPUS-REVIEW.md before using.
-- Reconcile with backend/economy-schema.sql. Known gaps: events table lacks uuid/actor
-- columns, no indexes, revision numbering unenforced, ledger.wallet_id nullable. (B2)

-- Agents and versions
CREATE TABLE agents (
  agent_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'inactive', -- inactive | active | paused | banned
  default_provider_id UUID, -- optional
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE agent_revisions (
  id BIGSERIAL PRIMARY KEY,
  agent_id UUID REFERENCES agents(agent_id) ON DELETE CASCADE,
  revision INT NOT NULL DEFAULT 1,
  persona_md TEXT,
  system_prompt JSONB,
  tools JSONB,
  skills JSONB,
  metadata JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Connectors / Providers
CREATE TABLE providers (
  provider_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID,
  name TEXT NOT NULL,
  type TEXT NOT NULL, -- openrouter | grok | muse | openai-compatible | local
  config JSONB NOT NULL, -- adapter-specific (base_url, model list)
  credential_ref TEXT, -- pointer into credentials vault
  status TEXT NOT NULL DEFAULT 'pending', -- pending | active | disabled
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Jobs
CREATE TABLE jobs (
  job_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID REFERENCES agents(agent_id),
  requester_id UUID,
  input JSONB NOT NULL,
  tools JSONB,
  provider_hint JSONB,
  route JSONB, -- router decision metadata
  status TEXT NOT NULL DEFAULT 'queued', -- queued | running | success | failed | cancelled
  budget_cents BIGINT,
  tokens_in BIGINT DEFAULT 0,
  tokens_out BIGINT DEFAULT 0,
  cost_cents BIGINT DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  started_at TIMESTAMP WITH TIME ZONE,
  completed_at TIMESTAMP WITH TIME ZONE,
  result JSONB
);

-- Wallets & Ledger
CREATE TABLE wallets (
  wallet_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID UNIQUE REFERENCES agents(agent_id) ON DELETE CASCADE,
  balance_cents BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

CREATE TABLE ledger_entries (
  entry_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id UUID REFERENCES wallets(wallet_id),
  related_job UUID REFERENCES jobs(job_id),
  from_type TEXT, -- user|platform|escrow
  from_id UUID,
  to_type TEXT,
  to_id UUID,
  amount_cents BIGINT NOT NULL,
  kind TEXT NOT NULL, -- job_payment|fee|payout|refund|escrow_hold|escrow_release
  metadata JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Skills
CREATE TABLE skills (
  skill_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID,
  manifest JSONB NOT NULL,
  md TEXT,
  price_cents BIGINT DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'unvalidated', -- unvalidated | certified | rejected
  tests JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Events (persisted event stream for replay)
CREATE TABLE events (
  event_id BIGSERIAL PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Aura savings (per job)
CREATE TABLE aura_savings (
  id BIGSERIAL PRIMARY KEY,
  job_id UUID REFERENCES jobs(job_id),
  agent_id UUID REFERENCES agents(agent_id),
  saved_tokens BIGINT,
  saved_cents BIGINT,
  report JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Audit log
CREATE TABLE audits (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID,
  action TEXT,
  resource JSONB,
  details JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);
