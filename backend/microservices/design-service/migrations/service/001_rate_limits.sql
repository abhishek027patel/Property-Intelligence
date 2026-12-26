-- The daily allowance of AI changes, counted by every copy of the service together (backend/monolith/src/http/rate-limit-store.ts;
-- in the monolith this table is in the platform database). Unlogged: after a crash the counters start again at zero.
create schema if not exists platform;
create unlogged table if not exists platform.rate_limits (
  key text not null,
  window_start bigint not null,
  count integer not null,
  primary key (key, window_start)
);
create index if not exists rate_limits_window_idx on platform.rate_limits (window_start);
