-- Payments and refunds (SSOT 140.4, 140.8), kept beside the job they change so recording one and moving the job's
-- payment status happen in one transaction (as in the monolith).
create table payments (
  id text primary key,
  job_id text not null,
  kind text not null check (kind in ('PAYMENT', 'REFUND')),
  amount_inr int not null check (amount_inr > 0),
  method text not null,
  reference text not null,
  note text not null default '',
  recorded_at timestamptz not null,
  recorded_by text not null
);
create index payments_job_idx on payments (job_id, recorded_at desc);

-- The customer's online payment link (Razorpay), reused until shortly before it expires.
alter table jobs add column payment_link_id text;
alter table jobs add column payment_link_url text;
alter table jobs add column payment_link_expires_at timestamptz;
