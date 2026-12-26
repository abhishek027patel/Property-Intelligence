-- Accounts nobody uses, and what is kept of deleted customers (packages/domain/src/accounts.ts). New tables only: the
-- previous version of the API runs on this database unchanged. To go back: drop both tables, but export the archive first,
-- because it holds records that the law asks for.
create table if not exists privacy.accounts (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists privacy_accounts_data_gin on privacy.accounts using gin (data jsonb_path_ops);

create table if not exists privacy.archive (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists privacy_archive_data_gin on privacy.archive using gin (data jsonb_path_ops);
