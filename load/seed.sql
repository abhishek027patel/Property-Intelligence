-- Large synthetic data for the load test (never production): :rows properties across :rows/4 customers,
-- one booking per property, and documents for a tenth of them. Run after the API has applied its migrations:
--   psql "$DATABASE_URL" -v rows=100000 -f load/seed.sql                       (one shared database)
--   psql "$DATABASE_URL_PROPERTY" -v rows=100000 -v operations_db="$DATABASE_URL_OPERATIONS" \
--        -v documents_db="$DATABASE_URL_DOCUMENTS" -f load/seed.sql                (a database per area, ADR-005)
-- All names and addresses are synthetic ("Seed …"); nothing here is a real person or property.
\set ON_ERROR_STOP on

begin;
insert into property.properties (id, version, data, updated_at)
select 'PI-SEED-' || lpad(i::text, 7, '0'), 1, jsonb_build_object(
  'id', 'PI-SEED-' || lpad(i::text, 7, '0'),
  'title', '2 BHK Apartment', 'location', (array['Indore','Pune','Bhopal','Nagpur'])[1 + i % 4], 'type', 'Apartment',
  'source', 'Seed flat ' || i || ', Seed Residency, ' || (array['Indore','Pune','Bhopal','Nagpur'])[1 + i % 4],
  'sourceMode', 'address', 'intent', 'Considering purchase', 'bedrooms', '2', 'area', null,
  'createdBy', 'seed-customer-' || (i / 4), 'createdAt', to_char(now() - (i || ' minutes')::interval, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'consentAcceptedAt', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'mergedInto', null
), now()
from generate_series(1, :rows) as i
on conflict (id) do nothing;
commit;
analyze property.properties;
select count(*) as properties from property.properties;

\if :{?operations_db}
\connect :operations_db
\endif
begin;
insert into operations.jobs (id, version, data, updated_at)
select 'JOB-S' || lpad(i::text, 7, '0'), 1, jsonb_build_object(
  'id', 'JOB-S' || lpad(i::text, 7, '0'), 'propertyId', 'PI-SEED-' || lpad(i::text, 7, '0'),
  'propertyTitle', '2 BHK Apartment', 'city', (array['Indore','Pune','Bhopal','Nagpur'])[1 + i % 4],
  'customerName', 'Seed customer ' || (i / 4), 'customerId', 'seed-customer-' || (i / 4),
  'product', 'Property Health Report', 'priceInr', 14999, 'payment', (array['PAID','PENDING','PAID','PAID'])[1 + i % 4],
  'status', (array['DELIVERED','DELIVERED','DELIVERED','REQUESTED','SCHEDULED','CANCELLED','DELIVERED','QA_REVIEW'])[1 + i % 8],
  'requestedAt', to_char(now() - (i || ' minutes')::interval, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'scheduledAt', null,
  'inspectorId', case when i % 8 = 4 then 'INS-0' || (1 + i % 3) else null end,
  'customerNotes', '', 'internalNotes', '', 'qa', '[]'::jsonb, 'audit', '[]'::jsonb
), now()
from generate_series(1, :rows) as i
on conflict (id) do nothing;
commit;
analyze operations.jobs;
select count(*) as jobs from operations.jobs;

\if :{?documents_db}
\connect :documents_db
\endif
begin;
insert into documents.items (id, version, data, updated_at)
select 'DOC-S' || lpad(i::text, 7, '0'), 1, jsonb_build_object(
  'id', 'DOC-S' || lpad(i::text, 7, '0'), 'propertyId', 'PI-SEED-' || lpad(i::text, 7, '0'), 'type', 'SALE_DEED',
  'fileName', 'seed.pdf', 'objectKey', '', 'stored', true, 'status', 'RECEIVED', 'uploadedAt', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
), now()
from generate_series(1, :rows, 10) as i
on conflict (id) do nothing;
commit;
analyze documents.items;
select count(*) as documents from documents.items;
