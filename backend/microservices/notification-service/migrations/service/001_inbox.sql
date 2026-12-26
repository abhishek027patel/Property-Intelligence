-- The events this service heard, once each, until every message about them went out. The same table as the outbox of the
-- monolith (platform/001 and 003), so its relay delivers from it: retries, and nobody gets a message twice.
create table if not exists platform.outbox (
  id bigserial primary key,
  event_id uuid not null unique,
  event_type text not null,
  aggregate_id text not null,
  event jsonb not null,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  claimed_until timestamptz,
  attempts integer not null default 0,
  handled text[] not null default '{}',
  failed_at timestamptz,
  last_error text
);
create index if not exists outbox_pending_idx on platform.outbox (id) where delivered_at is null;
