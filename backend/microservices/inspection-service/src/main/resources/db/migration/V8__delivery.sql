-- From evidence.events (EvidenceStored): the stored photos of each job, to link them to findings when the report is delivered.
create table evidence_view (
  id text primary key,
  job_id text not null,
  checklist_item_id text not null,
  file_name text not null,
  stored_at text not null,
  created_by text not null
);
create index evidence_view_job_idx on evidence_view (job_id, stored_at);

-- The workspace shows the property type (PropertyCreated carries it).
alter table property_view add column type text not null default '';
