-- What the monolith keeps on a job since December 2026: why an inspection went back to the inspector, and money that does
-- not fit the booking. Videos among the evidence are shown as videos.
alter table jobs add column returned jsonb;
alter table jobs add column payment_review jsonb;
alter table evidence_view add column content_type text;

-- V2 and V4 put sample jobs and inspectors into every database, also a real one. The untouched ones go; a sample that
-- someone has worked on stays.
delete from jobs where id in ('JOB-2045', 'JOB-2044', 'JOB-2041') and version = 0 and customer_name like 'Sample Buyer %';
delete from inspectors i where id in ('INS-01', 'INS-02', 'INS-03') and version = 0 and user_id is null and qualifications = '["Sample data"]'
  and not exists (select 1 from jobs j where j.inspector_id = i.id);
