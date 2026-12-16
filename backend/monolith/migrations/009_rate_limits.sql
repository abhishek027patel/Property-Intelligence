-- Request-limit counters shared by every copy of the API (enterprise readiness, 16 Dec 2026). Unlogged: counting does
-- not write the transaction log and the table is not replicated; after a database crash the counters start again
-- at zero, which only means a short window without limits being carried over.
create unlogged table if not exists platform.rate_limits (
  key text not null,
  window_start bigint not null,
  count integer not null,
  primary key (key, window_start)
);
create index if not exists rate_limits_window_idx on platform.rate_limits (window_start);
