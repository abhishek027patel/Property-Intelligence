-- Mistakes reported in an approved report, the copy QA corrects, and what was published after a correction. The approved
-- report (current) is never edited in place.
alter table reports
  add column corrections jsonb not null default '[]',
  add column correction_waiting boolean not null default false,
  add column last_correction_at text,
  add column revision jsonb,
  add column corrected jsonb not null default '[]';
create index reports_correction_waiting on reports (job_id) where correction_waiting;
create index reports_last_correction on reports (last_correction_at desc) where last_correction_at is not null;
