-- The same two tables as the monolith's privacy/003_accounts.sql, and the entries for the audit log that the gateway has yet to take.
create schema if not exists account;
create table if not exists account.accounts (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists account_accounts_data_gin on account.accounts using gin (data jsonb_path_ops);

create table if not exists account.archive (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists account_archive_data_gin on account.archive using gin (data jsonb_path_ops);

create table if not exists account.audit (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists account_audit_data_gin on account.audit using gin (data jsonb_path_ops);
