-- Privacy (SSOT 59, DPDP Act): consent records (append-only by convention) and account deletion requests.
create schema if not exists privacy;
create table if not exists privacy.consents (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists consents_customer_idx on privacy.consents ((data->>'customerId'));
create table if not exists privacy.deletion_requests (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
