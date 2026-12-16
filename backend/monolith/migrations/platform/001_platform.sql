-- platform database. Platform: settings, the audit log, the AI request log and shared request-limit counters.
-- One database per business area (ADR-005, SSOT 51). Aggregates are versioned JSONB documents for the MVP; promote hot
-- fields to columns when queries need them (SSOT 64). GIN indexes serve the filtered reads (store.find).
-- Replaces the single-database migrations 001-009 (16 Dec 2026); every statement is idempotent, so a database
-- that already ran those only records this file.

create schema if not exists platform;
create schema if not exists intelligence;

-- Transactional outbox (SSOT 50, A.30): this database's events, written in the same transaction as its records.
create schema if not exists platform;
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

create table if not exists platform.settings (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists platform_settings_data_gin on platform.settings using gin (data jsonb_path_ops);

-- Append-only: the application never updates or deletes rows. Grant only INSERT/SELECT to the app role in production.
create table if not exists platform.audit_log (
  id uuid primary key,
  at timestamptz not null,
  actor_id text not null,
  actor_name text not null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  before jsonb,
  after jsonb,
  correlation_id text
);
create index if not exists audit_at_idx on platform.audit_log (at desc);
create index if not exists audit_entity_idx on platform.audit_log (entity_type, entity_id);
create index if not exists audit_actor_idx on platform.audit_log (actor_id);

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
create index if not exists ai_requests_created_idx on intelligence.ai_requests (created_at desc);

-- Request-limit counters shared by every copy of the API. Unlogged: counting does not write the transaction log;
-- after a database crash the counters start again at zero.
create unlogged table if not exists platform.rate_limits (
  key text not null,
  window_start bigint not null,
  count integer not null,
  primary key (key, window_start)
);
create index if not exists rate_limits_window_idx on platform.rate_limits (window_start);
