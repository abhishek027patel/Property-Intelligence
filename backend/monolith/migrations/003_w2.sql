-- Workforce W2 (SSOT 140.5): support & disputes, documents queue, checklist versions.

create schema if not exists support;
create schema if not exists documents;

create table if not exists support.cases (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists cases_customer_idx on support.cases ((data->>'customerId'));
create index if not exists cases_status_idx on support.cases ((data->>'status'));

create table if not exists documents.items (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists documents_property_idx on documents.items ((data->>'propertyId'));
create index if not exists documents_status_idx on documents.items ((data->>'status'));

create table if not exists inspection.checklists (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
