-- Inspector app (SSOT 34, 71): set at scheduling, the address the inspector visits and the checklist version they use
-- (SSOT 23: a report always matches the checklist used). Drafts are stored as the app sends them.
alter table jobs add column address text;
alter table jobs add column checklist_id text;

create table drafts (
  job_id text primary key,
  body jsonb not null,
  version bigint not null default 0
);

-- SAMPLE data (fictional): the scheduled sample job, as in the monolith's sample-inspection.json.
update jobs set address = 'Sample Residency, Tower B, Flat 702, Vijay Nagar, Indore', checklist_id = 'RES-V0',
  access_contact = 'Seller''s representative · contact shared by operations' where id = 'JOB-2041';
