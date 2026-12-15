-- Dynamic pricing (SSOT 140.4 Admin): this service's copy of the pricing settings from SettingsChanged (products with
-- city prices, offers, cities served, feature switches), and what each booking was quoted.
create table pricing_view (
  id text primary key,
  body jsonb not null
);

alter table jobs add column list_price_inr int;
alter table jobs add column discount_inr int not null default 0;
alter table jobs add column offer_id text;
alter table jobs add column offer_label text;
alter table jobs add column offer_code text;
-- Offers limited to a number of bookings count them (cancelled bookings do not).
create index jobs_offer_idx on jobs (offer_id) where offer_id is not null;
