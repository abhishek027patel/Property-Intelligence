-- Workforce W3 (SSOT 140.5): platform settings (product prices, AI price table for cost estimates).
create table if not exists platform.settings (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
create index if not exists ai_requests_created_idx on intelligence.ai_requests (created_at desc);
