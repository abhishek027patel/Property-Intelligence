-- Read models owned by property-service (SSOT A.36): the customer workspace, and a copy of each job's customer-visible
-- status kept from inspection-service events (no service calls another in a chain, SSOT 48).
create table workspaces (
  property_id text primary key,
  body jsonb not null,
  is_sample boolean not null default false,
  updated_at timestamptz not null
);

create table job_view (
  job_id text primary key,
  property_id text not null,
  product text not null,
  price_inr int not null,
  status text not null,
  payment text not null,
  requested_at timestamptz not null,
  scheduled_at timestamptz,
  updated_at timestamptz not null
);
create index job_view_property_idx on job_view (property_id);

create index properties_created_by_idx on properties (created_by, created_at desc);
