# Domain and Bounded Context Design — MVP

Status: Draft v1 (6 Dec 2026) · Owner: architecture · Implements SSOT 54–56, 124
Inputs: SSOT v2.1, the typed models already used by `frontend/figma` (`lib/domain/*`), and the job workflow in `lib/operations/workflow.ts`.

The MVP backend is a **modular monolith** (SSOT 42). Each context below is a module that owns its tables in its own PostgreSQL schema. Modules talk through in-process interfaces and domain events written via the transactional outbox. No module reads another module's tables.

## 1. Context map

```text
                 ┌──────────────┐
                 │  Identity    │  users, roles, consent
                 └──────┬───────┘
                        │ actor + permissions on every call
 ┌──────────┐   ┌───────▼──────┐   ┌──────────────┐
 │ Payments │◄──┤  Inspection  ├──►│   Evidence   │
 └────┬─────┘   │  (jobs, QA)  │   │ (media, meta)│
      │         └──────┬───────┘   └──────┬───────┘
      │                │ InspectionApproved│
 ┌────▼─────┐   ┌──────▼───────┐   ┌──────▼───────┐
 │ Property │◄──┤   Reports    │◄──┤  Documents   │
 │ (+ Passport module)          │   └──────────────┘
 └────┬─────┘   └──────┬───────┘
      │                │ ReportDelivered
      │         ┌──────▼───────┐   ┌──────────────┐
      └────────►│ Intelligence │──►│ Notifications│
                │ (cost, AI)   │   └──────────────┘
                └──────────────┘
```

## 2. Contexts, aggregates and ownership

| Context (module) | Aggregate roots | Owns (source of truth) | Does not own |
|---|---|---|---|
| **Identity** | User, Organisation | accounts, roles (SSOT 58), scoped permissions, consent records | anything about properties |
| **Property** | Property | canonical Property ID (SSOT 13), address, type, configuration, external references (listing URLs, broker refs) | condition, findings, documents |
| **Passport** *(module inside Property for MVP)* | PassportEvent | versioned lifecycle events with verification level (SSOT 12) | the underlying evidence or documents — only references |
| **Inspection** | InspectionJob, InspectionDraft | job workflow (requested → delivered), schedule, inspector assignment, checklist version, item results, QA decisions, audit trail | payments, media files |
| **Evidence** | EvidenceItem | evidence metadata, capture time, actor, verification level, integrity hash, object-storage key | interpretation (findings live in Reports) |
| **Documents** | PropertyDocument | uploads, versions, classification, SSOT 21 status, extraction results, missing-document checklist | legal opinions (never) |
| **Reports** | HealthReport, Finding | report versions, findings (severity, confidence band + basis, verification, issue lifecycle), system coverage, recommendations, report basis text | raw media, payments |
| **Intelligence** | CostEstimate, AssistantAnswer | cost ranges and their source type, ownership-cost model, negotiation view, AI request log (model, prompt version, tokens, cost — SSOT 26) | final conclusions (needs human approval in Reports) |
| **Payments** | Payment | payment and refund state, gateway references | job status |
| **Notifications** | Notification | delivery attempts, templates | business state |

### Field ownership for the shapes the frontends already use

| Frontend type (`frontend/figma/lib/domain`) | Owning context |
|---|---|
| `PropertySummary` | Property |
| `HealthReport`, `Finding`, `SystemAssessment`, `RecommendedAction` | Reports |
| `EvidenceItem`, `EvidenceRecord` | Evidence (metadata) + Reports (`relatedFindingId` link) |
| `PropertyDocument`, `MissingDocument` | Documents |
| `CostIntelligence`, `CostLine`, `OwnershipCostItem`, `NegotiationView` | Intelligence |
| `PassportEvent` | Passport |
| `TransformationScope` | Intelligence (MVP); Transformation context later (SSOT 96 stage 3) |
| `AssistantAnswer` | Intelligence |
| `InspectionJob`, `ChecklistItem`, `InspectionDraft`, `ItemResult`, `RoomDimension` | Inspection |
| `OpsJob`, `QaFindingReview`, `AuditEntry` | Inspection (+ `payment` read from Payments) |

`PropertyWorkspace` is a **read model** (SSOT A.36) assembled by the API layer from Property, Reports, Evidence, Documents, Intelligence and Passport. It is not stored as one record.

## 3. Business rules and where they live

| Rule | Owner | Implementation today |
|---|---|---|
| Trust is three dimensions; never one score | Reports | `lib/domain/trust.ts` |
| Not assessed / not accessible / limited need a reason | Inspection | `lib/inspection/rules.ts` (tested) |
| A finding needs an observation and evidence or a no-evidence reason | Inspection | `lib/inspection/rules.ts` (tested) |
| Payment before scheduling; QA approval of every finding before report approval; cancel only before start; paid cancellation → refund pending | Inspection + Payments | `lib/operations/workflow.ts` (tested) |
| Customer-facing conclusions need human approval | Reports | QA step in workflow |
| Estimates are ranges with source type; never a single precise figure | Intelligence | `InrRange`, `CostSource` |
| Document review is not a title guarantee | Documents | `DocumentStatus` has no "title verified" state |
| AI output is marked AI-detected until reviewed | Evidence / Reports | `VerificationLevel.AI_DETECTED` |

These rule modules are pure TypeScript today. When the backend language is chosen (ADR-002), port them with the same tests as acceptance cases.

## 4. Events (SSOT 49, 101)

All events carry `event_id, event_type, event_version, occurred_at, producer, aggregate_id, correlation_id, causation_id, payload`. Delivered through the outbox; Kafka only when justified.

| Event | Producer | Main consumers |
|---|---|---|
| `PropertyCreated` | Property | Passport |
| `InspectionRequested` | Inspection | Payments, Notifications |
| `PaymentCaptured` / `RefundCompleted` | Payments | Inspection |
| `InspectionScheduled` | Inspection | Notifications |
| `InspectionSubmitted` | Inspection | Reports (draft), Intelligence (AI assist), Operations queue |
| `EvidenceUploaded` | Evidence | Intelligence (media analysis) |
| `DocumentUploaded` / `DocumentExtracted` | Documents | Intelligence, Reports |
| `FindingReviewed` | Inspection (QA) | Reports |
| `ReportApproved` | Reports | Passport, Notifications |
| `ReportDelivered` | Reports | Passport, Notifications, Analytics |
| `CostEstimateGenerated` | Intelligence | Reports |

## 5. Synchronous APIs (MVP)

Defined in `backend/contracts/openapi/property-intelligence.v1.yaml`. One public API surface (BFF role inside the monolith) for the frontends; modules behind it.

## 6. Consistency

- Strong, inside one module transaction: job status transitions, payment state, QA decisions, report approval.
- Eventual: passport events, workspace read model, notifications, AI enrichment.

## 7. MVP vs later

MVP modules: Identity, Property (+ Passport), Inspection, Evidence, Documents, Reports, Intelligence (cost + AI orchestration), Payments, Notifications.
Later (SSOT 96): Transformation, Vendor, Professional, Finance, Insurance, Enterprise.

## 8. Open decisions

1. **ADR-002 — backend language** (blocks implementation).
2. Object storage provider and region (data residency for property documents).
3. Payment gateway.
4. Authentication provider for customers, inspectors and operations.
