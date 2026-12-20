-- design database. Design Studio (SSOT 137): designs and every saved version. Floor plans of real homes are
-- security-sensitive (SSOT 137.13, 59): plan data lives only here, never in events or the audit log, and is cleared
-- when the owner deletes a design or their account. Its own database and login (ADR-005).

create schema if not exists design;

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

create table if not exists design.designs (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists design_designs_data_gin on design.designs using gin (data jsonb_path_ops);

create table if not exists design.versions (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists design_versions_data_gin on design.versions using gin (data jsonb_path_ops);
