# @pi/domain

Shared TypeScript types and business rules, imported by `frontend/figma` and `frontend/workforce` (and later the mobile apps).

| Import | Contents |
|---|---|
| `@pi/domain/trust` | Trust model (SSOT 10): coverage, verification, issue lifecycle, confidence bands, INR ranges |
| `@pi/domain/property` | Property workspace records: report, findings, evidence, documents, costs, passport |
| `@pi/domain/inspection` | Inspection jobs, checklist, drafts |
| `@pi/domain/operations` | Operations jobs, payments, QA |
| `@pi/domain/inspection-rules` | Inspection completeness rules (tested) |
| `@pi/domain/job-workflow` | Job workflow state machine (tested) |
| `@pi/domain/format` | Dates in Indian English, Asia/Kolkata |

Source is TypeScript; Next.js apps compile it via `transpilePackages`. Tests: `pnpm --filter @pi/domain test`.

`backend/monolith` still has its own copy in `src/domain` and its rules modules — switch it to this package once the package also builds to JavaScript for Node (ADR-002, ADR-003). The Java port in `inspection-service` shares the same test cases.
