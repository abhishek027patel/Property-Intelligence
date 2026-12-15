-- Owner entries in the Property Passport (SSOT 12): repairs, renovations, maintenance and warranties the owner adds.
create schema if not exists passport;
create table if not exists passport.entries (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists passport_entries_property_idx on passport.entries ((data->>'propertyId'));
