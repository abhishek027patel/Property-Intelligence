-- Booking (SSOT 33, 84): who booked, how to reach them, and local copies of what booking needs from other services.
alter table jobs add column customer_id text;
alter table jobs add column customer_email text;
alter table jobs add column customer_phone text;
alter table jobs add column whatsapp_opt_in boolean not null default false;
alter table jobs add column access_contact text not null default '';
create index jobs_property_idx on jobs (property_id);

-- From property.events (PropertyCreated): bookings are owner only, and the inspector needs the address.
create table property_view (
  id text primary key,
  title text not null,
  location text not null,
  address text not null,
  created_by text not null,
  updated_at timestamptz not null
);

-- From backoffice.events: the current policy versions and products (SettingsChanged), each customer's acceptance (ConsentRecorded).
create table policy_view (
  id int primary key check (id = 1),
  terms_version text not null,
  privacy_notice_version text not null
);
create table product_view (
  name text primary key,
  price_inr int not null,
  available boolean not null
);
create table consent_view (
  customer_id text primary key,
  granted boolean not null,
  terms_version text not null,
  privacy_notice_version text not null,
  updated_at timestamptz not null
);
