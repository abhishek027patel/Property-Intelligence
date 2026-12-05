# Backend

Not started. This folder will hold the backend once the domain design is done (SSOT 55–56, 124).

## Planned approach (SSOT v2.1, Section 42)

- **MVP:** one **modular monolith** in one backend language. Each bounded context is an internal module that owns its own database schema.
- **Later:** a module becomes a separate service only when it needs independent scaling, deployment, team ownership, security isolation or a specific technology (SSOT 109).
- **Open decision — ADR-002:** the MVP backend language (Spring Boot, ASP.NET Core, Django/FastAPI or Node.js). Choose the one the team can ship and hire for fastest.

## Planned layout

```text
backend/
  core/                 # the MVP modular monolith (created after ADR-002)
    modules/
      identity/
      property/
      inspection/
      evidence/
      documents/
      reports/
      ai/               # calls external AI models; may become a separate Python service
      operations/
      payments/
      notifications/
  services/             # services extracted from the monolith later, one folder each
  contracts/
    openapi/            # API contracts (SSOT 100)
    events/             # versioned event schemas (SSOT 101)
```

Create a folder only when real code goes in it.

## Before the first line of backend code

1. ✅ Domain & bounded context design → `docs/architecture/bounded-contexts.md`
2. ✅ Draft API contract → `contracts/openapi/property-intelligence.v1.yaml` (10 endpoints the frontends need)
3. ⏳ **ADR-002: backend language** — product-owner decision, blocks implementation
4. Database ownership map and first ERD (after ADR-002)

Business rules already written and tested in TypeScript, to port with the same test cases:
- `frontend/figma/lib/inspection/rules.ts` — inspection completeness
- `frontend/figma/lib/operations/workflow.ts` — job workflow, payment, QA, cancellation and refund
