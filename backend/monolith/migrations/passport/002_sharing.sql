-- Passport sharing and correction requests (SSOT 12, 59, 130.11).
-- shares: one row per link; the link's secret is stored only as a SHA-256 hash. corrections: owner requests and
-- the staff decision. Both are exported with the owner's data and erased or anonymised on account deletion.
create table if not exists passport.shares (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists passport_shares_data_gin on passport.shares using gin (data jsonb_path_ops);
create table if not exists passport.corrections (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists passport_corrections_data_gin on passport.corrections using gin (data jsonb_path_ops);
