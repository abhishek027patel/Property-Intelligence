-- The Property Passport (SSOT 12, 59, 130.11): what owners add, the links they share, the corrections they ask for.
-- The body is the record as the API and the data export give it; the columns are what the lists look for.
create table passport_entries (
  id text primary key,
  property_id text not null references properties(id),
  owner_id text not null,
  status text not null,
  body jsonb not null,
  version bigint not null default 0
);
create index passport_entries_property on passport_entries (property_id);
create index passport_entries_owner on passport_entries (owner_id);

create table passport_shares (
  id text primary key,
  property_id text not null references properties(id),
  owner_id text not null,
  status text not null,
  token_hash text not null unique,
  body jsonb not null,
  version bigint not null default 0
);
create index passport_shares_property on passport_shares (property_id);
create index passport_shares_owner on passport_shares (owner_id);

create table passport_corrections (
  id text primary key,
  property_id text not null references properties(id),
  owner_id text not null,
  event_id text not null,
  status text not null,
  body jsonb not null,
  version bigint not null default 0
);
create index passport_corrections_property on passport_corrections (property_id);
create index passport_corrections_owner on passport_corrections (owner_id);
create index passport_corrections_status on passport_corrections (status);
