-- Photos kept with a design (SSOT 137.13, 59): purpose, the agreement and where the file is. The files live in object
-- storage. Cleared when the owner deletes the photo, the design or their account.
create table if not exists design.images (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists design_images_data_gin on design.images using gin (data jsonb_path_ops);
