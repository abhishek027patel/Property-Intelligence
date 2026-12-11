# Backend

One API contract, two implementations.

```mermaid
flowchart LR
  C[OpenAPI contract<br/>contracts/openapi] --> M[monolith/<br/>Express + TypeScript<br/><b>runs the MVP</b>]
  C --> S[microservices/<br/>Java · C# · Python · Node<br/>target architecture]
```

| Folder | What | When to use |
|---|---|---|
| [`monolith/`](monolith) | Modular monolith: one deployable, one module per bounded context, each owning its PostgreSQL schema (SSOT 42, ADR-002) | **Production MVP.** Everything the frontends use is here. |
| [`microservices/`](microservices) | The same API split into services in the languages the SSOT names (SSOT 43–47) | Take over a module only when SSOT 109 says it is worth it: independent scale, team ownership, security isolation or a specific technology |
| [`contracts/openapi/`](contracts/openapi/property-intelligence.v1.yaml) | `property-intelligence.v1.yaml` | The monolith's contract test fails CI if the routes and this file disagree in either direction |

## Conventions (SSOT 100)

- JSON over HTTPS; ISO 8601 times with an offset; money as integer rupees in `{ min, max }` ranges.
- `Idempotency-Key` on every POST and PUT; `X-Correlation-Id` echoed back.
- Errors are RFC 9457 problem details (`application/problem+json`).
- `If-Match` / `ETag` where two people can edit the same thing (reports, checklists, settings).
- Every successful write lands in an append-only audit log with before and after.
- Events go to a transactional outbox in the same commit as the change (SSOT 50).

## External services

AI models, object storage, payments, email/WhatsApp and the event broker sit behind interfaces. Each has a "not configured" implementation that fails clearly (HTTP 503) instead of pretending. No keys are in the repository; see the configuration table in [`monolith/README.md`](monolith/README.md).
