-- Phones and tablets people sign in on with the mobile apps (SSOT 141.5): app, version, notification token.
-- Removing one stops its notifications and signs that app out at its next check-in.
create table if not exists platform.devices (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists platform_devices_data_gin on platform.devices using gin (data jsonb_path_ops);
