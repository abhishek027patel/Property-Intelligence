-- The buyer's purchase figures for the decision view (SSOT 11, 15, 16): one set per property. Personal financial data:
-- never in events or the audit log, exported and erased with the account.
create table purchase_figures (
  property_id text primary key references properties(id),
  owner_id text not null,
  status text not null,
  inputs jsonb,
  updated_at text not null,
  version bigint not null default 0
);
create index purchase_figures_owner on purchase_figures (owner_id);
