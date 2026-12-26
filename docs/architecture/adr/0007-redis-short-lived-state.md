# ADR-007: Redis for short-lived state

Date: 26 Dec 2026. Status: accepted (product owner). Follows the SSOT ("Redis: caching, short-lived state, rate limiting, session-related data where appropriate").

## Context

Sign-in sessions were kept in an encrypted cookie. That needs no server, but signing out could not end a copy of the cookie at once, several copies of a website could not share one token refresh (so a browser had to stay on one copy), and the cookie grew with the tokens. Request counters were in PostgreSQL for the monolith and in each copy's memory for the gateway. Nothing was cached.

## Decision

Redis keeps what ends by itself and can be lost. It is optional: without `REDIS_URL` everything works as before.

| What | How | When Redis is away |
|---|---|---|
| Sign-in sessions of the five web apps | The cookie holds a random id. The session is stored under a hash of that id, encrypted with `BFF_SESSION_SECRET` and tied to its key. Signing out deletes it for every copy at once. One copy refreshes the tokens, the others wait for it. | "Try again in a moment": nobody is signed out, nobody can sign in |
| Request limits (monolith and gateway) | One counter per window, the same keys in both | Each copy counts by itself |
| Cache | The settings behind `GET /v1/site` and the published product list, 60 seconds, dropped on every change | Read from the database |

**Stays in PostgreSQL:** every record, idempotency keys, the audit log, events, payments, and the daily AI allowance (it is money, and a restart must not reset it). **Never cached:** anything personal, and the prices a booking is made with.

**One login per user of it**, as with databases and Keycloak (ADR-005): each website reads only its own sessions, the API only counters and cache (`devops/kubernetes/components/redis/start.sh`). For full separation, give an app the `REDIS_URL` of another server.

**When memory runs out**, what would have ended first goes first: cache, counters, then the oldest sessions.

## Consequences

- Turning Redis on or off for a website signs its users out once.
- One Redis is one point of failure for signed-in pages. The copy in the cluster writes to disk every second, so a restart takes seconds and signs nobody out. If Redis goes away in the moment between Keycloak's answer to a refresh and saving it, that one person has to sign in again. In production a managed Redis with a standby is better: `rediss://` addresses work.
- Redis holds personal data for a short time: encrypted sessions (at most as long as the sign-in lasts), and account ids and IP addresses in counters (at most a day).
- The phone apps are not affected: they keep their own tokens in the phone's secure storage.

## Alternatives

- **Sessions in PostgreSQL.** The websites have no database access, and should not get any.
- **Everything in Redis, also idempotency.** A lost idempotency key could mean a second payment or booking.
