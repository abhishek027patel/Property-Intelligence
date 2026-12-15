-- Cost library (SSOT 14): unit rates report editors use to estimate findings. Items are retired, never deleted.
create schema if not exists costs;
create table if not exists costs.library (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
