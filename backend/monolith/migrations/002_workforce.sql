-- Workforce W1 (SSOT 140.8): reports, payments, inspectors, platform audit log.

create schema if not exists payments;
create schema if not exists inspectors;

create table if not exists reports.drafts (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);

create table if not exists payments.records (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists payments_job_idx on payments.records ((data->>'jobId'));

create table if not exists inspectors.profiles (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);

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
