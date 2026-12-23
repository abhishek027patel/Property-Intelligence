-- Photo-quality images of designs (studio-3d-plan phase 5): the queue, the view and where the file is. The files live in
-- object storage. Cleared when the owner deletes the image, the design or their account.
create table if not exists design.renders (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists design_renders_data_gin on design.renders using gin (data jsonb_path_ops);
