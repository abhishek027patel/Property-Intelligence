-- Filtered reads (enterprise readiness, 16 Dec 2026): request paths ask for matching rows (data @> '{"customerId": …}')
-- instead of reading whole tables. One GIN index per aggregate table serves every equality filter on the document.
-- On a large live table, create these with CREATE INDEX CONCURRENTLY by hand before deploying (migrations run in a transaction).
create index if not exists property_properties_data_gin on property.properties using gin (data jsonb_path_ops);
create index if not exists reports_workspaces_data_gin on reports.workspaces using gin (data jsonb_path_ops);
create index if not exists inspection_jobs_data_gin on inspection.jobs using gin (data jsonb_path_ops);
create index if not exists inspection_drafts_data_gin on inspection.drafts using gin (data jsonb_path_ops);
create index if not exists operations_jobs_data_gin on operations.jobs using gin (data jsonb_path_ops);
create index if not exists evidence_items_data_gin on evidence.items using gin (data jsonb_path_ops);
create index if not exists reports_drafts_data_gin on reports.drafts using gin (data jsonb_path_ops);
create index if not exists payments_records_data_gin on payments.records using gin (data jsonb_path_ops);
create index if not exists inspectors_profiles_data_gin on inspectors.profiles using gin (data jsonb_path_ops);
create index if not exists support_cases_data_gin on support.cases using gin (data jsonb_path_ops);
create index if not exists documents_items_data_gin on documents.items using gin (data jsonb_path_ops);
create index if not exists inspection_checklists_data_gin on inspection.checklists using gin (data jsonb_path_ops);
create index if not exists platform_settings_data_gin on platform.settings using gin (data jsonb_path_ops);
create index if not exists costs_library_data_gin on costs.library using gin (data jsonb_path_ops);
create index if not exists passport_entries_data_gin on passport.entries using gin (data jsonb_path_ops);
create index if not exists privacy_consents_data_gin on privacy.consents using gin (data jsonb_path_ops);
create index if not exists privacy_deletion_requests_data_gin on privacy.deletion_requests using gin (data jsonb_path_ops);
