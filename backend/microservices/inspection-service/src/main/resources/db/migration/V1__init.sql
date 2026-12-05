create table jobs (
  id text primary key,
  property_id text not null,
  property_title text not null,
  city text not null,
  customer_name text not null,
  product text not null,
  price_inr int not null,
  payment text not null,
  status text not null,
  requested_at timestamptz not null,
  scheduled_at timestamptz,
  inspector_id text,
  customer_notes text not null default '',
  internal_notes text not null default '',
  qa jsonb not null default '[]',
  audit jsonb not null default '[]',
  version bigint not null default 0
);
create index jobs_status_idx on jobs (status);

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
