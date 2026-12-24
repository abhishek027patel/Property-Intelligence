# Service levels, alerts and error reporting

Written 16 Dec 2026 as part of the enterprise-readiness work. These are targets to run the service against, not promises in any customer contract. Review them after the first three months of real traffic.

## Targets (SLOs)

| Service | Measure | Target | Window |
| --- | --- | --- | --- |
| Customer sites and API | Availability: requests that do not fail with a server error, and uptime probes that succeed | 99.5% (about 3.6 hours a month) | Rolling 30 days |
| API reads | 95th percentile response time | Under 500 ms | Rolling 7 days |
| Report PDF | 95th percentile response time | Under 1.5 s | Rolling 7 days |
| Creating a property, booking | 95th percentile response time | Under 800 ms | Rolling 7 days |
| Database backups | A successful backup | Every 24 hours | Always |
| Recovery | Restore point (RPO) / time to restore (RTO) | 5 minutes with point-in-time recovery, 24 hours with nightly dumps only / 4 hours | Per incident |

The latency targets are the same limits the load test enforces (`load/api.js`), so a load test run tells you before release whether a change breaks them.

## Alerts

`devops/observability/alerts.yaml` holds the rules: site down, API not ready, one area's database down, database connections above 80%, an event set aside, server errors above 2%, a fast error-budget burn, slow API, browser error spikes, AI failures, pods restarting and a missed backup. Rules marked `page` should wake someone; `ticket` can wait for the next working day. Routing to people (Alertmanager, PagerDuty, Opsgenie, a Slack channel) is set up where alerts are received, not in this repository.

To make them work:

1. Turn on telemetry in the API: `OTEL_EXPORTER_OTLP_ENDPOINT` pointing to an OpenTelemetry Collector that writes to Prometheus (or any backend that reads Prometheus rules, such as Grafana Cloud or Amazon Managed Prometheus).
2. Probe the public URLs with a blackbox exporter, or any uptime service: the customer site home page, the staff app sign-in page and the API's `/readyz`, every minute, from outside the cluster.
3. Load the rules into Prometheus, or create a `PrometheusRule` from them with the Prometheus Operator.

## Error reporting

- **API:** an unexpected error is logged as one JSON line (`"msg":"unhandled"`, with a correlation id and trace id) and counted in `pi.http.server_errors`. The customer sees a short problem response with the same correlation id.
- **Web apps:** each app has an error page (`app/error.tsx`) with a retry and a reference number, and a last-resort page (`app/global-error.tsx`). Render errors and errors outside rendering (event handlers, promises) are reported to the app's `/client-errors` route. The app forwards them to the API (`POST /v1/client-errors`), which logs them (`"msg":"client error"`) and counts them in `pi.client.errors` by app.
- Reports carry no personal data: no query strings or request bodies, and e-mail addresses and long numbers are masked (`packages/web-auth/src/client-errors.ts`).
- A dedicated error service (Sentry, Datadog, Grafana) can be added later by reading these logs or metrics, without changing the apps.

## When an alert fires

1. Acknowledge it, so others know someone is looking.
2. Check what changed: the last deploy, a settings change in the admin console, the provider status pages (AI, payments, cloud).
3. Find the failing requests: search the logs for the correlation id or `"level":"error"`, then open the trace.
4. Mitigate first: roll back the deploy (`kubectl -n property-intelligence rollout undo deployment/<name>`), switch a feature off in the admin console, or scale up.
5. Write down what happened and what will stop it happening again.
