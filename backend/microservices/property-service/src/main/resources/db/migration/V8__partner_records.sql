-- Which quote requests and vendor projects belong to a property, copied from document-service events: staff see how many
-- come along when two records of the same home are merged.
create table partner_view (
  id text primary key,
  kind text not null,
  property_id text not null
);
create index partner_view_property on partner_view (property_id);
