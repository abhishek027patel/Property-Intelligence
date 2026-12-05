-- Property Intelligence modular monolith — initial schema.
-- One PostgreSQL schema per module (SSOT 51: logical ownership in one cluster). Modules never read
-- another module's tables. Aggregates are stored as versioned JSONB documents for the MVP; promote
-- hot fields to columns when queries need them (SSOT 64).

create schema if not exists platform;
create schema if not exists property;
create schema if not exists inspection;
create schema if not exists operations;
create schema if not exists reports;
create schema if not exists evidence;
create schema if not exists intelligence;

create table if not exists platform.schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);

-- Transactional outbox (SSOT 50, A.30)
create table if not exists platform.outbox (
  id bigserial primary key,
  event_id uuid not null unique,
  event_type text not null,
  aggregate_id text not null,
  event jsonb not null,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index if not exists outbox_pending_idx on platform.outbox (id) where delivered_at is null;

create table if not exists property.properties (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists properties_source_idx on property.properties ((lower(data->>'source')));

create table if not exists reports.workspaces (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);

create table if not exists inspection.jobs (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create table if not exists inspection.drafts (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);

create table if not exists operations.jobs (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists ops_jobs_status_idx on operations.jobs ((data->>'status'));

create table if not exists evidence.items (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);

-- AI request log (SSOT 26): model, tokens, cost, latency per request. No prompts with personal data.
create table if not exists intelligence.ai_requests (
  id bigserial primary key,
  feature text not null,
  provider text,
  model text,
  prompt_version text,
  input_tokens int,
  output_tokens int,
  latency_ms int,
  status text not null,
  property_id text,
  created_at timestamptz not null default now()
);
