# Microservices: who owns what (SSOT 54)

The monolith (`backend/monolith`) implements the whole API and runs the MVP. The microservices take operations over one at a time. The gateway sends an operation to a service **only** once that service implements it; everything else goes to the monolith (strangler pattern). This document is the target split. [`backend/microservices/routes.json`](../../backend/microservices/routes.json) holds the same plan in machine form, with the switch for each data group, and CI's parity check (`scripts/parity.mjs`) reports progress on every run.

## Payments live with the job (changed 15 Dec 2026)

The first plan put payments in notification-service. Recording a payment moves the job's payment status (`MARK_PAID`, `MARK_REFUNDED`), and the Workforce app expects the updated job in the same response. Across two services that would be eventually consistent, with only a partial job to return. Payments therefore live in inspection-service, beside the job, as in the monolith: the record and the status change are one transaction. inspection-service publishes `PaymentRecorded`; notification-service only sends messages.

## Switching over by data group

Each service has its own database, and the monolith does not yet publish its events to Kafka or consume the services' events. So an operation cannot move on its own: if `POST /v1/properties` went to property-service while booking stayed on the monolith, the new property would not exist for booking. Operations therefore move in **data groups**, and a group goes live only when (a) its services implement every operation in it, (b) every group it reads is live, and (c) no group still on the monolith reads it. The parity check enforces all three.

| Group | Owns | Reads |
|---|---|---|
| core | Properties, bookings, job workflow, payments and refunds, inspector app, checklists, inspectors, reports | configuration, privacy, documents, evidence, support |
| evidence | Photos and files, upload slots, object storage | core, documents (they share the local-storage upload endpoint) |
| documents | Customer documents and their review | core |
| assistant | Property assistant, AI usage | core, configuration (AI prices) |
| support | Cases and disputes | core |
| privacy | Consents, export, deletion saga | core, documents, evidence, support, assistant |
| configuration | Products, prices, policy versions, settings | — |
| analytics | Business analytics | core, support, documents |
| platform | `/v1/me`, audit log | every group |

Because these reads cross in both directions, the groups effectively go live together unless the monolith first gets a Kafka publisher (so services can keep copies of data still owned by the monolith) and a consumer (the reverse). That is the decision point for the cut-over order; until then the safe plan is to finish every group and switch over in one release, environment by environment, with the parity check green.

## Services

| Service | Technology (SSOT) | Owns (data and rules) | Publishes | Consumes |
|---|---|---|---|---|
| gateway (platform) | ASP.NET Core 10 + YARP (44) | Identity (verifies Keycloak tokens, passes X-Actor-*), routing, rate limits, `/v1/me`, the audit log | — | — (records every successful write it passes on; services add detail with the `X-Audit-Detail` response header) |
| property-service | Spring Boot (43) | Properties, Property ID, intake, the customer workspace read model and Passport, duplicates and merge | `PropertyCreated`, `PropertiesMerged`, `PropertyUnlinked`, `Passport…` (entries, links, corrections) | `ReportPublished` (builds the workspace), `CustomerDataDeleted` |
| inspection-service | Spring Boot (43) | Bookings and the job workflow, payments and refunds (manual records, Razorpay links and signed webhook, reconciliation), scheduling, inspector app (jobs, checklists, drafts, submit), checklists, inspectors, report authoring and approval, dashboard metrics | `InspectionRequested`, `InspectionScheduled`, `InspectionSubmitted`, `ReportApproved`, `ReportPublished`, `InspectionCancelled`, `PaymentRecorded`, `InspectorChanged` | `PropertyCreated`, `PropertiesMerged`, `EvidenceStored`, `SettingsChanged`, `ConsentRecorded`, `DisputeRefundDecided`, `CustomerDataDeleted` |
| document-service | Django (45) | Documents and their review; backoffice: support and disputes, privacy (consents, deletion requests), configuration (products, prices, policy versions), partners (vendors, quote requests, quotes, projects and their files; own database, `PARTNERS_POSTGRES_*`), analytics (computed on request from the owners' `/internal/analytics`) | `DocumentStatusChanged`, `SupportCaseUpdated`, `DisputeRefundDecided`, `ConsentRecorded`, `DeletionRequested`, `CustomerDataDeleted`, `SettingsChanged` | job, payment and property events (analytics), `CustomerDataDeleted` |
| evidence-service | FastAPI (46) | Evidence metadata, upload slots, integrity checks, object storage (local or S3) | `EvidenceStored` | `CustomerDataDeleted` |
| ai-service | FastAPI (46) | Property assistant, AI help for staff over `/internal/ai` (document review, report wording, photo check: the owning service checks who may ask and keeps the result), model routing (any provider), AI request log and usage | `AiRequestLogged` | `ReportPublished` (assistant context) |
| design-service | Node.js, TypeScript (ADR-006) | The Design Studio, closed: designs and versions, chat, photos, images and their worker, parts and cost; the product catalogue. Runs the monolith's own modules. Quotes for a design are with document-service (partners) | `DesignCreated`, `DesignVersionSaved`, `DesignReportUnlinked`, `DesignDeleted`, `ProductPublished`, … | `PropertiesMerged` |
| account-service | Node.js, TypeScript (ADR-006) | When people last used their account, the messages about it, the locked archive, removing sign-ins. The deletion requests are document-service's | none: its audit entries go to the gateway | none: it asks |
| notification-service | Node.js (47) | Integrations: email and WhatsApp messages; phone apps: supported versions and devices | — | job and payment events (messages) |

Event payloads are specified in [`backend/contracts/events`](../../backend/contracts/events/README.md). Rules from `packages/domain` are ported with the same test cases: shared cases live in `packages/domain/test/vectors/*.json` and both the TypeScript and the Java tests run them (the Java job workflow was ported earlier with copied cases). No service calls another in a chain (SSOT 48): each keeps a local copy of what it needs from the others' events, and cross-cutting work that must be immediate uses direct calls one level deep (SSOT 48 allows composition). Account deletion and the data export: document-service (privacy) calls every service's `/internal/privacy/customers/{id}` and `/erase` in parallel, with `INTERNAL_TOKEN` as a second lock beside the gateways never routing `/internal`. Each erase is idempotent; a request that fails part way stays RECEIVED and is safe to run again. (Changed 15 Dec from the earlier event-saga plan: staff complete a deletion while they wait, and need to see at once whether every service did its part.)

## Every operation

The full list is `backend/microservices/routes.json`, which CI checks; this table has the operations of the first plan.

| Operation | Target service | Technology |
|---|---|---|
| `POST /v1/properties` | property-service | Spring Boot |
| `GET /v1/properties/{propertyId}/workspace` | property-service | Spring Boot |
| `GET /v1/inspector/jobs` | inspection-service | Spring Boot |
| `GET /v1/inspector/jobs/{jobId}/checklist` | inspection-service | Spring Boot |
| `GET /v1/inspector/jobs/{jobId}/draft` | inspection-service | Spring Boot |
| `PUT /v1/inspector/jobs/{jobId}/draft` | inspection-service | Spring Boot |
| `POST /v1/inspector/jobs/{jobId}/submit` | inspection-service | Spring Boot |
| `POST /v1/evidence/uploads` | evidence-service | FastAPI |
| `GET /v1/ops/jobs` | inspection-service | Spring Boot |
| `GET /v1/ops/jobs/{jobId}` | inspection-service | Spring Boot |
| `POST /v1/ops/jobs/{jobId}/actions` | inspection-service | Spring Boot |
| `PUT /v1/ops/jobs/{jobId}/notes` | inspection-service | Spring Boot |
| `POST /v1/me/jobs/{jobId}/payment-link` | inspection-service (payments, beside the job workflow) | Java |
| `POST /v1/payments/webhooks/razorpay` | inspection-service (payments, beside the job workflow) | Java |
| `GET /v1/me/properties` | property-service | Spring Boot |
| `GET /v1/properties/{propertyId}` | property-service | Spring Boot |
| `POST /v1/properties/{propertyId}/inspection-requests` | inspection-service | Spring Boot |
| `GET /v1/me/cases` | document-service (backoffice: support) | Django |
| `POST /v1/me/cases` | document-service (backoffice: support) | Django |
| `POST /v1/me/cases/{caseId}/messages` | document-service (backoffice: support) | Django |
| `GET /v1/properties/{propertyId}/documents` | document-service | Django |
| `POST /v1/properties/{propertyId}/documents/uploads` | document-service | Django |
| `GET /v1/admin/cases` | document-service (backoffice: support) | Django |
| `GET /v1/admin/documents` | document-service | Django |
| `GET /v1/admin/properties` | property-service | Spring Boot |
| `GET /v1/admin/checklists` | inspection-service | Spring Boot |
| `GET /v1/me` | gateway (platform) | ASP.NET Core |
| `GET /v1/admin/metrics` | inspection-service | Spring Boot |
| `GET /v1/admin/reports` | inspection-service | Spring Boot |
| `GET /v1/admin/reports/{jobId}` | inspection-service | Spring Boot |
| `POST /v1/admin/reports/{jobId}` | inspection-service | Spring Boot |
| `PUT /v1/admin/reports/{jobId}` | inspection-service | Spring Boot |
| `GET /v1/admin/reports/{jobId}/versions/{version}` | inspection-service | Spring Boot |
| `GET /v1/admin/payments` | inspection-service (payments, beside the job workflow) | Java |
| `POST /v1/admin/payments` | inspection-service (payments, beside the job workflow) | Java |
| `GET /v1/admin/payments/reconciliation` | inspection-service (payments, beside the job workflow) | Java |
| `GET /v1/admin/inspectors` | inspection-service | Spring Boot |
| `POST /v1/admin/inspectors` | inspection-service | Spring Boot |
| `GET /v1/admin/inspectors/{inspectorId}` | inspection-service | Spring Boot |
| `PUT /v1/admin/inspectors/{inspectorId}` | inspection-service | Spring Boot |
| `GET /v1/admin/audit` | gateway (platform) | ASP.NET Core |
| `POST /v1/admin/audit/export` | gateway (platform) | ASP.NET Core |
| `GET /healthz` | every service | — |
| `GET /readyz` | every service | — |
| `GET /v1/products` | document-service (backoffice: configuration) | Django |
| `GET /v1/me/cases/{caseId}` | document-service (backoffice: support) | Django |
| `POST /v1/properties/{propertyId}/assistant` | ai-service | FastAPI |
| `POST /v1/documents/{documentId}/complete` | document-service | Django |
| `GET /v1/documents/{documentId}/content` | document-service | Django |
| `GET /v1/evidence/{evidenceId}` | evidence-service | FastAPI |
| `GET /v1/evidence/{evidenceId}/content` | evidence-service | FastAPI |
| `POST /v1/evidence/{evidenceId}/complete` | evidence-service | FastAPI |
| `PUT /v1/storage/objects/{key}` | evidence-service | FastAPI |
| `GET /v1/admin/jobs/{jobId}/evidence` | evidence-service | FastAPI |
| `GET /v1/admin/cases/{caseId}` | document-service (backoffice: support) | Django |
| `POST /v1/admin/cases/{caseId}/messages` | document-service (backoffice: support) | Django |
| `PUT /v1/admin/cases/{caseId}/status` | document-service (backoffice: support) | Django |
| `PUT /v1/admin/cases/{caseId}/stage` | document-service (backoffice: support) | Django |
| `POST /v1/admin/cases/{caseId}/outcome` | document-service (backoffice: support) | Django |
| `PUT /v1/admin/documents/{documentId}/status` | document-service | Django |
| `GET /v1/admin/properties/{propertyId}` | property-service | Spring Boot |
| `POST /v1/admin/properties/{propertyId}/merge` | property-service | Spring Boot |
| `GET /v1/admin/checklists/{checklistId}` | inspection-service | Spring Boot |
| `PUT /v1/admin/checklists/{checklistId}` | inspection-service | Spring Boot |
| `POST /v1/admin/checklists/{checklistId}/new-version` | inspection-service | Spring Boot |
| `POST /v1/admin/checklists/{checklistId}/submit` | inspection-service | Spring Boot |
| `POST /v1/admin/checklists/{checklistId}/return` | inspection-service | Spring Boot |
| `POST /v1/admin/checklists/{checklistId}/approve` | inspection-service | Spring Boot |
| `GET /v1/admin/settings` | document-service (backoffice: configuration) | Django |
| `PUT /v1/admin/settings` | document-service (backoffice: configuration) | Django |
| `GET /v1/admin/analytics` | document-service (backoffice: configuration) | Django |
| `GET /v1/admin/ai-usage` | ai-service | FastAPI |
| `GET /v1/admin/integrations` | document-service (backoffice: configuration) | Django |
| `GET /v1/me/privacy` | document-service (backoffice: privacy) | Django |
| `POST /v1/me/consents` | document-service (backoffice: privacy) | Django |
| `POST /v1/me/data-export` | document-service (backoffice: privacy) | Django |
| `POST /v1/me/deletion-request` | document-service (backoffice: privacy) | Django |
| `POST /v1/me/deletion-request/cancel` | document-service (backoffice: privacy) | Django |
| `GET /v1/admin/privacy/requests` | document-service (backoffice: privacy) | Django |
| `GET /v1/admin/privacy/requests/{requestId}` | document-service (backoffice: privacy) | Django |
| `POST /v1/admin/privacy/requests/{requestId}/complete` | document-service (backoffice: privacy) | Django |

## Order of work

1. **Platform**: gateway sign-in (done), route generation, cut-over groups and the parity check (done), audit log and `/v1/me`.
2. **Customer journey**: property-service (my properties, workspace, Passport), inspection-service (booking, inspector app, reports), document-service (documents), evidence-service (content, storage).
3. **Money**: payments and the Razorpay webhook, in inspection-service (done, 15 Dec 2026).
4. **Backoffice**: document-service support, privacy, configuration and analytics; ai-service usage.
5. **Retire the fallback**: when the parity check shows no operation on the monolith, the strangler route is removed.
