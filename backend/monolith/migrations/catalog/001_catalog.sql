-- catalog database. Product catalogue (studio-3d-plan phase 3): furniture for the Design Studio, with the right to show
-- each one and its proof. No customer data. Its own database and login (ADR-005).

create schema if not exists catalog;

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

create table if not exists catalog.products (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists catalog_products_data_gin on catalog.products using gin (data jsonb_path_ops);
