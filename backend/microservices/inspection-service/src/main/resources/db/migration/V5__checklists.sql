-- Versioned checklists with the Property Condition Taxonomy (SSOT 23, 140.4). The version is stored as the API returns it.
create table checklists (
  id text primary key,
  family text not null,
  status text not null,
  body jsonb not null,
  record_version bigint not null default 0
);
create index checklists_family_idx on checklists (family, status);
