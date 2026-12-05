create table properties (
  id text primary key,
  title text not null,
  type text not null,
  location text not null,
  source text not null,
  source_mode text not null,
  intent text not null,
  bedrooms text,
  area text,
  created_by text not null,
  created_at timestamptz not null,
  consent_accepted_at timestamptz not null,
  version bigint not null default 0
);
create index properties_source_lower_idx on properties (lower(source));

create table outbox (
  id bigserial primary key,
  event_id uuid not null unique,
  event_type text not null,
  aggregate_id text not null,
  payload text not null,
  created_at timestamptz not null,
  published_at timestamptz
);
create index outbox_unpublished_idx on outbox (id) where published_at is null;
