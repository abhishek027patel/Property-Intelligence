-- Inspector profiles (SSOT 140.4, 140.8). Lists are stored as JSONB with the profile.
create table inspectors (
  id text primary key,
  name text not null,
  cities jsonb not null default '[]',
  qualifications jsonb not null default '[]',
  active boolean not null default true,
  user_id text unique,
  unavailable jsonb not null default '[]',
  daily_capacity int not null check (daily_capacity between 1 and 6),
  version bigint not null default 0
);

-- SAMPLE data (fictional), the same inspectors as the monolith's sample-operations.json.
insert into inspectors (id, name, cities, qualifications, daily_capacity) values
('INS-01', 'Sample Inspector A', '["Indore"]', '["Sample data"]', 2),
('INS-02', 'Sample Inspector B', '["Indore"]', '["Sample data"]', 2),
('INS-03', 'Sample Inspector C', '["Pune"]', '["Sample data"]', 2);
