-- Staff property pages (SSOT 140.4): duplicates merged into the record that is kept, and the customer's name as given at intake.
alter table properties add column merged_into text;
alter table properties add column created_by_name text;

-- Copies for the staff property page, from document-service events (backoffice.events): only what the page shows.
create table document_view (
  id text primary key,
  property_id text not null,
  type text not null,
  status text not null,
  reviewer text,
  updated_at timestamptz not null
);
create index document_view_property_idx on document_view (property_id);

create table case_view (
  id text primary key,
  property_id text not null,
  subject text not null,
  kind text not null,
  status text not null,
  updated_at timestamptz not null
);
create index case_view_property_idx on case_view (property_id);
