-- documents database. Documents and their review (SSOT 51: Document DB).
-- One database per business area (ADR-005, SSOT 51). Aggregates are versioned JSONB documents for the MVP; promote hot
-- fields to columns when queries need them (SSOT 64). GIN indexes serve the filtered reads (store.find).
-- Replaces the single-database migrations 001-009 (16 Dec 2026); every statement is idempotent, so a database
-- that already ran those only records this file.

create schema if not exists documents;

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

create table if not exists documents.items (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists documents_property_idx on documents.items ((data->>'propertyId'));
create index if not exists documents_status_idx on documents.items ((data->>'status'));
create index if not exists documents_items_data_gin on documents.items using gin (data jsonb_path_ops);
