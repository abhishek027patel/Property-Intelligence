-- Repeated requests (SSOT 100), shared by every copy of the API: the first request claims its key before it does
-- anything, and its answer is kept for a day. The key is stored as a hash and the answer is encrypted with the key that
-- only the caller has, so this table shows neither.
create table if not exists platform.idempotency_keys (
  key_hash text primary key,
  claimed_until timestamptz not null,
  status integer,
  answer bytea,
  expires_at timestamptz not null
);
create index if not exists idempotency_keys_expires_idx on platform.idempotency_keys (expires_at);
