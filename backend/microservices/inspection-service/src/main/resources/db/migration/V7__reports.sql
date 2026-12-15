-- Report authoring (SSOT 140.4, 140.8): the current draft and every saved version (the last 100), per job.
create table reports (
  job_id text primary key,
  current jsonb not null,
  versions jsonb not null,
  record_version bigint not null default 0
);
