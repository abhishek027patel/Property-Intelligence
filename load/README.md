# API load test

`api.js` is a [k6](https://grafana.com/docs/k6/) script for the monolith API with sample data and dev-header sign-in. Never point it at production.

- In GitHub: Actions → **Load test** → Run workflow. Choose the number of users, how long to run and the storage. The results table goes to the run summary.
- Changes to this folder run a short version automatically on the pull request (10 users, 30 seconds, 20,000 seeded properties).
- `seed.sql` adds synthetic properties, bookings and documents before the run (PostgreSQL only), so the figures reflect a database with real volume rather than a nearly empty one.
- Locally: start the API with `RATE_LIMITS=off`, then `k6 run -e BASE_URL=http://localhost:8080 load/api.js`.

The run fails if more than 1% of requests fail, or if the 95th percentile is over its limit: 500 ms for reads, 1.5 s for the report PDF, 800 ms for creating a property.

The results describe one copy of the API on a shared GitHub runner. Use them to compare changes over time, not as production capacity.
