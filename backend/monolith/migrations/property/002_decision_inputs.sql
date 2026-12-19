-- Purchase figures the buyer enters for the decision engine (SSOT 11, 15, 16): price, stamp duty, loan, comparable
-- sales. One row per property. Personal financial data: exported with the account and erased on deletion.
create table if not exists property.decision_inputs (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists property_decision_inputs_data_gin on property.decision_inputs using gin (data jsonb_path_ops);
