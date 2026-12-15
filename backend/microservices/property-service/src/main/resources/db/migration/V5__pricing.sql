-- Dynamic pricing (SSOT 140.4 Admin): what each booking was quoted, and the feature switches this service applies
-- (online payment) from SettingsChanged.
alter table job_view add column list_price_inr int;
alter table job_view add column discount_inr int not null default 0;
alter table job_view add column offer_label text;

create table feature_view (
  name text primary key,
  enabled boolean not null
);
