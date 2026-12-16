-- partners database. Vendors (SSOT 37, A.22): profiles and checks, quote requests, quotes, projects with milestones,
-- invoices, completion evidence and warranties, and the files vendors upload. Its own database and login (ADR-005).

create schema if not exists partners;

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

create table if not exists partners.vendors (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists partners_vendors_data_gin on partners.vendors using gin (data jsonb_path_ops);

create table if not exists partners.quote_requests (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists partners_quote_requests_data_gin on partners.quote_requests using gin (data jsonb_path_ops);

create table if not exists partners.quotes (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists partners_quotes_data_gin on partners.quotes using gin (data jsonb_path_ops);

create table if not exists partners.projects (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists partners_projects_data_gin on partners.projects using gin (data jsonb_path_ops);

create table if not exists partners.files (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists partners_files_data_gin on partners.files using gin (data jsonb_path_ops);
create index if not exists vendors_user_idx on partners.vendors ((data->>'userId'));
