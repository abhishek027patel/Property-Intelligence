-- One record per property, and per offer with a limited number of uses, saved together with each booking: its version is
-- what keeps two bookings at the same moment from both going through. Nothing reads the content; it can be emptied.
create table if not exists operations.booking_slots (
  id text primary key, version int not null, data jsonb not null, updated_at timestamptz not null
);
