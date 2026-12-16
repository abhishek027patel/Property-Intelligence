-- operations database. Operations: bookings and jobs, inspectors, support cases and payments.
-- One database per business area (ADR-005, SSOT 51). Aggregates are versioned JSONB documents for the MVP; promote hot
-- fields to columns when queries need them (SSOT 64). GIN indexes serve the filtered reads (store.find).
-- Replaces the single-database migrations 001-009 (16 Dec 2026); every statement is idempotent, so a database
-- that already ran those only records this file.

create schema if not exists operations;
create schema if not exists inspectors;
create schema if not exists support;
create schema if not exists payments;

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

create table if not exists operations.jobs (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists ops_jobs_status_idx on operations.jobs ((data->>'status'));
create index if not exists operations_jobs_data_gin on operations.jobs using gin (data jsonb_path_ops);

create table if not exists inspectors.profiles (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists inspectors_profiles_data_gin on inspectors.profiles using gin (data jsonb_path_ops);

create table if not exists support.cases (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists cases_customer_idx on support.cases ((data->>'customerId'));
create index if not exists cases_status_idx on support.cases ((data->>'status'));
create index if not exists support_cases_data_gin on support.cases using gin (data jsonb_path_ops);

create table if not exists payments.records (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists payments_job_idx on payments.records ((data->>'jobId'));
create index if not exists payments_records_data_gin on payments.records using gin (data jsonb_path_ops);
