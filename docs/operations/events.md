# Events and messages that did not go out

Every change writes an event in the same database transaction (`platform.outbox`, one table per business area). Each copy of the API looks for events once a second and claims them first, so one copy sends each message.

- **Failed:** tried again after 10 seconds, then with growing waits of up to an hour, 12 times in about three hours. Handlers that already did their part are remembered (`handled`) and not run again.
- **Delivered:** the record is kept for 90 days, then deleted (once an hour, up to 5,000 per area).
- **`ChangeSaved`:** written with the first change of every request and looked at five minutes later. It sends nothing; it adds a plain entry to the audit log when the detailed one is missing.
- **Set aside:** after the 12th failure the event gets `failed_at`, and the alert `EventSetAside` fires. Other events carry on. It is kept until someone deals with it.
- **A copy that stops halfway:** its claim ends after five minutes and another copy takes over. If it stopped between sending a message and noting it, that one message goes out twice.
- **A message the provider certainly did not take** (it answered "too many requests" or "not available", or it is paused by the circuit breaker) goes back to the outbox and is sent later, per channel.
- **A message that may have gone out** (no answer in time, another error) or that was refused is logged (`notification failed`, `push failed`) and not tried again.

## When an outside service is paused

After five failures in a minute (and at least half of the last calls), a service is not called for 30 seconds; then one call tries it (`backend/monolith/src/platform/circuit-breaker.ts`). The Workforce page Integrations shows "Not answering", the log says `service paused`, and the alert `ServicePaused` fires after five minutes. Nothing needs to be restarted: it opens again by itself. Each copy of the API decides for itself.

## Look at what is waiting or set aside

Run in the database of the area (`pi_operations` for bookings and reports):

```sql
select event_type, aggregate_id, attempts, last_error, failed_at
from platform.outbox where delivered_at is null order by id;
```

## Send one again, once the cause is fixed

```sql
update platform.outbox set failed_at = null, claimed_until = null, attempts = 0 where event_id = '…';
```

Check first that the message still makes sense: an inspection reminder from last week does not.

## Undoing the columns and the table

The previous version of the API runs on the new tables as they are, so going back needs only the old version. To remove them as well: drop `claimed_until`, `attempts`, `handled`, `failed_at` and `last_error` from `platform.outbox` in each database, drop `platform.idempotency_keys` in the platform database, and delete the `outbox_claims` and `idempotency` rows from the migrations table.
