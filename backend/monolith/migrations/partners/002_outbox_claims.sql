-- Each event is delivered by one copy of the API: a copy claims it for a few minutes before it sends anything.
-- An event that keeps failing is set aside (failed_at) so that it does not hold back the others; how to send it again
-- is in docs/operations/events.md. Only adds columns, so the previous version of the API still runs on this table.
alter table platform.outbox add column if not exists claimed_until timestamptz;
alter table platform.outbox add column if not exists attempts integer not null default 0;
alter table platform.outbox add column if not exists handled text[] not null default '{}';
alter table platform.outbox add column if not exists failed_at timestamptz;
alter table platform.outbox add column if not exists last_error text;
