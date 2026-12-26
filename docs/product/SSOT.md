# Property Intelligence Platform
## Master Single Source of Truth — Product, Architecture, Design, and AI-Assisted Engineering
**Version:** 2.2  
**Date:** 5 December 2026  
**Status:** Product strategy baseline + design-to-code operating standard (v2.2: Workforce app and mobile apps — Sections 140–141; v2.1: review fixes, lean MVP architecture, Phase 0 operating plan, AI Designer — see Section 139)

> This document consolidates the previously discussed product strategy, business model, system design, frontend architecture, AI strategy, performance engineering, validation roadmap, and the current Figma → v0 → coding-agent workflow. It is the canonical product-level reference. Feature requirements, approved Figma frames, API contracts, architecture decision records, and code remain the authoritative artifacts for their respective domains, as defined in Section 127.

**Current state (v2.1):** The Figma homepage is the approved visual reference based on the user's direct comparison. Do not redesign it. Partial Figma and v0 (free plan) samples exist; export the frames and push the v0 code to a Git repository so the work is not lost. The next priority is the Phase 0 Operating Plan (Section 138): inspection checklist and defect taxonomy, the Health Report format, and a minimal inspector capture flow. Customer intake (Phase 3) follows. The AI Designer & Interior Design Studio (Section 137) is an approved future product line, not part of the Phase 0 / MVP build.

---

# 1. Executive Summary

The product should **not** be built as another property-listing portal.

The strategic direction established in this plan is:

> **An AI-powered Property Lifecycle & Transformation Platform / Property Intelligence Platform that helps people understand a property before they commit, make better decisions about it, transform it, and maintain a trusted lifecycle record over time.**

The property is the central object.

```text
PROPERTY
   ↓
PROPERTY INTELLIGENCE
   ↓
PROPERTY PASSPORT
   ↓
DECISION ENGINE
   ↓
FINANCE / PROTECTION
   ↓
TRANSFORMATION
   ↓
LIFECYCLE MANAGEMENT
   ↓
VERIFIED PROPERTY HISTORY
   ↓
NEXT TRANSACTION
```

The first commercial wedge is deliberately narrower:

> **Independent Pre-purchase Property Health Report for resale residential buyers.**

Inspection is not the final product. It is the first structured data-acquisition mechanism for building Property Intelligence.

The long-term opportunity is to create a neutral intelligence layer between property discovery and property action.

---

# 2. Product Vision

## 2.1 Core Vision

> **Know the property before you commit.**

Long-term:

> **From property to possibility.**

Potential category:

> **AI-Powered Property Lifecycle & Transformation Platform**

or:

> **Property Intelligence Platform**

Long-term positioning:

> **Digital Operating System for Real Estate Assets**

---

# 3. The Fundamental Product Thesis

The market already contains companies that specialize in:

- property listings
- brokerage
- home loans
- insurance
- interiors
- renovation
- inspections
- digital twins
- property management

The platform should not simply copy these businesses.

Instead, it should own the **property intelligence layer** connecting them.

```text
Discovery
   ↓
Property
   ↓
Evidence
   ↓
Condition
   ↓
Documents
   ↓
Cost
   ↓
Risk
   ↓
Decision
   ↓
Transaction
   ↓
Transformation
   ↓
Maintenance
   ↓
Future Transaction
```

The central question becomes:

> What do we actually know about this property, how confident are we, and what should the customer do next?

---

# 4. Initial Customer Problem

A property buyer often sees:

- asking price
- photographs
- floor plan
- seller/broker claims
- location information
- limited documentation

But the buyer may not know:

- actual physical condition
- hidden defects
- repair requirements
- likely renovation cost
- document completeness
- ownership/document concerns
- realistic total acquisition cost
- negotiation position
- future maintenance implications

The platform should convert fragmented property information into structured intelligence.

---

# 5. Initial Commercial Product

## Property Health Report

The first product should be:

> **An independent Property Health Report that helps a buyer understand the condition, risks, likely costs, and important unknowns of a property before purchase.**

It should include:

### Building / Structural

- visible foundation indicators where assessable
- walls
- columns
- beams
- slabs
- cracks
- settlement indicators
- roof
- dampness
- visible unauthorized structural changes
- visible safety concerns

### Electrical

- visible wiring
- distribution board
- MCB/RCCB where applicable
- earthing indicators
- visible safety issues
- load-related observations
- fixtures

### Plumbing

- visible leakage
- water pressure observations
- drainage
- sewage
- tanks
- pumps
- sanitary fittings
- dampness

### Interior

- flooring
- walls
- ceilings
- doors
- windows
- cabinetry
- finishes
- ventilation

### Exterior / Surroundings

- facade
- roof
- drainage
- access
- environmental observations
- common-area observations where applicable

### Documents

- document collection
- extraction
- classification
- organization
- completeness indicators
- professional-review escalation

The platform must clearly distinguish:

> **Document reviewed** from **title guaranteed**.

---

# 6. Inspection Independence

A core trust principle:

> The person determining property condition should not be economically incentivized to exaggerate repair requirements.

Recommended model:

```text
Buyer
  ↓
Independent Inspection
  ↓
Evidence + Findings
  ↓
Property Health Report
  ↓
Optional Services
```

Commercial relationships must be disclosed.

The platform should not intentionally create a conflict where an inspector earns more by identifying unnecessary work.

The same rule applies to the platform itself. Because service referrals, renovation commissions and design-to-quote referrals are planned revenue, the platform also has an incentive to inflate findings. Required safeguards:

- findings are authored and QA-approved without visibility of referral economics;
- referral fees and commercial relationships are disclosed wherever a referral is offered;
- the report never requires the customer to use a platform partner;
- QA periodically audits findings for inflation by comparing recommended work with later verified outcomes;
- inspector pay is never linked to downstream service revenue.

---

# 7. Inspection Is a Data Acquisition Layer

The strategic insight is:

> **Inspection is not the final product. Inspection is the mechanism for acquiring structured property evidence.**

The long-term pipeline is:

```text
Inspection
   ↓
Evidence
   ↓
Finding
   ↓
Property Intelligence
   ↓
Cost
   ↓
Decision
   ↓
Transformation
   ↓
Passport
```

The Inspector Application is therefore strategically important.

---

# 8. Property Intelligence

The central intelligence layer combines:

```text
Property
+
Inspection
+
Evidence
+
Documents
+
Cost
+
Market Data
+
Historical Events
+
Transformation History
```

into:

```text
PROPERTY INTELLIGENCE

Condition
Risk
Evidence
Confidence
Estimated Cost
Required Action
Professional Review
```

The intelligence layer should distinguish:

```text
FACT
ESTIMATE
PROFESSIONAL OPINION
RECOMMENDATION
UNKNOWN
```

Never blur these categories.

---

# 9. Evidence Graph

Evidence should be a first-class architectural concept.

Example:

```text
CLAIM
  ├── Source
  ├── Evidence
  ├── Date
  ├── Verifier
  ├── Verification Level
  ├── Related Document
  ├── Related Inspection
  └── History
```

Example:

> Roof waterproofing completed in 2026.

Should connect to:

- contractor
- invoice
- completion evidence
- photographs
- inspection
- warranty
- completion date
- later inspection

This is much stronger than storing an unverified text field.

---

# 10. Evidence State Model

Trust is tracked on **separate dimensions**, never as one linear sequence. A single finding can be, for example, *assessed* + *AI-detected, awaiting human review* + *issue identified*.

```text
1. ASSESSMENT COVERAGE — was the area or item looked at?
   NOT_ASSESSED | NOT_ACCESSIBLE | LIMITED | ASSESSED

2. VERIFICATION LEVEL — who or what stands behind the claim?
   AI_DETECTED | EVIDENCE_RECORDED | INSPECTOR_OBSERVED | PROFESSIONALLY_VERIFIED

3. ISSUE LIFECYCLE — what is the state of the problem?
   NO_ISSUE_OBSERVED | ISSUE_IDENTIFIED | REMEDIATION_RECOMMENDED |
   REMEDIATION_IN_PROGRESS | REMEDIATION_COMPLETED | COMPLETION_VERIFIED | WARRANTY_VERIFIED
```

Severity and confidence are additional, independent attributes of a finding. Document statuses (Section 21) are a separate model for documents.

Rules:

- `NOT_ASSESSED` and `NOT_ACCESSIBLE` never display as passed.
- `AI_DETECTED` never displays as verified.
- `NO_ISSUE_OBSERVED` applies only to the assessed area and only at the assessment date.

The platform should avoid arbitrary confidence scores without evidence. Until calibrated data exists, show confidence as a labelled band (Low / Medium / High) with its basis, not as a numeric probability.

Predictive scores can be introduced later when sufficient data exists.

---

# 11. Decision Record

Every important recommendation should eventually have a Decision Record.

```text
DECISION
   ↓
Why?
   ↓
Evidence
   ↓
Inputs
   ↓
Assumptions
   ↓
Confidence
   ↓
Rules / Model Version
   ↓
Human Review
```

Example:

> Suggested negotiation range: ₹79–82 lakh.

The user should eventually be able to understand:

- market evidence
- property condition
- estimated remediation
- assumptions
- confidence
- professional input
- model/rule version

This is critical for trust.

---

# 12. Property Passport

The Property Passport is the persistent lifecycle record.

It should contain or reference:

- property identity
- location
- documents
- inspection history
- findings
- evidence
- estimates
- quotes
- completed work
- invoices
- warranties
- maintenance
- designs
- transformation history
- ownership/transaction events where lawfully available

Architecture:

```text
Property Passport
├── Identity
├── Documents
├── Inspections
├── Findings
├── Evidence
├── Repairs
├── Renovations
├── Quotes
├── Actual Costs
├── Warranties
├── Maintenance
└── Verification History
```

Important principle:

> The Passport should not blindly duplicate every service's database.

It should maintain a controlled, versioned representation of important lifecycle facts and references.

---

# 13. Property ID

Create a permanent platform-level Property ID.

```text
PROPERTY ID
│
├── External Listing IDs
├── Broker References
├── Developer Unit IDs
├── Seller References
├── Document References
├── Inspection IDs
├── Project IDs
└── Property Passport
```

This allows the same physical property to remain identifiable across:

- different portals
- brokers
- sellers
- transactions
- inspections
- renovations
- financing
- insurance
- maintenance

The Property ID should become foundational to the platform.

---

# 14. Cost Intelligence

The platform should create a cost intelligence loop:

```text
Platform Estimate
       ↓
Vendor Quote
       ↓
Approved Scope
       ↓
Actual Cost
       ↓
Completion
       ↓
Post-work Verification
       ↓
Warranty
```

Inputs can include:

- city
- property type
- work type
- area
- material
- severity
- scope
- actual cost

Every estimate should show:

- range
- assumptions
- confidence
- date
- geography
- exclusions

Do not present uncertain renovation estimates as precise.

---

# 15. Total Cost of Ownership

The decision engine should eventually calculate:

```text
Purchase Price
+ Stamp Duty + Registration
+ Brokerage
+ Legal / Due-diligence Fees
+ Society Transfer Charges / Deposits
+ Immediate Repairs
+ Renovation
+ Interiors
+ Furniture
+ Financing
+ Insurance
+ Maintenance
=
Total Ownership Cost
```

Distinguish:

### Cash Required Now

from:

### Expected 5-Year Cost

Example insight:

> “This ₹80L property may actually be a ₹96L project.”

---

# 16. Negotiation Intelligence

Potential output:

```text
Asking Price: ₹85L

Estimated Remediation:
₹5.5–7L

Comparable Evidence:
₹80–84L

Estimated Reasonable Range:
₹79–82L

Suggested Negotiation:
₹79–81L

Confidence:
Medium
```

The system must distinguish:

- market evidence
- platform estimate
- professional opinion
- recommendation

A suggested negotiation range is decision support, not a valuation or appraisal. Show it only when comparable evidence exists and never present it as market value. Obtain legal advice on the wording before launch, because formal property valuation can be a regulated activity for some purposes in India.

---

# 17. Renovation / Transformation

Recommended workflow:

```text
Inspection
  ↓
Problems
  ↓
Recommendations
  ↓
Quotes
  ↓
Approval
  ↓
Project
  ↓
Execution
  ↓
Verification
  ↓
Invoice
  ↓
Warranty
```

Initially, do not become a contractor.

Own:

- technology
- standards
- workflow
- customer relationship
- data
- inspection framework
- quality systems

Partner for:

- contractors
- architects
- engineers
- electricians
- plumbers
- waterproofing
- painters
- interior designers
- furniture providers

The AI Designer & Interior Design Studio (Section 137) is the customer-facing design layer of Transformation. Customers design freely there; a chosen design then becomes a scope, a parts list, a cost range and quote requests to partners.

---

# 18. Renovation Passport

Example:

```text
Kitchen Renovation
Completed: May 2027
Actual Cost: ₹4.8L
Provider: Verified
Materials: Documented
Final Inspection: Completed
Warranty: 3 years
```

This creates valuable historical data.

---

# 19. Finance

Finance should come later.

Architecture:

```text
Property Passport
+
Buyer Profile
+
Property Information
        ↓
Qualified Finance Requirement
        ↓
Partner Lenders
        ↓
Application
        ↓
Approval / Disbursal
```

Do not become a lender initially.

Use regulated partners and appropriate legal/regulatory structures.

Potential products later:

- home loans
- plot loans
- construction loans
- renovation loans
- loan against property
- commercial property finance
- refinancing / balance transfer

---

# 20. Insurance

Insurance should also be later and regulated.

Architecture:

```text
Property Passport
       ↓
Property Risk Information
       ↓
Insurance Discovery
       ↓
Licensed Intermediary / Insurer
       ↓
Policy
```

Do not build the insurance business before specialist regulatory review.

---

# 21. Legal / Document Intelligence

AI can:

- extract documents
- classify documents
- compare documents
- identify missing documents
- build timelines
- identify inconsistencies
- generate questions
- organize evidence

AI must not:

- certify title
- guarantee ownership
- provide definitive legal opinions
- guarantee legal outcomes

Correct architecture:

```text
Documents
   ↓
AI Extraction
   ↓
Evidence Graph
   ↓
Potential Issue
   ↓
Professional Review
```

Use clear statuses:

- uploaded
- extracted
- source checked
- matched
- professionally reviewed
- issue identified
- incomplete
- expired

---

# 22. Land Records / Government Data

The platform can integrate relevant government/state land-record systems where legally and technically available.

State systems vary.

The platform should never promise universal automated title verification.

The product should communicate:

> Evidence and document intelligence, not legal title insurance.

---

# 23. Standards

Inspection workflows should reference appropriate:

- National Building Code of India
- BIS standards
- CPWD practices
- specialist engineering practices

Create a proprietary:

## Property Condition Taxonomy

Each defect should have:

- defect category
- severity
- evidence requirement
- recommended action
- escalation criteria
- professional-review requirement
- reinspection requirement

---

# 24. AI Strategy

AI is an enabling layer, not the final trust authority.

Three broad levels:

## Level 1 — Visual AI

- image understanding
- room detection
- object detection
- visual classification
- virtual staging
- style transformation

## Level 2 — Spatial AI

- floor-plan interpretation
- approximate dimensions
- room relationships
- furniture placement
- spatial visualization

## Level 3 — Property Intelligence AI

- inspection summarization
- report drafting
- evidence retrieval
- cost mapping
- Passport Q&A
- buyer-property matching
- decision support
- recommendations

## AI Designer (uses Levels 1 and 2)

- prompt-to-design for rooms, interiors and whole homes
- conceptual renders and photo restyling
- furniture placement, lighting plans, modular kitchen and wardrobe layouts

Uses third-party models through APIs initially. A custom-trained model is a late-stage option after revenue (Section 137.17).

Human:

> Inspects, verifies, approves, certifies where professionally appropriate.

AI:

> Recommends, summarizes, estimates, retrieves, visualizes.

---

# 25. AI Evaluation

Create a golden dataset.

Track:

- critical-finding recall
- false-positive rate
- citation/evidence accuracy
- cost-estimate error
- hallucination rate
- reviewer edit rate
- time saved
- latency
- token usage
- cost per workflow

Critical release gates should exist.

If critical-finding recall or evidence accuracy regresses, the affected AI workflow should not be released.

Customer-facing inspection conclusions should require human approval until validation is sufficiently strong.

---

# 26. AI Token Optimization

AI optimization is a first-class engineering requirement.

Every AI request should track:

```text
AI Request
├── Model
├── Input Tokens
├── Output Tokens
├── Cached Tokens
├── Latency
├── Cost
├── Context Size
├── Retrieval Size
├── Result Quality
└── User / Service / Feature
```

Optimize:

- prompt length
- retrieved context
- model selection
- context windows
- tool calls
- duplicate requests
- output size
- caching
- batching
- model routing

Use the least expensive model that meets the quality requirement.

Example:

```text
Simple extraction
    ↓
Small / Fast Model

Moderate reasoning
    ↓
Mid-tier Model

Complex property reasoning
    ↓
Advanced Model

High-risk professional workflow
    ↓
Advanced Model + Human Review
```

Do not optimize purely for token count.

Optimize for:

> **Quality-adjusted cost and latency.**

---

# 27. AI Context Optimization

Avoid repeatedly sending the entire Property Passport.

Bad:

```text
20,000-token Passport
       ↓
LLM
```

Better:

```text
User Question
    ↓
Intent Detection
    ↓
Relevant Property Data
    ↓
Relevant Evidence
    ↓
Relevant Documents
    ↓
Small Context
    ↓
LLM
```

Use:

- semantic retrieval
- hybrid search
- reranking
- metadata filtering
- context compression
- structured summaries
- property-version awareness

---

# 28. AI Caching

Cache safe-to-reuse AI results using an input fingerprint based on:

```text
Property Version
+
Relevant Evidence Version
+
Prompt Version
+
Model Version
+
Knowledge Version
```

If the underlying property information has not changed, avoid unnecessary regeneration.

---

# 29. 3D / Digital Twin

Digital twins are strategically valuable but should not be the first development priority.

Recommended:

### Phase 1

Integrate proven scanning / 3D technology.

### Phase 2

Build proprietary:

- property ingestion
- floor-plan extraction
- AI scene understanding
- design overlays
- renovation scenarios

### Phase 3

Develop a proprietary property digital-twin layer if demand justifies it.

Potential uses:

- walkthrough
- measurement
- room selection
- renovation preview
- furniture placement
- maintenance
- service history
- remote inspection

The AI Designer (Section 137) reuses the same spatial data. Room dimensions captured during inspection should be stored as structured values so they can later feed reports and design.

---

# 30. Marketplace Strategy

Do not start with a national marketplace.

The initial product should accept properties from:

- any property portal
- broker
- seller
- developer
- personal network

The platform does not need inventory to prove the initial value proposition.

Later:

> Marketplace of understood / verified / intelligence-backed properties.

Rather than:

> Marketplace with more listings.

---

# 31. Long-Term Marketplace Concept

Eventually a property listing can expose:

```text
Overview
3D Tour
Floor Plan
Photos
Location
Property Health
Documents
Price / Valuation
Total Cost
AI Design
Renovation Estimate
Financing
Insurance
Services
Investment Analysis
Contact / Buy
```

This becomes a fundamentally richer property experience.

---

# 32. Multiple Frontend Applications

> **v2.2:** the application list and phasing are in **Section 140** (Workforce web: operations + admin) and **Section 141** (Android and iOS apps). Inspectors use a web app inside Workforce until the native inspector app ships.

The platform should use multiple specialized frontend applications.

Important distinction:

> These are **frontend applications / experience surfaces**, not frontend microservices.

Architecture:

```text
                    EXPERIENCE LAYER
                         │
        ┌────────────────┼────────────────┐
        │                │                │
   Public Web       Inspector App    Operations
        │                │                │
        └────────────────┼────────────────┘
                         ↓
                    BFF LAYER
        ┌────────────────┼────────────────┐
        │                │                │
    Public BFF      Workforce BFF     Partner BFF
                         ↓
                  DOMAIN PLATFORM
                         ↓
             EVENT + DATA PLATFORM
```

---

# 33. Public Web

Potential:

`www.platform.com`

Users:

- buyers
- sellers
- customers

Features:

- property intake
- inspection purchase
- report
- Passport
- document upload
- cost analysis
- renovation
- service requests
- payments
- account

Buyer/seller experiences can initially be role-based within one public application rather than separate codebases.

---

# 34. Inspector Mobile

This should be one of the most important applications.

Features:

- assigned jobs
- offline checklist
- camera
- photos
- videos
- measurements
- findings
- evidence capture
- signatures
- synchronization
- location information where appropriate
- job workflow

Strategic idea:

> The inspector application becomes a structured sensor network for the Property Intelligence Platform.

---

# 35. Operations Web

> **v2.2:** built as the **Workforce web app** (`frontend/workforce`) with an admin panel — see Section 140.

Potential:

`ops.platform.com`

Features:

- properties
- inspections
- inspectors
- customers
- reports
- QA
- payments
- refunds
- providers
- complaints
- evidence
- AI review
- audit
- operational dashboards

---

# 36. Customer Mobile

Phase 2.

Features:

- property management
- booking
- reports
- Passport
- quotes
- project tracking
- notifications
- service requests

---

# 37. Vendor Portal

Phase 3.

Features:

- leads
- quotes
- projects
- milestones
- invoices
- completion evidence
- warranties

---

# 38. Professional Portal

For:

- engineers
- architects
- legal professionals
- inspectors
- reviewers

Capabilities:

- assigned reviews
- evidence
- professional decisions
- review notes
- approvals
- audit trail

---

# 39. Enterprise Portal

Phase 4.

For:

- developers
- property managers
- institutional owners
- large real-estate businesses

Capabilities:

- portfolio intelligence
- inspection programs
- asset condition
- maintenance
- projects
- analytics
- reporting

---

# 40. Frontend Monorepo

> **v2.2:** the actual repository layout is `frontend/{figma,v0,workforce}`, `mobile/{inspector,customer}` (planned), `packages/domain`, `backend/{monolith,microservices}`, `devops/` — see ADR-001, ADR-003 and Section 140.7.

Recommended:

```text
property-platform/
│
├── apps/
│   ├── public-web/
│   ├── customer-mobile/
│   ├── inspector-mobile/
│   ├── operations-web/
│   ├── vendor-portal/
│   └── enterprise-portal/
│
├── packages/
│   ├── design-system/
│   ├── auth/
│   ├── api-client/
│   ├── permissions/
│   ├── telemetry/
│   ├── maps/
│   ├── file-upload/
│   └── shared-types/
│
└── services/
    ├── identity/
    ├── property/
    ├── inspection/
    ├── evidence/
    ├── documents/
    ├── ai/
    ├── reports/
    ├── passport/
    ├── cost/
    ├── decision/
    └── transformation/
```

Shared frontend platform should contain:

- design system
- design tokens
- authentication
- authorization
- API client
- error handling
- telemetry
- analytics
- feature flags
- localization
- file upload
- notifications
- maps
- shared components

---

# 41. BFF Architecture

BFF = Backend for Frontend.

Recommended:

```text
Public
 ├── Customer Web
 └── Customer Mobile
      ↓
 Public BFF

Workforce
 ├── Inspector
 ├── QA
 └── Operations
      ↓
 Workforce BFF

Partners
 ├── Vendor
 ├── Professional
 └── Enterprise
      ↓
 Partner BFF

      ↓

Shared Domain Services
```

BFF responsibilities:

- client-specific composition
- authentication context
- routing
- DTO shaping
- response aggregation
- API boundary permissions

Business-domain rules remain in domain services.

---

# 42. Backend Architecture

The backend should use custom microservices organized around business capabilities.

The proposed technology stack includes:

- Spring Boot
- ASP.NET Core
- Django
- FastAPI
- Node.js

But the key principle is:

> **Business domains define service boundaries; technology is selected after.**

Do not create five technology stacks simply for the sake of using five frameworks.

**v2.1 decision — MVP backend:** the polyglot service map in Sections 43–47 and Appendix A is the **target state**, not the MVP build. The MVP is a **modular monolith in one backend language**, with the bounded contexts as internal modules that each own their schema. A module becomes a separate service, possibly in another technology, only when Section 109's criteria are met (independent scaling, independent deployment, team ownership, security isolation, or a clear technology advantage). The MVP language is an open decision: choose the one the founding team can ship and hire for fastest, and record it as ADR-001.

---

# 43. Spring Boot

Primary enterprise/core business services:

- Property
- Inspection
- Passport
- Workflow
- Transformation / Projects
- Decision domain where transactional orchestration is required

Why:

- enterprise-grade ecosystem
- transaction management
- resilience
- mature distributed systems tooling
- strong operational characteristics

---

# 44. ASP.NET Core

Platform / gateway / security-oriented services:

- API Gateway / BFF
- identity integration
- authorization
- tenant management
- partner access
- audit services
- platform services where appropriate

---

# 45. Django

Use Django where its strengths are most useful:

- operations
- administration
- document management
- property intelligence backoffice
- partner management
- configuration-heavy business applications

Do not use Django simply because it can expose REST APIs.

---

# 46. FastAPI / Python

AI and intelligence services:

- AI orchestrator
- visual AI
- document AI
- report AI
- cost intelligence
- recommendation systems
- ML models
- evidence intelligence

---

# 47. Node.js

Use for integration and realtime-heavy workflows where justified:

- integrations
- webhooks
- notifications
- communication
- realtime
- payment webhook orchestration
- external API adapters

Important:

> Node should not be introduced merely because it is available.

---

# 48. Avoid Distributed Call Chains

Do not create:

```text
Spring
  ↓
Django
  ↓
FastAPI
  ↓
Node
  ↓
ASP.NET
```

Instead:

- REST/gRPC for immediate communication
- Kafka/Redpanda for asynchronous business events
- BFF for experience-specific composition

---

# 49. Event-Driven Architecture

Potential event backbone:

- Kafka
- or Redpanda

Business events:

```text
PropertyCreated
PropertyUpdated
InspectionRequested
InspectionScheduled
InspectionStarted
InspectionCompleted
EvidenceUploaded
FindingCreated
FindingVerified
DocumentUploaded
DocumentExtracted
DocumentReviewRequired
ReportGenerated
ReportApproved
ReportDelivered
CostEstimateGenerated
VendorQuoteReceived
QuoteAccepted
ProjectCreated
ProjectCompleted
WarrantyRegistered
PassportUpdated
DesignCreated
DesignVersionSaved
DesignShared
TemplatePublished
DesignReviewRequested
DesignApprovedForQuote
```

Events represent **business facts**, not raw database rows.

At MVP, business events may be delivered in-process or through a simple durable queue, using the transactional outbox. Introduce Kafka/Redpanda when there are several independent consumers or volume requires it. Event names and schemas stay the same, so the move is a transport change, not a redesign.

---

# 50. Distributed-System Patterns

Use:

- transactional outbox
- idempotent consumers
- event versioning
- retries
- dead-letter queues
- saga/process managers
- eventual consistency
- strong consistency within a service transaction
- selective CQRS
- read models

Do not use distributed transactions everywhere.

---

# 51. Data Architecture

Do not give every service access to one giant database.

Logical ownership:

```text
Property DB
Inspection DB
Evidence DB
Document DB
Passport DB
Project DB
Identity DB
```

At MVP, these can share a PostgreSQL cluster while preserving logical schema/ownership boundaries.

Later, physically separate databases where:

- scale requires it
- team ownership requires it
- workload characteristics diverge
- compliance requires it

---

# 52. Primary Storage

### PostgreSQL

Use for transactional data.

### Object Storage

Use for:

- photos
- videos
- PDFs
- contracts
- invoices
- reports
- inspection media

Example:

```text
object://property/{propertyId}/
    documents/
    inspections/
    evidence/
    reports/
    projects/
    warranties/
```

### Redis

Use for:

- caching
- short-lived state
- rate limiting
- session-related data where appropriate

### OpenSearch

Later for:

- property search
- operational search
- read models
- analytics-oriented retrieval

### Vector Search

For:

- AI retrieval
- semantic search
- evidence retrieval
- document intelligence

### Analytics Warehouse

Later for:

- business analytics
- cost intelligence
- model training
- portfolio analytics

---

# 53. MVP Backend Services

Recommended initial **modules** (inside the MVP modular monolith — see Section 42):

1. Identity Service
2. Property Service
3. Inspection Service
4. Evidence Service
5. Document Service
6. Report Service
7. AI Service
8. Operations Service
9. Notification / Integration Service
10. Payment Service

Passport can initially be a controlled module around the Property/Lifecycle domain and become a separate service after boundaries are validated.

Cost Intelligence can initially be part of AI/Intelligence.

---

# 54. Service Boundary Principle

For every service define:

```text
What does it own?
What does it NOT own?
What business rules does it own?
What data does it persist?
What APIs does it expose?
What events does it publish?
What events does it consume?
What consistency does it require?
```

This must be documented before coding.

---

# 55. Development Architecture Sequence

Do not immediately start writing microservices.

Recommended order:

```text
SYSTEM DESIGN
      ↓
DOMAIN / BOUNDED CONTEXT DESIGN
      ↓
MICROSERVICE BOUNDARIES
      ↓
DATABASE + ERD
      ↓
EVENT / KAFKA ARCHITECTURE
      ↓
API / OPENAPI
      ↓
AI ARCHITECTURE
      ↓
SECURITY
      ↓
CLOUD / KUBERNETES
      ↓
APPLICATION DEVELOPMENT
```

---

# 56. Domain & Bounded Context Design

This is the next critical architecture document.

It must answer:

1. Canonical Property entity
2. Ownership of every important property field
3. Ownership of every business rule
4. Aggregates
5. Service boundaries
6. Database ownership
7. APIs
8. synchronous communication
9. events
10. Kafka topics
11. event schemas
12. MVP vs later services

Potential bounded contexts:

- Identity
- Property
- Inspection
- Evidence
- Documents
- Intelligence
- Reports
- Cost
- Decision
- Passport
- Transformation
- Partners
- Payments
- Notifications
- Design (AI Designer, templates, interiors — later phase; Section 137)

---

# 57. Security Architecture

Security should be designed from the beginning.

The platform may handle:

- identity documents
- property documents
- ownership information
- financial information
- loan information
- insurance information
- photos/videos
- inspection records
- invoices
- contracts

Required capabilities:

- authentication
- authorization
- RBAC
- scoped permissions
- tenant isolation
- encryption
- key management
- secrets management
- audit logging
- data classification
- consent management
- data retention
- deletion workflows
- vendor controls
- incident response

---

# 58. Role Model

Potential roles:

```text
Customer
Seller
Buyer
Inspector
Inspector Lead
QA Reviewer
Operations
Engineer
Architect
Legal Professional
Vendor
Vendor Manager
Enterprise User
Platform Admin
Security Admin
```

Use scoped permissions rather than simply broad role flags.

---

# 59. Privacy

The platform should comply with the Digital Personal Data Protection Act, 2023 (DPDP Act), its rules, and any other applicable Indian requirements, and establish:

- consent
- purpose limitation
- data minimization
- access controls
- encryption
- retention policies
- deletion processes
- auditability
- vendor controls
- incident management
- consent-based Passport sharing
- opt-in, anonymised consent before designs, media or edits are used as AI training data

Unnecessary personally identifiable information should be redacted from evidence where possible.

Floor plans and interior photos of identifiable homes are security-sensitive. Never publish them (for example as shared design templates) without explicit consent and anonymisation.

---

# 60. Observability

Every service should expose:

- logs
- metrics
- traces
- business metrics
- health checks
- dependency status

Use OpenTelemetry as a cross-platform telemetry strategy.

Important metrics:

### Platform

- request rate
- latency
- error rate
- saturation

### Business

- inspections completed
- report turnaround
- report correction rate
- quote attachment
- conversion
- refund rate

### AI

- latency
- token usage
- cost
- model distribution
- quality score
- hallucination rate
- human correction rate

---

# 61. Performance & Optimization Engineering

Optimization is a first-class engineering pillar.

It applies to:

- software
- infrastructure
- database
- networking
- frontend
- APIs
- event systems
- AI inference
- AI token usage
- cloud cost

Lifecycle:

```text
BUILD
 ↓
MEASURE
 ↓
PROFILE
 ↓
IDENTIFY BOTTLENECK
 ↓
OPTIMIZE
 ↓
LOAD TEST
 ↓
QUALITY TEST
 ↓
COST TEST
 ↓
DEPLOY
 ↓
MONITOR
 ↓
CONTINUOUS OPTIMIZATION
```

---

# 62. Frontend Performance

Optimize:

- bundle size
- lazy loading
- route-level code splitting
- image optimization
- video delivery
- caching
- CDN
- rendering
- network calls
- Core Web Vitals
- offline behavior for Inspector App

Set performance budgets.

---

# 63. Backend Performance

Optimize:

- API latency
- connection pooling
- database queries
- concurrency
- caching
- asynchronous processing
- service communication
- serialization
- payload size

Use profiling before optimization.

Do not prematurely optimize based on assumptions.

---

# 64. Database Optimization

Include:

- query profiling
- indexing
- proper constraints
- connection management
- partitioning when justified
- read replicas where justified
- caching
- archival strategy
- schema optimization
- data lifecycle management

Every major query should have performance expectations.

---

# 65. Event-System Optimization

Optimize:

- Kafka partitioning
- consumer groups
- batching
- payload sizes
- compression
- retention
- producer efficiency
- consumer lag
- retry behavior
- dead-letter queues

Events should contain enough information for useful processing without becoming enormous.

---

# 66. Infrastructure Optimization

Optimize:

- CPU
- memory
- autoscaling
- Kubernetes resource requests/limits
- storage
- CDN
- network transfer
- database sizing
- cache sizing

Track cloud spend as an engineering metric.

---

# 67. AI Performance

Optimize:

- inference latency
- model selection
- batching
- caching
- asynchronous workflows
- GPU utilization
- model routing
- retrieval size
- context size

Critical AI workflows should have explicit latency and quality targets.

---

# 68. Cloud / Infrastructure

Recommended production direction:

- AWS or equivalent major cloud
- Kubernetes when operational complexity justifies it
- managed PostgreSQL
- S3-compatible object storage
- managed Kafka
- Redis
- OpenSearch
- CDN
- WAF
- KMS
- Secrets Manager
- centralized observability

Do not start with excessive Kubernetes complexity.

Recommended:

```text
Development
    ↓
Docker Compose / Local Environment
    ↓
Controlled Staging
    ↓
Production Platform
```

Kubernetes should be introduced when the operational and scaling requirements justify it.

---

# 69. CI/CD

Recommended pipeline:

```text
Developer
 ↓
Pull Request
 ↓
Lint
 ↓
Unit Tests
 ↓
Static Analysis
 ↓
Security Scan
 ↓
Build
 ↓
Integration Tests
 ↓
Contract Tests
 ↓
AI Evaluation where applicable
 ↓
Performance Checks
 ↓
Container Build
 ↓
Staging
 ↓
Smoke Tests
 ↓
Approval
 ↓
Production
```

Use automated rollback.

---

# 70. Testing Strategy

Testing layers:

- unit tests
- integration tests
- component tests
- contract tests
- end-to-end tests
- API tests
- mobile tests
- visual regression
- accessibility
- load testing
- stress testing
- security testing
- chaos testing where justified
- AI regression testing

Critical property workflows should have strong end-to-end coverage.

---

# 71. Inspector App Reliability

The Inspector App should support:

- offline-first checklist behavior
- local media queue
- resumable uploads
- background synchronization
- conflict handling
- upload retry
- evidence integrity
- device storage management

This is important because inspection environments may have poor network connectivity.

---

# 72. Property Media Architecture

Media can become one of the largest data and cost drivers.

Use:

- object storage
- multipart uploads
- resumable uploads
- compression
- thumbnails
- transcoding
- lifecycle policies
- CDN
- signed URLs
- access expiration
- deduplication where safe

Do not move large media through backend APIs unnecessarily.

---

# 73. AI / Media Processing Pipeline

Potential:

```text
Inspector Capture
      ↓
Object Storage
      ↓
Media Validation
      ↓
Thumbnail / Transcoding
      ↓
AI Analysis
      ↓
Evidence Extraction
      ↓
Human Review
      ↓
Finding
      ↓
Property Intelligence
```

This should be asynchronous.

---

# 74. Reliability Model

Use:

- timeouts
- retries with backoff
- circuit breakers
- idempotency
- rate limits
- bulkheads
- dead-letter queues
- graceful degradation
- health checks

Example:

If AI is unavailable:

```text
Inspection
 ↓
Evidence Capture
 ↓
Manual Workflow Continues
 ↓
AI Processing Later
```

The core property inspection workflow should not completely fail because an AI model is unavailable.

---

# 75. Data Consistency

Use strong consistency where needed:

- payments
- critical state transitions
- transactional ownership inside a service

Use eventual consistency for:

- search
- analytics
- AI enrichment
- Passport projections
- notifications
- reporting read models

---

# 76. Product Development Phases

## Phase 0 — Validation

Time:

~90 days

Validate:

- customers pay
- report changes decisions
- inspection economics
- quality
- service demand
- Passport value
- AI time savings
- partner interest

---

# 77. Phase 0 Weeks 1–2

Define:

- target customer
- initial geography
- inspection checklist
- report format
- pricing hypotheses
- legal/data consent language
- quality standards
- inspector profile
- pricing hypotheses (actual ₹ price points to test)
- numeric go/no-go thresholds (Section 138.4)
- professional indemnity insurance and inspector qualification policy
- seller access and consent process

Interview:

- buyers
- sellers
- brokers
- inspectors
- professionals
- home-loan officers / bank technical valuers
- property lawyers

---

# 78. Phase 0 Weeks 3–6

Run:

- inspector recruitment
- 5–10 paid inspections
- actual inspector time tracking
- report production
- operational cost measurement
- initial cost database
- legal/regulatory consultation

---

# 79. Phase 0 Weeks 7–10

Run:

- 15–30 pilot reports
- pricing experiments
- report bundles
- repair quote attachment
- seller interviews
- Passport experiments
- lender discussions
- insurance discussions

---

# 80. Phase 0 Weeks 11–13

Measure:

- contribution margin
- CAC
- report correction rate
- customer decision impact
- service attachment
- inspector productivity
- turnaround time
- trust
- city economics

Then:

```text
BUILD
PIVOT
STOP
```

---

# 81. BUILD Criteria

Each criterion below must be measured against a numeric threshold fixed before the pilots start (Section 138.4).

Build if:

- customers pay
- contribution margin is positive or clearly approaching positive without subsidy
- inspection quality is acceptable
- reports influence decisions
- operations are repeatable
- trust is strong
- service attachment has evidence
- no major regulatory blocker exists

---

# 82. PIVOT Criteria

Pivot if:

- report is valuable but price is too low
- inspection is useful but operationally expensive
- another segment has stronger willingness to pay
- sellers value Passport more than buyers
- B2B economics are stronger

---

# 83. STOP Criteria

Stop if:

- customers consistently refuse to pay
- economics are structurally negative
- quality cannot be controlled
- liability cannot be managed
- report has little decision value
- operational model cannot scale

---

# 84. MVP Product

Initial MVP should focus on:

```text
Property Intake
     ↓
Inspection
     ↓
Evidence
     ↓
Report
     ↓
Decision Support
```

Core features:

### Customer

- property submission
- inspection booking
- payment
- report
- evidence
- findings
- basic cost intelligence
- property Passport basics

### Inspector

- jobs
- checklist
- evidence
- findings
- offline support
- submission

### Operations

- scheduling
- inspector management
- QA
- report approval
- customer support
- payments/refunds

### AI

- evidence organization
- report drafting
- document extraction
- basic image understanding
- summarization

---

# 85. What NOT to Build Initially

Do not initially build:

- national marketplace
- lending platform
- insurance marketplace
- contractor workforce
- proprietary scanning hardware
- autonomous structural diagnosis
- automated legal title certification
- nationwide property management
- land aggregation engine
- redevelopment marketplace
- investment marketplace
- the full AI Designer / Interior Design Studio (Section 137; only a low-cost concept test may run earlier)
- custom-trained AI models

These can be future phases.

---

# 86. Commercial Model

## Phase 1

- Property Health Report fee
- qualified service referrals where appropriate

## Phase 2

- Sell-Ready package
- Passport
- advanced inspections
- document review coordination

## Phase 3

- renovation/service commissions
- project management
- warranty/maintenance
- AI Designer premium features and professional design consultations
- disclosed referrals for modular kitchen, wardrobe and interior quotes

## Phase 4

- finance referral economics
- insurance economics under appropriate regulated structure

## Phase 5

- property management
- investor products
- developer/institutional products
- B2B analytics

---

# 87. Unit Economics

Core equation:

```text
Revenue per Report
− Inspector Cost
− Travel
− Specialist Cost
− QA / Reinspection
− AI / Software
− Payment Cost
− Support
− Refund / Dispute Allowance
=
Contribution Margin
```

Important principle:

> The report itself should become economically viable.

Do not depend on future commissions to hide a structurally unprofitable inspection product.

---

# 88. Quality Economics

Track:

- inspector utilization
- inspection duration
- report generation time
- QA time
- travel cost
- reinspection rate
- customer support
- refunds
- correction rate

Build city-level economics.

---

# 89. Provider Network

Long-term providers should have:

- KYC/business verification
- credentials
- service categories
- geographic coverage
- pricing bands
- ratings
- completion rate
- cancellation rate
- complaint rate
- rework rate
- warranty performance

Create:

> **Provider Reliability Score**

Do not rely only on star ratings.

---

# 90. Dispute Resolution

Workflow:

```text
Complaint
 ↓
Evidence Collection
 ↓
Provider Response
 ↓
Platform Review
 ↓
Inspection if Required
 ↓
Resolution
 ↓
Refund / Correction / Warranty
 ↓
Case Closure
```

This becomes important as transformation services expand.

---

# 91. UX Philosophy

The product should feel closer to:

> **Apple + Airbnb + Notion + modern banking**

than a traditional property portal.

Design goals:

- premium
- calm
- trustworthy
- evidence-oriented
- visual
- immersive
- understandable
- fast
- transparent

Avoid overwhelming users with raw technical information.

---

# 92. Customer Journey

Long-term:

```text
Discover
   ↓
Shortlist
   ↓
Compare
   ↓
Inspect
   ↓
Understand Documents
   ↓
Value
   ↓
Calculate Total Cost
   ↓
Negotiate
   ↓
Finance
   ↓
Protect
   ↓
Buy
   ↓
Transform
   ↓
Move In
   ↓
Maintain
   ↓
Resell
```

The Property Passport persists throughout this lifecycle.

---

# 93. Data Flywheel

Potential long-term dataset:

```text
Property
  ↓
Condition
  ↓
Defect
  ↓
Recommended Work
  ↓
Vendor Quote
  ↓
Actual Cost
  ↓
Completion
  ↓
Post-Work Inspection
  ↓
Warranty
  ↓
Future Condition
```

This can eventually improve:

- cost estimates
- maintenance prediction
- service matching
- negotiation
- risk models
- valuation
- insurance risk models

---

# 94. Strategic Moat

Do not assume:

> Passport = moat

A stronger long-term hypothesis is:

```text
Property Intelligence Dataset
+
Property Passport
+
Trusted Professional Network
+
Evidence Graph
+
Cost Intelligence
=
Potential Defensible Platform
```

This moat must be proven through real usage.

---

# 95. Frontend Rollout

> **v2.2 rollout:** customer web (exists) → Workforce W1 → backend W1 + connection → inspector mobile (M1) → Workforce W2 → customer mobile (M2) → Workforce W3. Details in Sections 140.5, 140.9 and 141.

### Phase 1

1. Public Web
2. Inspector Mobile
3. Operations Web

For Phase 0 these can be minimal: a report template, a simple inspector capture tool (mobile web / PWA or a structured form), and a spreadsheet-backed operations workflow. Build native apps only after the pilot proves the workflow.

### Phase 2

4. Customer Mobile

### Phase 3

5. Vendor Portal
6. Professional Portal

### Phase 4

7. Enterprise Portal

Do not launch six applications simultaneously.

---

# 96. Backend Rollout

### Stage 1 (modules within the MVP modular monolith)

- Identity
- Property
- Inspection
- Evidence
- Document
- Report
- AI
- Operations
- Payment
- Notification

### Stage 2

- Passport
- Cost Intelligence
- Decision Engine
- Partner

### Stage 3

- Transformation
- Vendor
- Professional
- Design (AI Designer & Interior Studio)

### Stage 4

- Finance integrations
- Insurance integrations
- Enterprise

---

# 97. Development Team Structure

A potential organization:

## Product / Domain

- Product Lead
- Product Designer
- Domain Specialist

## Frontend

- Web engineers
- Mobile engineer
- Design-system engineer

## Backend

- Spring engineers
- .NET/platform engineer
- Django/admin engineer
- integration engineer

## AI/Data

- AI engineer
- ML engineer
- data engineer
- evaluation engineer

## Platform

- DevOps/SRE
- security engineer
- cloud/platform engineer

## Domain Operations

- inspection operations
- QA
- professional reviewers
- customer support

The team can be much smaller for MVP; avoid staffing for the final platform before validation.

---

# 98. Repository Strategy

Recommended monorepo for frontend/shared contracts:

```text
/apps
/packages
/services
/infrastructure
/docs
```

Backend services can initially be in a controlled monorepo or multiple repositories depending on team size.

The choice should follow team ownership rather than ideology.

---

# 99. Shared Engineering Platform

Create shared infrastructure for:

- authentication
- authorization
- API standards
- OpenAPI
- error format
- logging
- tracing
- metrics
- feature flags
- configuration
- secrets
- service templates
- deployment
- CI/CD
- event contracts
- design system

This prevents every microservice team from reinventing infrastructure.

---

# 100. API Standards

Standardize:

- REST
- gRPC where useful
- OpenAPI
- versioning
- pagination
- filtering
- sorting
- validation
- idempotency
- error codes
- correlation IDs
- rate limits
- authorization

BFF APIs should be designed around frontend needs rather than blindly exposing domain database structures.

---

# 101. Event Standards

Every event should define:

```text
event_id
event_type
event_version
occurred_at
producer
aggregate_id
correlation_id
causation_id
payload
```

Events must be versioned.

Consumers must be idempotent.

---

# 102. Architecture Governance

Maintain:

- Architecture Decision Records
- domain ownership map
- API catalog
- event catalog
- database ownership map
- threat models
- data classification
- runbooks
- SLOs
- production readiness checklists

Major technology changes should have documented decisions.

---

# 103. Performance Governance

For every important workflow define:

- target latency
- throughput
- error budget
- cost budget
- AI token budget
- quality threshold

Example:

```text
Property Report
├── API latency target
├── Report generation target
├── AI token budget
├── AI cost budget
├── quality threshold
└── human QA requirement
```

Optimization becomes measurable instead of subjective.

---

# 104. FinOps

Track:

- cloud cost per customer
- cloud cost per inspection
- storage cost per property
- AI cost per report
- AI cost per customer
- database cost
- network cost
- CDN cost
- cost by service

Eventually:

> Cost per successful customer outcome

may be more meaningful than raw infrastructure cost.

---

# 105. AI Cost Governance

Create dashboards:

```text
AI Cost
├── Model
├── Feature
├── Customer
├── Property
├── Workflow
├── Tokens
├── Cached Tokens
├── Latency
└── Quality
```

Identify expensive AI features.

Introduce budgets and alerts.

---

# 106. Product Analytics

Track:

### Acquisition

- visitor → lead
- lead → inspection
- CAC

### Product

- report completion
- report views
- decision changes
- Passport activation
- service attachment

### Operations

- inspection duration
- report turnaround
- correction rate
- inspector utilization

### Economics

- revenue
- contribution margin
- refund rate
- service revenue

---

# 107. Important Business Metrics

Core metrics:

```text
Paid Inspection Conversion
Report Completion Rate
Report Delivery Time
Customer Decision Impact
Inspection Contribution Margin
Inspector Utilization
Report Correction Rate
Service Attachment Rate
Passport Adoption
Repeat Usage
Customer Trust Score
```

---

# 108. Key Risks

## Product risk

Customers may not pay.

Mitigation:

- paid pilots
- pricing tests
- segment tests

## Operational risk

Inspection quality may vary.

Mitigation:

- training
- standardized taxonomy
- QA
- evidence requirements
- calibration

## AI risk

AI may hallucinate or miss critical findings.

Mitigation:

- human review
- evaluation datasets
- confidence
- evidence linkage
- release gates

## Legal risk

Incorrect legal/structural claims.

Mitigation:

- clear boundaries
- professional review
- disclaimers
- regulatory counsel

## Distributed-system risk

Too many microservices too early.

Mitigation:

- bounded contexts
- modular architecture
- minimum viable service count

## Cost risk

AI, storage and infrastructure can become expensive.

Mitigation:

- budgets
- caching
- compression
- model routing
- observability

## Market-access risk

Buyers often pay a token amount before due diligence, sellers or brokers must allow access, and brokers may resist an independent report that weakens the asking price.

Mitigation:

- fast turnaround (target to be validated in Phase 0)
- seller-commissioned "Sell-Ready" reports as an alternative channel
- partnerships with property lawyers and home-loan advisers who meet buyers at the decision point
- broker-friendly framing tests (a report that speeds up a sale)

## Substitute and competition risk

Many buyers believe the bank's technical and legal checks for a home loan already cover the property. Established interior companies already offer design tools.

Mitigation:

- explain clearly what a lender's check does and does not cover
- position the AI Designer on condition-aware, neutral design rather than design tooling alone
- complete a competitor and substitute analysis in Phase 0

## Liability risk

A missed defect or an overstated finding can lead to claims.

Mitigation:

- professional indemnity insurance before the first paid inspection
- defined inspector qualifications; structural observations reviewed or signed by a qualified engineer
- clear scope, limitations and "not assessed" disclosures in every report
- legal review of report and design terms

## Data-source risk

Parsing listings from property portals may breach those portals' terms of service.

Mitigation:

- treat URL parsing as a legal question before building it
- manual entry and user-supplied details always available
- licensed data sources or partnerships where possible

---

# 109. Architectural Principle: Modular First, Distributed When Justified

Microservices should be used where they provide:

- independent scaling
- independent deployment
- clear ownership
- security isolation
- technology specialization
- organizational autonomy

Do not split a service merely because a domain name exists.

A well-designed modular service is better than a badly designed microservice.

For the MVP this means a modular monolith (Section 42).

---

# 110. Architectural Principle: Domain First

The order is:

```text
Business Capability
       ↓
Bounded Context
       ↓
Aggregate
       ↓
Data Ownership
       ↓
API / Events
       ↓
Technology
```

Never:

```text
Framework
 ↓
Service
 ↓
Find a reason for it
```

---

# 111. Architectural Principle: Evidence First

The platform should be able to answer:

> “How do you know this?”

for important customer-facing claims.

That means:

```text
Claim
 ↓
Evidence
 ↓
Source
 ↓
Verification
 ↓
Confidence
```

This principle should influence:

- database
- AI
- reports
- Passport
- UI
- audit
- legal workflows

---

# 112. Architectural Principle: Human + AI

AI should not replace professional accountability where professional judgment is required.

```text
AI
├── Detect
├── Extract
├── Summarize
├── Recommend
└── Visualize

Human
├── Inspect
├── Verify
├── Approve
├── Certify where appropriate
└── Escalate
```

---

# 113. Architectural Principle: Async by Default for Expensive Work

Use asynchronous processing for:

- AI analysis
- video processing
- document OCR
- report generation
- image processing
- large exports
- analytics

Do not block customer-facing APIs unnecessarily.

---

# 114. Architectural Principle: Graceful Degradation

If an AI service is down:

```text
Inspection
 ↓
Evidence
 ↓
Manual Review
 ↓
Report
```

not:

```text
AI Down
 ↓
Entire Platform Down
```

The core workflow should remain usable.

---

# 115. Architecture Status

## Freeze

- strategic direction
- product direction
- architecture principles
- evidence-first philosophy
- Property ID
- multiple frontend applications
- BFF architecture
- domain-oriented backend
- performance/optimization as a first-class pillar

## Still Test

- pricing
- city
- business model
- inspector economics
- Passport willingness to pay
- exact MVP service boundaries
- exact technology split
- AI economics
- MVP backend language (ADR-001)
- AI Designer demand and cost per design session

## Later

- finance
- AI Designer & Interior Design Studio (beyond a concept test)
- custom-trained design model
- insurance
- marketplace expansion
- digital twin
- transformation marketplace
- property management
- enterprise analytics

---

# 116. Recommended Next Documents

The platform architecture should now progress through these documents:

```text
1. Master Product Plan
        ↓
2. System Design
        ↓
3. Domain & Bounded Context Design
        ↓
4. Service Boundary Specification
        ↓
5. Database Architecture + ERD
        ↓
6. Event Architecture + Kafka Topics
        ↓
7. API Architecture + OpenAPI
        ↓
8. AI Architecture
        ↓
9. Security Architecture
        ↓
10. Cloud / Kubernetes Architecture
        ↓
11. Frontend Architecture
        ↓
12. UX/UI Design System
        ↓
13. Software Development Plan
        ↓
14. QA / Testing Plan
        ↓
15. Observability + SRE Plan
        ↓
16. Performance & Optimization Plan
        ↓
17. CI/CD Plan
        ↓
18. MVP Implementation
```

---

# 117. Recommended Software Development Philosophy

The software development process should be:

```text
RESEARCH
 ↓
DOMAIN MODEL
 ↓
DESIGN
 ↓
PROTOTYPE
 ↓
VALIDATE
 ↓
IMPLEMENT
 ↓
TEST
 ↓
MEASURE
 ↓
OPTIMIZE
 ↓
DEPLOY
 ↓
OBSERVE
 ↓
ITERATE
```

Do not let framework enthusiasm drive product scope.

---

# 118. The MVP Development Loop

For every feature:

```text
Problem
 ↓
User Need
 ↓
Business Value
 ↓
Domain Model
 ↓
API
 ↓
UI
 ↓
Implementation
 ↓
Tests
 ↓
Observability
 ↓
Performance
 ↓
Security
 ↓
Release
 ↓
Measurement
```

---

# 119. Final Product Architecture

The long-term platform can be understood as:

```text
┌─────────────────────────────────────────────────────────────┐
│                     EXPERIENCE LAYER                        │
│                                                             │
│ Public Web │ Customer │ Inspector │ Operations │ Partners   │
│ Enterprise │ Professional │ Vendor                          │
└──────────────────────────┬──────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│                         BFF LAYER                            │
│                                                             │
│ Public BFF │ Workforce BFF │ Partner BFF │ Enterprise BFF   │
└──────────────────────────┬──────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│                       DOMAIN PLATFORM                       │
│                                                             │
│ Identity │ Property │ Inspection │ Evidence │ Documents     │
│ Reports │ Intelligence │ Cost │ Decision │ Passport         │
│ Transformation │ Partners │ Payments │ Notifications       │
└──────────────────────────┬──────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│                    EVENT / WORKFLOW LAYER                   │
│                                                             │
│ Kafka │ Outbox │ Saga │ Workflow │ Async Processing         │
└──────────────────────────┬──────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│                        AI PLATFORM                          │
│                                                             │
│ Vision │ Document AI │ LLM │ RAG │ ML │ Cost Intelligence  │
│ Evaluation │ Model Routing │ AI Cache │ AI Observability   │
└──────────────────────────┬──────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│                         DATA LAYER                          │
│                                                             │
│ PostgreSQL │ Object Storage │ Redis │ Search │ Vector DB    │
│ Analytics Warehouse │ Evidence Graph                       │
└──────────────────────────┬──────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│                    PLATFORM / CLOUD                         │
│                                                             │
│ Kubernetes │ CDN │ WAF │ KMS │ Secrets │ Observability     │
│ CI/CD │ Networking │ Backup │ Disaster Recovery             │
└─────────────────────────────────────────────────────────────┘
```

---

# 120. Final Strategic Architecture

The platform is ultimately not:

> “A property website.”

It is:

```text
                    PROPERTY
                       │
                       ▼
              PROPERTY INTELLIGENCE
                       │
        ┌──────────────┼──────────────┐
        ▼              ▼              ▼
     EVIDENCE       DOCUMENTS       CONDITION
        │              │              │
        └──────────────┼──────────────┘
                       ▼
                 DECISION ENGINE
                       │
          ┌────────────┼────────────┐
          ▼            ▼            ▼
       FINANCE      TRANSFORM     PROTECT
          │            │            │
          └────────────┼────────────┘
                       ▼
                PROPERTY PASSPORT
                       │
                       ▼
                LIFECYCLE HISTORY
                       │
                       ▼
                 FUTURE TRANSACTION
```

---

# 121. Core Strategic Moat Hypothesis

The strongest potential moat is not simply:

- listings
- AI
- inspection
- Passport
- marketplace

individually.

It is the combination:

```text
Real Property Data
+
Verified Evidence
+
Inspection Data
+
Professional Network
+
Cost Intelligence
+
Transformation History
+
Property Passport
+
Decision Intelligence
```

This creates a potential proprietary Property Intelligence Dataset.

That hypothesis must be validated rather than assumed.

---

# 122. The Most Important Experiment

Everything should ultimately answer one question:

> **Can real Indian resale buyers pay for an independent Property Health Report, and can it be delivered with positive contribution margin and trustworthy quality?**

If the answer is yes:

```text
Property Health Report
        ↓
Property Intelligence
        ↓
Property Passport
        ↓
Decision Engine
        ↓
Transformation
        ↓
Finance / Protection
        ↓
Lifecycle Management
        ↓
Marketplace / Enterprise
```

If the answer is no, the platform should pivot before investing heavily in the larger architecture.

---

# 123. Final Recommendation

The strategic direction should now be considered:

**STRATEGY — FREEZE**

**PRODUCT DIRECTION — FREEZE**

**ARCHITECTURE PRINCIPLES — FREEZE**

**MVP SCOPE — VALIDATE**

**PRICING — TEST**

**CITY — TEST**

**INSPECTOR ECONOMICS — TEST**

**PASSPORT VALUE — TEST**

**AI ECONOMICS — TEST**

**FULL MARKETPLACE — LATER**

**FINANCE — LATER**

**INSURANCE — LATER**

**DIGITAL TWIN — LATER**

**PROPERTY MANAGEMENT — LATER**

**MVP ARCHITECTURE — MODULAR MONOLITH (polyglot microservices = target state)**

**AI DESIGNER & INTERIOR STUDIO — LATER (concept test may run earlier)**

**CUSTOM-TRAINED AI MODEL — VERY LATE (after revenue)**

---

# 124. Immediate Next Step

The immediate next step is the **Phase 0 Operating Plan (Section 138)**, which needs little or no custom software. In parallel, the next technical artifact should be:

## Domain & Bounded Context Design

It should define, in implementation-level detail:

- Property aggregate
- Inspection aggregate
- Evidence aggregate
- Document aggregate
- Report aggregate
- Passport aggregate
- Project aggregate
- Cost model
- Decision model
- Partner model
- Identity model
- Payment model
- exact service ownership
- exact database ownership
- API boundaries
- event boundaries
- Kafka topics
- event schemas
- sync vs async communication
- consistency requirements
- MVP vs future boundaries

Only after this should production implementation begin. Figma design work and throwaway prototypes may continue in parallel; they are not production implementation.

---

# 125. Master Principle

The platform should always optimize for:

> **Trust + Evidence + Decision Quality + Customer Outcome**

and the engineering organization should optimize for:

> **Correctness + Reliability + Performance + Security + Maintainability + Cost Efficiency + AI Efficiency**

The goal is not to build the largest system.

The goal is to build the **smallest system capable of proving the largest valuable hypothesis**, while designing the architecture so that a successful product can grow into the full Property Intelligence Platform without requiring a fundamental rewrite.

---

# 126. December 2026 Research Update: Design and Coding Tools

**Research cut-off:** 5 December 2026  
**Purpose:** Update the workflow using current first-party documentation. Product capability statements below describe documented features, not a guarantee that every feature is enabled on every plan, seat, region, or client.

## 126.1 Executive research conclusion

The user's recent test is the most relevant product-specific signal: the Figma homepage result was substantially better than the v0-generated homepage. That does not prove Figma is universally better at visual design, but it is enough to change this project's workflow.

The recommended system is:

```text
PRODUCT STRATEGY + REQUIREMENTS
             ↓
       FIGMA DESIGN
  Visual direction, system, screens
             ↓
     APPROVED FIGMA FRAMES
             ↓
            v0
  Figma-aware frontend implementation
             ↓
    GIT REPOSITORY / BRANCH
             ↓
  OPENCODE / CLAUDE CODE / CODEX
  engineering, integration, tests, QA
             ↓
      REVIEWED APPLICATION
```

Use Figma to decide what the product should look and feel like. Use v0 to translate approved screens into a working frontend foundation. Use OpenCode, Claude Code, or Codex to work in the actual repository with architecture, integration, tests, reviews, and ongoing engineering controls.

The three coding agents are alternative execution tools, not three mandatory steps in a serial pipeline. Pick one as the primary agent for a task. Use another for an independent review or a separate worktree when useful. Do not let multiple agents edit the same working tree at the same time.

**v2.1 notes:**

- The project currently uses free plans of Figma and v0. Many capabilities described below (Figma's AI agent, Dev Mode, MCP access, credit-heavy v0 generation) may be limited or unavailable on free plans. Confirm what the account includes before relying on a capability, and spend limited credits on the highest-value screens first (Health Report, inspector capture).
- Save work outside the tools: export Figma frames and push v0 output to the canonical Git repository, even when incomplete.
- v0 is optional. If the chosen coding agent can read Figma directly (MCP or an official plugin, where supported for that client), Figma → coding agent is acceptable and removes a clean-up step. The approval gates in Section 128.2 apply either way.
- The vendor feature claims in this section were not re-verified for v2.1; check current vendor documentation before configuring.

## 126.2 Figma: what has changed

The most important shift is the move from isolated prompt-to-screen generation toward a more connected design workflow.

Documented developments include:

- Figma's AI agent became the new entry point for First Draft functionality beginning 20 May 2026, with a stronger workflow for exploring, iterating, and refining editable designs.
- The Figma design agent can use actual design libraries, components, styles, variables, and tokens. It can generate multiple options in parallel, carry out bulk edits, scaffold layouts, and help audit design systems.
- Figma's 19 November 2026 release notes describe the agent in Dev Mode for inspecting and understanding designs, comparing versions, requesting code snippets, and downloading assets in bulk.
- Figma's MCP server can provide agents with structured design context and can, with supported clients and permissions, write native Figma objects back to the canvas. It can expose components, variables, layout information, comments, and related project context.
- Figma Make is a prompt-to-app / interactive-prototype environment. It is useful for quickly testing an interaction or making a proposal tangible, but it should not automatically replace the approved Figma Design file as the visual source of truth.

**Interpretation for this project:** Figma has clearly expanded its AI-assisted design, collaboration, and developer-handoff capabilities since April 2026. Available release notes establish capability changes; they do not objectively measure whether every Figma generation result is better than every v0 result. The user's own comparison is why this project should make Figma the design authority.

## 126.3 v0: what it does well now

v0 has also evolved beyond a simple text-to-landing-page generator.

Its current documentation describes:

- Figma import that reads pages and frames, frame images, design tokens and colors, auto-layout, spacing, sizes, text, and assets.
- Multi-screen generation from a Figma file when the user identifies the flow or feature to implement.
- Design Mode for selecting elements in the running preview, modifying typography, colors, layout, spacing, borders, radii, shadows, and content, then applying changes back into source code.
- Design Systems 2.0, which can learn from sources such as Git repositories, Figma frames, Storybook, documentation, and component packages. It saves a design-system skill/adapter that tells v0 which real components, props, tokens, and conventions to use.
- A fuller project and code workflow than earlier versions, including GitHub integration and a code editor as documented in its current product documentation.

**Interpretation for this project:** v0 should not be asked to invent the core visual language again. Give it the approved Figma file and the specific frame/flow to implement. Use Design Mode only for controlled, code-backed refinements that do not contradict Figma.

## 126.4 OpenCode: what it is and how to use it

The phrase “open code writer” is interpreted here as **OpenCode**, the open-source coding agent at `opencode.ai`.

OpenCode is documented as a coding agent available through desktop, terminal, mobile, and SDK surfaces. It supports multiple model providers, multiple sessions, custom agents, MCP servers, skills, plugins, custom commands, permissions, and undo/redo workflows.

For this project, OpenCode is suitable for:

- repository exploration and architecture planning;
- implementation in a real codebase;
- running tests, builds, scripts, and linters;
- delegating isolated reviews to read-only subagents;
- connecting external context through MCP where the client and server are compatible;
- using `AGENTS.md` as shared project guidance.

OpenCode's generic support for MCP does **not** automatically prove that every vendor's remote MCP service supports OpenCode as a client. Figma's remote MCP documentation says to use clients listed in its MCP catalog. Do not assume the Figma remote MCP connection works in OpenCode until the current Figma catalog explicitly lists it and authentication has been verified. Until then, use Figma frame links, exports, screenshots, design tokens, and implementation notes as context for OpenCode.

## 126.5 Claude Code: what it does well

Claude Code is an agentic coding assistant that works in the terminal and can inspect a project, edit files, run commands, use Git, and verify changes. Its documented workflow is a repeated loop of gathering context, taking action, and verifying results.

Its extensibility model includes:

- `CLAUDE.md` or compatible project instructions;
- path-scoped rules;
- reusable skills;
- isolated subagents;
- deterministic hooks;
- MCP connections;
- permission controls and checkpoints.

For this project, Claude Code is particularly useful for large, coordinated changes where it must trace existing conventions, make changes across multiple files, and run verification. Put always-needed project facts in the main instruction file. Put long procedures in skills. Use hooks for deterministic checks such as formatting or linting rather than relying only on a natural-language instruction.

## 126.6 Codex: what it does well

Codex is available through multiple developer surfaces, including the Codex app, CLI, IDE integration, and cloud workflows. The official documentation describes `AGENTS.md`, skills, MCP, worktrees, hooks, review workflows, and cloud environments.

For this project, Codex is useful for:

- implementing a clearly scoped feature from a well-defined task;
- exploring and planning changes before editing;
- working in isolated Git worktrees for parallel tasks;
- test-driven bug fixing;
- reviewing diffs and identifying regressions;
- using reusable skills and repository instructions.

Use `AGENTS.md` as the shared repository contract. The Figma documentation recommends its Figma plugin in the Codex app where available; use the official plugin path rather than assuming an undocumented manual connection. If using a different client surface, check the current Figma setup instructions for that exact client.

## 126.7 Tool responsibilities: no overlap confusion

| Tool | Primary responsibility | Best use in this project | Do not delegate to it as the final authority |
|---|---|---|---|
| Figma Design + agent | Product UX and visual design | Explore, design, refine, approve visual language and frames | Business rules, API correctness, production code quality |
| Figma Make | Interactive exploration | Prototype a tricky interaction or demonstrate a proposed flow | Canonical production implementation or permanent design authority by default |
| v0 | Figma-aware frontend implementation | Reproduce approved frames in React/Next.js and iterate in a live preview | Product strategy, backend architecture, domain truth |
| OpenCode | Repository coding agent | Open-source, provider-flexible implementation and agent orchestration | Final verification without running tests/reviewing diffs |
| Claude Code | Repository coding agent | Multi-file reasoning, investigation, implementation, skills/hooks/subagents | Final verification without running tests/reviewing diffs |
| Codex | Repository coding agent | Scoped implementation, worktree-based parallelism, tests, reviews | Final verification without running tests/reviewing diffs |

## 126.8 Research sources

The following first-party sources informed this update. Features and plan eligibility can change; verify the current product documentation before configuring an account or organization.

1. [Figma release notes](https://www.figma.com/release-notes/) — including 19 November 2026 Dev Mode agent capabilities and 23 November 2026 agent expansion to FigJam and Slides.
2. [Figma AI design agent](https://www.figma.com/solutions/ai-design-agent/) — design library, variables, components, parallel prompting, and skills.
3. [Figma First Draft / agent transition](https://help.figma.com/hc/en-us/articles/23955143044247-Use-First-Draft-with-Figma-AI) — agent became the new First Draft entry point beginning 20 May 2026.
4. [Figma MCP server introduction](https://developers.figma.com/docs/figma-mcp-server/) — structured design context, writing to canvas, Code Connect, Figma Specs, and supported MCP workflow.
5. [Figma remote MCP setup](https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/) — supported clients and client-specific setup guidance for Claude Code and Codex.
6. [v0 Figma integration](https://v0.app/docs/figma) — Figma frame, token, layout, text, and asset import.
7. [v0 Design Mode](https://v0.app/docs/design-mode) — live visual refinement applied back to source code.
8. [v0 Design Systems 2.0](https://v0.app/docs/design-systems-2) — design-system import and reusable design-system skills.
9. [OpenCode official site](https://opencode.ai/) and [configuration](https://opencode.ai/docs/config/) — provider support, agents, MCP, skills, permissions, and project configuration.
10. [OpenCode instructions](https://opencode.ai/docs/instructions) and [agents](https://opencode.ai/docs/agents/) — `AGENTS.md`, subagents, and project guidance.
11. [Claude Code: how it works](https://code.claude.com/docs/en/how-claude-code-works) and [extension concepts](https://code.claude.com/docs/en/overview) — agent loop, instructions, MCP, skills, hooks, subagents, and permissions.
12. [Anthropic: steering Claude Code](https://claude.com/resources/articles/steering-claude-code-skills-hooks-rules-subagents-and-more) — when to use instructions, rules, skills, subagents, and hooks.
13. [Codex documentation hub](https://developers.openai.com/learn/codex) — Codex app, CLI, IDE, cloud, worktrees, `AGENTS.md`, skills, and hooks.
14. [Codex prompting guide](https://developers.openai.com/cookbook/examples/gpt-5/codex_prompting_guide) — task prompting, code review, and frontend work.
15. [Codex skills documentation](https://developers.openai.com/api/docs/guides/tools-skills) — portable skill format and structure.

---

# 127. Single Source of Truth (SSOT) Operating Model

## 127.1 What “single source of truth” means here

A single source of truth does not mean forcing every requirement, frame, API schema, decision, and code file into one enormous document. It means there is one governed product record, a clear owner for each kind of truth, and no silent duplication or contradictory instructions.

This Markdown document is the **canonical product and workflow baseline**. It records the agreed strategy, product boundaries, architecture principles, design system constraints, development workflow, prompt library, and decision status.

This file has grown large. When the repository exists, split it per Section 127.3: keep `docs/product/SSOT.md` to a short record of decisions and status, and move prompts, architecture detail and design rules into their own files. Point coding agents at the specific file they need, not at this whole document.

Other artifacts own their specific forms of truth:

| Truth type | Canonical artifact | What it controls |
|---|---|---|
| Product strategy | This SSOT | Vision, positioning, wedge, sequencing, what is frozen/tested/later |
| Product requirements | Feature PRD / acceptance criteria in repository | User problem, functional behavior, edge cases, business rules |
| Visual design | Approved Figma file, frames, variables, components | Layout, typography, color, spacing, interaction states, responsive intent |
| Frontend implementation | Git repository | Actual behavior and code that ships |
| API contract | OpenAPI specifications / schema registry | Request, response, error and version contracts |
| Architecture decisions | ADRs in repository | Why a design choice was made and whether it is superseded |
| Data model | ERD + migration history | Logical and physical data structure |
| Event contracts | Versioned event schemas | Business event payloads and compatibility |
| Quality gates | Test suites + CI configuration | Enforced correctness, security, accessibility, and release thresholds |

**Do not treat a screenshot as the entire design specification.** Use the Figma file's native frame, component, variable, auto-layout, and prototype context wherever possible.

## 127.2 Conflict-resolution order

When two artifacts disagree:

1. A newer, explicitly approved decision recorded in this SSOT or a superseding ADR wins for strategy and architecture.
2. The approved feature PRD wins for functional behavior, unless a newer approved requirement supersedes it.
3. The approved Figma frame and component specification win for visual presentation and interaction design, unless a newer approved frame supersedes them.
4. The code repository is the truth of what currently runs, but not proof that the implementation is correct or approved.
5. An AI agent's suggestion is not a decision. It must be reviewed and accepted before becoming authoritative.

If the conflict affects scope or user experience, stop and report the conflict instead of silently inventing a compromise. If the conflict is purely implementation-level and does not change user-visible behavior or architecture, make the smallest consistent correction and document it.

## 127.3 Repository documentation layout

Recommended repository layout (adapt names to the actual monorepo, do not restructure a working repository without a migration plan):

```text
property-intelligence-platform/
├── AGENTS.md                         # Shared coding-agent contract
├── README.md                         # Human developer entry point
├── CHANGELOG.md
├── docs/
│   ├── product/
│   │   ├── SSOT.md                   # Copy/link of this canonical baseline
│   │   ├── product-glossary.md
│   │   ├── personas-and-journeys.md
│   │   ├── roadmap.md
│   │   └── decisions/                # Product decisions
│   ├── requirements/
│   │   ├── public-web/
│   │   ├── inspector-workflow/
│   │   └── operations-workflow/
│   ├── design/
│   │   ├── design-system.md
│   │   ├── figma-map.md
│   │   ├── component-inventory.md
│   │   └── interaction-specs/
│   ├── architecture/
│   │   ├── system-design.md
│   │   ├── bounded-contexts.md
│   │   ├── service-catalog.md
│   │   ├── data-architecture.md
│   │   ├── event-catalog.md
│   │   ├── security.md
│   │   └── adr/
│   ├── api/                          # OpenAPI and contract docs
│   ├── quality/
│   │   ├── definition-of-done.md
│   │   ├── test-strategy.md
│   │   ├── accessibility.md
│   │   └── performance-budgets.md
│   └── engineering/
│       ├── local-development.md
│       ├── branching-and-release.md
│       └── agent-workflow.md
├── apps/
├── services/
├── packages/
├── tests/
└── .github/
    └── workflows/
```

This structure is a target convention, not permission for an agent to create every directory immediately. Create directories when a real artifact needs them.

## 127.4 Decision records

Record material decisions in a short ADR:

```text
ADR-NNN: <decision title>
Status: Proposed | Accepted | Superseded
Date:
Context:
Decision:
Alternatives considered:
Consequences:
Related requirements:
Related Figma frames:
Related code / PR:
```

An agent must not silently convert a proposed decision into an accepted one.

## 127.5 SSOT maintenance protocol

Whenever the project changes materially:

1. Identify which truth owner changed: product, design, API, data, architecture, implementation, or quality.
2. Update that owner artifact first.
3. Update this SSOT's decision/status summary if strategy or cross-domain direction changed.
4. Record material architecture choices as ADRs.
5. Update agent instructions only when a durable rule changed; do not keep pasting temporary task context into `AGENTS.md`.
6. Ensure Figma page/frame names and repository route/component names remain traceable.
7. Add a short change record with date, decision, rationale, and impacted phases.

## 127.6 Current frozen and testable decisions

### Frozen baseline

- Product category: Property Intelligence Platform / AI-powered Property Lifecycle & Transformation Platform.
- First commercial wedge: independent pre-purchase Property Health Report for resale residential buyers.
- Property is the central object.
- Evidence is first-class and claims must be traceable.
- Inspection independence is a core trust principle.
- AI is decision support, not an unquestionable authority.
- The visual brand is pure-black-first, architectural, technology-forward, and restrained.
- Figma is the visual design authority for this project after the user's direct comparison.
- v0 implements approved Figma designs; it should not independently invent the core design language.
- Coding agents implement and verify scoped tasks within the repository contract.
- The MVP backend is a modular monolith; polyglot microservices are the target state.
- The AI Designer is an approved future product line: full design freedom for customers, honest labels, conceptual until professionally reviewed.

### Must be validated, not assumed

- Willingness to pay for reports.
- Inspection delivery cost and contribution margin.
- Buyer decision impact.
- Repeatable inspector quality.
- Passport value to buyers and sellers.
- City selection and inspector supply.
- AI time savings and safe quality levels.
- Customer willingness to share documents and property media.
- Partner service demand and quote accuracy.
- Demand for, and cost per session of, AI Designer features.

### Later, not in initial MVP

National property marketplace, lending platform, insurance marketplace, contractor workforce, proprietary scanning hardware, autonomous structural diagnosis, automatic legal title certification, nationwide property management, land aggregation/redevelopment engine, investment marketplace, the full AI Designer studio, and custom-trained AI models.

---

# 128. Design-to-Code Workflow: Project Standard

## 128.1 Three-stage workflow

### Stage A — Figma: design the experience

Figma creates and governs:

- user flows and information architecture;
- visual direction and design system;
- page and screen layouts;
- component states;
- interaction behavior;
- responsive behavior;
- approved frames and annotations;
- handoff specifications.

### Stage B — v0: implement approved frontend designs

v0 receives:

- the actual Figma file link;
- links to the exact feature frames or pages;
- the design-system source or tokens;
- the existing repository or project, when available;
- the scope of a single feature/flow;
- the requirement and acceptance criteria.

v0 must reproduce the design in code. It must not change product intent, visual language, naming, or domain semantics just because it finds a simpler generic layout.

### Stage C — OpenCode / Claude Code / Codex: engineer the application

The selected agent receives:

- repository access;
- `AGENTS.md`;
- the feature specification;
- Figma link or MCP context if supported;
- current architecture and API contracts;
- exact acceptance criteria;
- required verification commands.

It inspects the existing application before changing it, implements a bounded change, tests it, reviews the diff, and reports what remains.

## 128.2 The approval gate

Do not move from design into implementation merely because a tool generated a screen.

A phase is ready for v0 when:

- the product purpose and user journey are approved;
- the Figma frame is complete at desktop dimensions;
- tablet/mobile behavior is specified or consciously deferred;
- component variants and interaction states exist;
- loading, empty, error, disabled, success, and permission states are considered;
- text and data hierarchy are deliberate;
- design tokens and reusable components are used;
- a product owner has approved the frame.

A phase is ready for code-agent completion when:

- the scope is one understandable feature slice;
- route and component boundaries are known;
- acceptance criteria are testable;
- dependencies and APIs are known or explicitly mocked;
- tests and visual QA can be run;
- the implementation branch is clean and isolated.

## 128.3 Figma file organization

Recommended pages in one product design file:

```text
00 — Read Me / Product Context
01 — Foundations / Variables
02 — Core Components
03 — Public Web / Marketing
04 — Property Intake
05 — Property Intelligence
06 — Health Report
07 — Evidence & Documents
08 — Cost & Decision
09 — Property Passport
10 — Renovation / Transformation
11 — AI Property Assistant
12 — Customer Workspace
13 — Search & Compare
14 — Authentication
15 — Responsive Behavior
16 — Motion & Prototypes
17 — Design QA / Handoff
18 — Inspector Capture
19 — Operations (Minimal)
20 — AI Designer & Interior Studio
```

Keep each screen or state in a clearly named frame. Avoid one giant frame that mixes navigation, many unrelated screens, and many states. Use auto layout, components, variables, and annotations deliberately.

## 128.4 Naming conventions

Use consistent names so Figma, v0, and code can map the same concepts:

- Figma frame: `Feature / Screen / State / Viewport`.
- Figma component: `ComponentName / Variant / State`.
- React component: PascalCase semantic name, e.g. `PropertyHealthSummary`.
- Route: stable resource-based route, e.g. `/properties/[propertyId]/intelligence`.
- Design token: semantic token, e.g. `surface.canvas`, not a one-off visual name.
- Event: business fact in past tense, e.g. `InspectionCompleted`.

---

# 129. Visual Design System: Locked Direction

## 129.1 Brand feeling

The interface should feel:

- premium but not ostentatious;
- architectural, spatial, and property-aware;
- intelligent and evidence-led;
- minimal and editorial;
- technical without looking like a developer dashboard;
- calm, serious, and trustworthy;
- fast and usable rather than over-animated.

Reference qualities may be inspired by Apple, Linear, Stripe, Vercel, modern architecture studios, and premium editorial publications. Do not copy their layouts or visual identity.

## 129.2 Non-negotiable palette

**Pure black is the main canvas.**

| Token | Value | Intended use |
|---|---|---|
| `canvas` | `#000000` | Main background |
| `surface-1` | `#050505` | Primary raised surface |
| `surface-2` | `#0A0A0A` | Secondary surface |
| `surface-3` | `#111111` | Cards and grouped content |
| `surface-4` | `#151515` | Hover/elevated areas |
| `border-subtle` | `#222222` | Dividers and borders |
| `border-strong` | `#2A2A2A` | Stronger separation |
| `text-primary` | `#FFFFFF` | Main text |
| `text-secondary` | `#A1A1AA` | Secondary text |
| `text-muted` | `#71717A` | Supporting text |
| `accent-blue` | `#3B82F6` | Primary restrained accent |
| `accent-cyan` | `#22D3EE` | Intelligence/data highlight |
| `accent-violet` | `#8B5CF6` | Rare AI/advanced state accent |
| `success` | `#22C55E` | Positive/verified state |
| `warning` | `#F97316` | Needs attention |
| `danger` | `#EF4444` | Critical issue |

**Forbidden brand palette:** gold, beige, brown, cream, tan, yellow, mustard, champagne, warm luxury palettes, and warm off-white backgrounds.

Semantic status colors may be used sparingly when they communicate risk or state. They must not turn the UI into a colorful dashboard.

**Scope:** these palette rules apply to the platform's own interface. They do not limit what customers design for their homes in the AI Designer — a customer may choose any colour, material or style, including warm palettes.

## 129.3 Layout and typography

- Prefer a strong typographic scale with deliberate hierarchy; avoid default-looking SaaS typography.
- Use a restrained display face for large editorial headings and a highly legible UI family for dense product information.
- Use a consistent spacing scale and grid.
- Use whitespace as structure, not as accidental empty space.
- Build page layouts around the property and its evidence, not a wall of generic cards.
- Use real property imagery, architectural details, floor-plan treatments, evidence views, and data visualizations where they improve understanding.
- Use fine borders, precise alignment, and controlled contrast.
- Avoid excessive glassmorphism, glowing gradients, cyberpunk styling, floating decorative blobs, and generic AI visuals.

## 129.4 Motion

- Micro-interactions: typically 150–250 ms.
- Major transitions: typically 400–800 ms, used selectively.
- Motion should clarify state, hierarchy, or spatial relationships.
- Respect reduced-motion preferences.
- Avoid animations that delay reading or block task completion.

## 129.5 Product interaction principles

- The property is the central object.
- Evidence is accessible from each important claim.
- Severity, confidence, and review status must not be conflated.
- “Not assessed” is not “passed.”
- AI-generated is not equivalent to professionally verified.
- Estimate, vendor quote, actual cost, and completed work are different states.
- Avoid fake certainty, fabricated ratings, or invented verification badges.
- Always design realistic empty, loading, failure, permission, and partial-data states.

---

# 130. Full Figma Design Prompt System

## 130.1 How to use these prompts

Use Figma Design with the Figma agent/AI features available in your account. Keep the approved Phase 2 homepage as the visual reference. Use a separate Figma frame for each screen and viewport state. Use Figma Make only when a working prototype is useful for testing a concept; carry approved visual decisions back into the Figma Design file.

For each phase:

1. Paste the Figma Global Design Brief once at the beginning of the project or design thread.
2. Paste the matching phase prompt.
3. Review the generated frames and ask for targeted refinements.
4. Make sure the agent reused existing variables and components.
5. Approve the design before moving to the next phase.
6. Record material product/UX decisions in the SSOT or a feature PRD.

**v2.1 priority order:** phase numbers are reference labels, not the build order. Work in this order: Phase 1 (only the design-system basics the next screens need) → Phase 5 (Health Report, including a print/PDF version) → Phase 18 (Inspector Capture) → Phase 3 (Intake) → Phase 19 (minimal Operations) → the remaining phases. Phase 20 (AI Designer) starts after the core report is validated, apart from an optional concept test.

## 130.2 Figma Global Design Brief — copy/paste

```text
Act as the principal product designer, UX architect, and design-system lead for an enterprise-grade AI-powered Property Intelligence Platform built initially for the Indian real-estate market.

PRODUCT THESIS
This is NOT a conventional property-listing portal, broker directory, generic SaaS dashboard, or contractor marketplace. The product helps a person understand a property before committing to it, make evidence-backed decisions, and later manage its transformation and lifecycle.

The property is the central product object. The product model is:
Property → Evidence → Condition → Intelligence → Health Report → Cost → Decision → Passport → Transformation → Lifecycle History.

INITIAL COMMERCIAL WEDGE
An independent pre-purchase Property Health Report for resale residential buyers. A customer can bring any property from another portal, broker, seller, developer, or personal network. Do not assume that the property must already exist in our marketplace.

BRAND / VISUAL DIRECTION
Use the approved homepage in this Figma project as the visual source of truth. Preserve its approved typography, spacing, grid, image treatment, black surfaces, border language, visual hierarchy, and motion style. Do not invent a new brand direction in each phase.

Main canvas must be pure black (#000000). Supporting surfaces: #050505, #0A0A0A, #111111, #151515. Borders: #222222 and #2A2A2A. Text: #FFFFFF, #A1A1AA, #71717A. Restrained accents: blue #3B82F6, cyan #22D3EE, violet #8B5CF6, success #22C55E, warning #F97316, danger #EF4444.

ABSOLUTELY DO NOT USE gold, beige, brown, cream, tan, yellow, mustard, champagne, warm luxury palettes, warm off-white backgrounds, or warm brown overlays.

DESIGN CHARACTER
Premium, architectural, editorial, intelligent, minimal, technical, trustworthy, calm, and fast. Use purposeful property photography, architectural geometry, floor-plan-like diagrams, evidence imagery, and data graphics when they make the product clearer. Avoid generic SaaS dashboards, excessive cards, excessive glassmorphism, cyberpunk, neon overload, generic AI brain graphics, floating blobs, and decoration without function.

UX PRINCIPLES
1. Property-first, not dashboard-first.
2. Make important claims traceable to evidence.
3. Show severity, confidence, evidence, and professional-review status as separate concepts.
4. Not assessed does not mean passed.
5. AI-detected does not mean professionally verified.
6. Distinguish estimate, quote, actual cost, completed work, and warranty.
7. Never imply that AI certifies structural safety, title, legal ownership, insurance eligibility, or loan approval.
8. Make the next useful customer action obvious without manufacturing urgency.

DESIGN QUALITY
Design real product experiences, not only static hero layouts. Define hierarchy, information density, component behavior, interaction states, responsive behavior, accessibility considerations, and empty/loading/error/disabled/success states. Use Auto Layout, components, variants, variables, and semantic naming. Prefer reusable components over detached one-off shapes.

RESPONSIVE TARGETS
Design desktop first at 1440px, then validate 1024px tablet and 390px mobile. Also consider 360px and 430px mobile widths. Responsive behavior must be designed intentionally, not created by shrinking the desktop screen.

DELIVERABLE
Create clearly named frames, annotate important behavior, reuse the existing design system, and tell me which components/variables you reused or had to add. Do not silently change approved design decisions. Ask for clarification only when a missing business rule materially changes the experience; otherwise use the stated product rules and label assumptions.
```

## 130.3 Phase 0 — Product UX Foundation

```text
PHASE 0 — UX FOUNDATION

Create the foundational UX architecture for the Property Intelligence Platform before designing detailed visual screens.

Map the primary personas and journeys: buyer bringing an external property into the platform; buyer ordering an independent inspection; buyer reviewing a Property Health Report; buyer asking questions about evidence and cost; customer saving and managing a Property Passport; customer requesting a renovation estimate; seller preparing a property for sale; inspector completing an assigned job; operations staff scheduling and quality-checking inspections.

Create a product sitemap and information architecture. Separate public marketing pages from authenticated customer workspace, inspector experience, and operations experience. Establish the primary conversion journey:
External property → Property intake → Property information → documents/media → inspection purchase/request → scheduling → inspection → evidence review → report delivery → decision/cost → Passport.

Create user-flow diagrams for the first commercial wedge and show where the platform needs trust, consent, professional review, payment, and exception handling.

Identify the minimum viable pages and explicitly separate Phase 1 needs from later marketplace, finance, insurance, renovation marketplace, and enterprise features.

Deliver: sitemap, persona-to-journey matrix, primary user-flow diagrams, navigation model, route inventory, key decision points, and an open-questions list. Use the approved homepage only as a visual reference; do not redesign it in this phase.
```

## 130.4 Phase 1 — Design System and Foundations

```text
PHASE 1 — DESIGN SYSTEM

Create a complete reusable design system based on the approved Phase 2 homepage. Do not alter the established visual identity.

Create semantic color variables for the pure-black canvas, layered dark surfaces, borders, typography, restrained accents, and semantic statuses. Do not introduce gold, beige, brown, cream, yellow, mustard, tan, or champagne.

Define typography tokens, type scale, line heights, weights, tracking, and usage rules. Define spacing, grid, breakpoints, radius, elevation, focus, and motion tokens.

Build reusable components with variants and states: buttons, links, navigation, inputs, selects, textareas, upload zones, segmented controls, tabs, badges, tooltips, popovers, dialogs, drawers, accordions, tables, filters, pagination, cards/panels, progress indicators, empty states, skeletons, alerts, toast, charts, evidence thumbnails, property identity header, status indicators, and timeline events.

Define specific components for Property Health, Finding, Evidence, Document Status, Cost Range, Confidence, Professional Review, Property Passport Event, and Renovation Project.

Create component documentation showing anatomy, use cases, variants, states, responsive rules, accessibility notes, and examples of correct and incorrect use.

Deliver a coherent variable-backed component library, not a gallery of unrelated visual examples. All components must remain compatible with the approved homepage.
```

## 130.5 Phase 2 — Homepage (Approved Reference / Freeze)

```text
PHASE 2 — HOMEPAGE: APPROVED VISUAL REFERENCE

The current homepage design has been reviewed by the product owner and is the approved visual direction. Do not regenerate it, simplify it into a generic SaaS landing page, or replace its visual language.

Use this phase only to document and freeze the approved homepage: identify its typography, grid, spacing, background treatment, imagery, border style, button language, section rhythm, motion, and shared components. Convert repeated patterns into shared components and variables where they are not already reusable.

Check the existing hero message “Know the property before you commit.” and the supporting product narrative for consistency with the Property Intelligence Platform positioning. Do not change approved copy or layout unless asked.

Deliver a documented approved homepage frame, reusable section components, design tokens, and a short visual-language reference for all later phases. Mark the homepage as APPROVED / DO NOT REDESIGN.
```

## 130.6 Phase 3 — Property Discovery and Intake

```text
PHASE 3 — PROPERTY DISCOVERY + INTAKE

Design the core “Bring us a property. We'll help you understand it.” experience. This is a product workflow, not a property-listing marketplace.

A customer must be able to add a property discovered anywhere: an external portal URL, broker listing, seller, developer, or their own network. Design a clear entry point for:
1. Paste property listing URL.
2. Enter address/location manually.
3. Enter a known Property ID if available.
4. Add property details when no URL exists.

Create a guided multi-step flow:
Property source → Basic details → Property type and configuration → Address/location → Documents → Photos/videos/floor plan → Review and consent → Submit / start Property Intelligence.

Include apartment, independent house, villa, plot, and future commercial property as extensible types, but keep the first release focused on residential properties. Do not force fields that are irrelevant to a property type.

Design URL parsing states: loading, successfully detected, partial extraction, unsupported portal, invalid URL, duplicate match, and manual entry fallback. Design address lookup states, upload progress, file type/size errors, retry, remove/replace, and privacy/consent information.

Show why each piece of data is requested. Make it clear that uploaded documents are collected and organized for review; document upload is not a title guarantee. Allow users to save progress and continue later.

Deliver desktop, tablet, and mobile frames; stepper/progress; validation; error states; upload drawer; review summary; and final confirmation. Preserve the approved homepage visual system.
```

## 130.7 Phase 4 — Property Intelligence Overview

```text
PHASE 4 — PROPERTY INTELLIGENCE OVERVIEW

Design the main intelligence workspace for one selected property. It should feel like a premium property operating interface, not a generic analytics dashboard.

Show property identity, location, type, image, data freshness, and the current intelligence status. Present the Health summary only when supported by underlying data. Include separate indicators for assessment coverage, evidence count, findings by severity, confidence, and professional review status.

Organize intelligence into Structure, Electrical, Plumbing, Interior, Exterior/Surroundings, and Documents. Each category needs assessed, partially assessed, not assessed, needs review, and issue-found states where appropriate.

Create an evidence-aware finding list. Each finding should expose severity, concise description, observed location, source/evidence, date, confidence, recommended next action, and whether professional review is required. Avoid a single unexplained score as the whole product.

Add a property overview navigation for Intelligence, Health Report, Evidence, Documents, Cost & Decision, Passport, and Transformation when those modules are available. Hide or mark later modules appropriately; do not imply unavailable services are live.

Deliver overview, category drill-down, finding detail drawer, evidence preview, partial-data state, no-inspection state, and professional-review state.
```

## 130.8 Phase 5 — Property Health Report

```text
PHASE 5 — PROPERTY HEALTH REPORT

Design a digital Property Health Report that is much more useful than a PDF viewer. A buyer should understand what was assessed, what was found, what remains unknown, and what needs action.

Include executive summary, inspection scope, property identity, assessment date, inspection participants/roles, findings by severity, category summaries, evidence references, cost ranges where available, recommended actions, and professional review notes.

Each finding must show: severity, location, observation, evidence, confidence/limitations, suggested next step, and review requirement. Distinguish observed defect from suspected cause. Distinguish a recommendation from a certified engineering opinion.

Include explicit states for “Not Assessed”, “Not Accessible”, “Limited Inspection”, “Needs Specialist Review”, and “No issue observed in assessed area”. Never display “Passed” merely because no issue was recorded.

Design report navigation, expandable categories, evidence lightbox, download/share controls, version/history, and report clarification or dispute entry points.

Deliver full report desktop layout, mobile report reading, summary, finding detail, limitation/disclaimer treatment, empty/partial states, and print/export-friendly hierarchy.
```

## 130.9 Phase 6 — Evidence and Document Intelligence

```text
PHASE 6 — EVIDENCE + DOCUMENT INTELLIGENCE

Design an evidence workspace that links claims to source material. Use a visual evidence library for photos, videos, measurements, inspection notes, documents, invoices, and professional review records.

Design evidence filters by property area, category, date, source, inspection, severity, verification status, and file type. Create a detail drawer with the media/document, caption, timestamp, uploader, source, related finding/claim, privacy status, and verification history.

Design a document workspace showing uploaded, extracted, source-checked, matched, professionally reviewed, incomplete, expired, and issue-identified states. Example counts may be used as clearly labeled sample data, not factual claims.

Show a document timeline and a “what is missing?” checklist. Clearly distinguish AI extraction, source matching, human review, and legal/professional opinion. Do not use “title verified” or ownership guarantee language unless a qualified and legally appropriate process supports it.

Deliver gallery, list/table, evidence detail, document detail, timeline, comparison, missing-document state, processing state, and professional escalation state.
```

## 130.10 Phase 7 — Cost and Decision Intelligence

```text
PHASE 7 — COST + DECISION INTELLIGENCE

Design the experience that converts property findings into understandable financial implications without presenting uncertain estimates as exact amounts.

Show cost ranges, assumptions, exclusions, estimate date, source/method, confidence, and items requiring a vendor quote or specialist assessment. Separate estimate, vendor quote, accepted quote, actual paid cost, completed work, and warranty.

Create repair-cost breakdowns by finding/category, priority, urgency, and recommended timing. Include “cash required now” and “expected 5-year cost” views for Total Cost of Ownership.

Create a negotiation workspace with asking price, comparable evidence (only when available), remediation range, uncertainty, suggested discussion points, and an indicative negotiation range. Label market evidence, platform estimate, professional opinion, and recommendation separately. Do not imply an appraisal or guaranteed market value.

Deliver cost overview, detailed estimate, line-item assumptions, quote comparison, TCO view, negotiation view, and insufficient-data/low-confidence states.
```

## 130.11 Phase 8 — Property Passport

```text
PHASE 8 — PROPERTY PASSPORT

Design the long-term digital record of a property. It should feel trustworthy, permanent, evidence-linked, and easy to understand—not like a generic activity feed.

Show property identity and a chronological lifecycle timeline that may contain property creation, documents, inspections, findings, report versions, verified work, invoices, warranties, maintenance, design changes, ownership/transaction events where lawfully available, and future inspections.

Every important timeline event must open a detail view containing date, actor/provider, status, source, attached evidence, related report/finding/project, actual cost where known, warranty, and verification level.

Create consent-based sharing controls with clear recipient, access scope, duration, revocation, and audit information. Do not expose sensitive documents by default.

Make it clear that Passport is a structured record, not a legal title certificate or guarantee of completeness. Design missing-history and unverified-record states honestly.

Deliver Passport overview, event timeline, event detail, share-access flow, permission states, empty history, and data correction request.
```

## 130.12 Phase 9 — Renovation and Transformation

```text
PHASE 9 — RENOVATION / TRANSFORMATION

Design a property transformation experience tied to actual Property Intelligence findings. The message is “See what this property could become.” Do not build a generic contractor marketplace.

Start from the property's existing condition and related Health Report findings. Let the user explore possible scopes: safety/repair, restoration, restructuring subject to qualified professionals, renovation, interiors, furnishing, and visual styling.

Provide a before/after comparison, room/area selection, design direction, budget range, scope of work, exclusions, project phases, quote requests, provider details, milestones, progress evidence, completion review, and warranty records.

Clearly label AI visualizations as conceptual. Do not represent generated images as accurate construction drawings, structural advice, or guaranteed final outcomes. Major structural modifications require qualified professional design and approvals.

Connect this phase to the AI Designer (Phase 20): design exploration happens there; this phase covers scope, quotes, milestones, completion and warranty.

Deliver project overview, room-level design exploration, budget, scope, quote comparison, milestone timeline, project detail, completion verification, and warranty state.
```

## 130.13 Phase 10 — AI Property Assistant

```text
PHASE 10 — CONTEXTUAL AI PROPERTY ASSISTANT

Design an assistant that understands the currently selected property, its report, evidence, documents, costs, and Passport events. This is not a generic chatbot.

Example questions: “What are the most important risks?”, “What should I ask the inspector?”, “Which findings need a specialist?”, “What could I negotiate?”, “What is the likely cash required after purchase?”, and “Which documents are still missing?”

Every material answer must show the evidence or records used, a date, confidence/limitations, and whether professional review is required. Support citations that open the exact finding, evidence item, document, or estimate.

Design answer states: grounded answer, partial evidence, conflicting information, insufficient data, professional review required, and unable to answer. Avoid hallucinated certainty. Give users a clear way to report an incorrect answer.

Deliver contextual assistant panel, full-screen conversation, suggested questions, evidence citation interaction, answer feedback, and mobile presentation. Keep AI visual treatment restrained and consistent with the design system.
```

## 130.14 Phase 11 — Customer Dashboard / Workspace

```text
PHASE 11 — CUSTOMER WORKSPACE

Design a property-centric customer workspace, not a generic SaaS metrics dashboard.

Organize around the user's properties and active tasks: properties in progress, inspection schedule, reports ready, documents needing attention, pending decisions, saved properties, renovation projects, warranties, and recent Passport activity.

Provide a strong “Add a property” action and a useful first-time empty state. Make the next action clear for each property. Do not invent metrics, urgency, unread counts, or completed services.

Include property cards/list rows using the approved property visual treatment, status, last update, next action, and available intelligence. Provide account/profile, notifications, support, privacy, and sharing access.

Deliver desktop dashboard, mobile dashboard, property switcher, empty state, loading state, issue/alert state, and notification center.
```

## 130.15 Phase 12 — Search and Property Comparison

```text
PHASE 12 — SEARCH + COMPARISON

Design global search for properties, addresses, Property IDs, reports, Passport events, findings, documents, inspections, and projects. Include keyboard shortcut behavior where appropriate and recent search history with privacy controls.

Design a property comparison experience for 2–4 properties. Compare purchase price, property type/location, health assessment coverage, critical findings, evidence coverage, document status, estimated remediation, total cost of ownership, and confidence/unknowns.

Do not compare unsupported or missing values as if they were equal. Show “unknown”, “not assessed”, or “not available” explicitly. Avoid arbitrary star ratings.

Deliver global search overlay, results page, filters, no results, search loading, compare selection, comparison table/visualization, and mobile comparison behavior.
```

## 130.16 Phase 13 — Authentication and Account

```text
PHASE 13 — AUTHENTICATION + ACCOUNT

Design login, signup, OTP/email verification as supported by the selected authentication strategy, forgot/reset password, session expiry, profile, contact verification, notification preferences, privacy controls, active sessions, data access/sharing, and account deletion request flow.

Keep the experience minimal, secure, and consistent with the black-first product identity. Do not invent identity providers or authentication methods that have not been chosen; represent unselected options as configurable placeholders, not live integrations.

Include validation, invalid credentials, expired OTP, retry cooldown, loading, success, account locked/risk, and session-expired states. Clearly communicate sensitive document and property-data permissions.

Deliver desktop/mobile authentication and account settings frames.
```

## 130.17 Phase 14 — Responsive System

```text
PHASE 14 — RESPONSIVE VALIDATION

Audit all approved screens at 1440px, 1024px, 768px, 430px, 390px, and 360px widths.

Do not simply shrink desktop layouts. Recompose navigation, content priority, tables, evidence galleries, filters, forms, drawers, charts, property media, and comparison flows for smaller screens.

Define when to use bottom navigation, sticky actions, bottom sheets, full-screen media, horizontal scroll, accordions, stacked data, and simplified chart views. Preserve the property identity and evidence relationships.

Check overflow, truncation, tap targets, text scaling, keyboard behavior, safe-area spacing, and touch interactions. Deliver a responsive behavior spec and updated frames for every critical flow.
```

## 130.18 Phase 15 — Motion and Interaction

```text
PHASE 15 — MOTION SYSTEM

Audit the product and define a restrained motion language. Motion must communicate hierarchy, navigation, progress, feedback, spatial relationships, or state changes.

Define page transitions, section reveals, navigation state, hover/focus/pressed transitions, form validation, upload progress, property scan/processing, finding expansion, evidence viewer, timeline, report generation, charts, before/after comparison, and AI response streaming.

Use approximately 150–250ms for micro-interactions and 400–800ms for selected major transitions. Do not animate every element. Include reduced-motion alternatives and ensure the application remains responsive when motion is disabled.

Deliver motion examples, timing/easing tokens, trigger descriptions, and reduced-motion behavior.
```

## 130.19 Phase 16 — Accessibility and Performance Design Audit

```text
PHASE 16 — ACCESSIBILITY + PERFORMANCE DESIGN AUDIT

Review all critical flows for keyboard navigation, visible focus, semantic hierarchy, contrast, non-color status communication, form labels/errors, accessible dialogs/drawers, chart alternatives, image descriptions, screen-reader order, and touch target sizing.

Review design decisions that could harm performance: excessive blur/backdrop-filter, huge imagery, unnecessary video, large animation surfaces, too many simultaneous charts, and unnecessary layout shifts.

Retain the black-first identity while meeting practical contrast and legibility requirements. Define loading skeletons and progressive image states. Do not use color alone to communicate severity or verification.

Deliver an accessibility issue list, performance design issue list, and corrected frames for all critical issues.
```

## 130.20 Phase 17 — Final Design QA and Handoff

```text
PHASE 17 — FINAL DESIGN QA + DEVELOPER HANDOFF

Perform a cross-product consistency review against the approved homepage, design-system variables, components, and previous phases.

Check typography, spacing, grid, surfaces, borders, icons, labels, state colors, component variants, responsive rules, motion, accessibility, content terminology, and evidence semantics. Identify inconsistent patterns and repair them using existing components rather than introducing another visual style.

For each approved screen, ensure frame names, component names, interaction notes, responsive behavior, key states, and intended route are documented. Identify every external dependency or unresolved product rule.

Deliver the final approved screen inventory, component inventory, variable/token inventory, route-to-frame map, interaction notes, open issues, and a handoff checklist for v0 and engineering.

Do not introduce new visual styles or new product scope during polish. Record any scope-changing suggestion as a proposal for later approval.
```

## 130.21 Phase 18 — Inspector Capture (added v2.1)

```text
PHASE 18 — INSPECTOR CAPTURE (MOBILE-FIRST)

Design the inspector's field workflow for a phone used on site, often with poor network and one free hand. This is a work tool: speed, clarity and reliability matter more than decoration. Keep the black-first system but prioritise large touch targets, high contrast and outdoor legibility.

Flow: assigned jobs list → job detail (property, address, access contact, customer notes) → arrival check-in → checklist by category (Structure, Electrical, Plumbing, Interior, Exterior/Surroundings) → per item: assessed / not accessible / not assessed, observation, severity, photo/video capture, measurements (including room dimensions) → finding linked to evidence → review of incomplete items → submission.

Every finding needs at least one evidence item unless the inspector records why not. "Not assessed" and "Not accessible" require a reason. Room dimensions are captured as structured values because they later feed reports and the AI Designer.

Design offline states: offline indicator, queued uploads, per-item upload progress, failed upload with retry, sync complete, and conflict resolution. Design low-storage and low-battery warnings.

Deliver 390px and 360px frames for every step, plus empty, offline, syncing, error and submitted states.
```

## 130.22 Phase 19 — Minimal Operations (added v2.1)

```text
PHASE 19 — OPERATIONS (MINIMAL)

Design the minimum internal tools needed to run pilot inspections: request queue, scheduling and inspector assignment, job status board (requested → scheduled → in progress → submitted → QA review → approved → delivered), QA review showing findings beside their evidence with approve / request change, report approval and delivery, payment and refund status, and customer contact notes.

Optimise for desktop and dense information while keeping the design system. Do not design analytics dashboards, vendor management or enterprise features yet.

Deliver queue, job detail, assignment, QA review, report approval, and empty/error states.
```

## 130.23 Phase 20 — AI Designer & Interior Design Studio (added v2.1)

```text
PHASE 20 — AI DESIGNER & INTERIOR DESIGN STUDIO

Design a studio where a customer can freely design or redesign a home with AI help — like designing a website in Figma or v0, but for rooms and homes. Customers have full creative freedom: any style, colour, material, layout or furniture. The platform guides and labels; it does not restrict taste.

The studio interface follows the platform design system. The customer's designs inside the canvas may use any colours and materials.

Entry points: (1) a property already in the platform, using its floor plan, room dimensions and Health Report findings; (2) uploaded room photos; (3) a new home from a blank canvas; (4) a template.

Core workspace: canvas (2D room/floor plan with a simple 3D view toggle), prompt bar ("make the living room feel larger", "add an L-shaped modular kitchen in white matte"), direct manipulation (drag walls, furniture and modules; resize; rotate), room/layer list, properties panel (dimensions, materials, finishes), version history with compare, and a conceptual render panel (day/night for lighting).

Tools for: decoration and styling; furniture placement (sofa, TV, bed, dining, fridge, including the customer's existing items); lighting plans (ambient, task, accent; warm/cool); modular kitchen (L, U, parallel, straight, island) from standard modules; custom wardrobe (interior layout, shutters, finishes).

Templates: platform templates, private templates saved by the user, and shared templates published with consent (anonymised, credited to the creator). Template browser with filters (room type, size, style, budget).

Outputs: parts/materials list with an indicative cost range, "request quotes" handoff, share with family, and consultation mode where a designer or architect joins the same canvas with comments, suggestions and version approval.

Honest labelling: every AI render and layout is marked "Conceptual". Approximate dimensions are marked "Confirm on site before ordering". Changes to walls, columns, beams, slabs, wet areas, gas or electrical load show "Requires review by a qualified architect / engineer" — the user can still explore them. Condition notes appear where Health Report findings affect the design (e.g. dampness on a wall chosen for a wardrobe). Never call the feature an "architect".

Deliver: entry flow, studio desktop layout, prompt states (generating, result, partial, failed, usage limit reached), manual editing states, template browser, kitchen designer, wardrobe designer, lighting view, version compare, parts list, share/consult flow, and a simplified mobile view for viewing and light edits.
```

---

# 131. Full v0 Prompt System

## 131.1 How to use v0 in this project

Use v0 only after a Figma phase is approved. Attach the Figma file link and, where possible, the precise feature page/frame links. Tell v0 which screens to implement and which screens are out of scope. The Figma integration can read the full file, frames, tokens, text, layout, and assets; keep the file structured so the correct frames are discoverable.

Use v0 Design Systems 2.0 to import the approved design system when the project setup supports it. Point it to the actual Figma file, repository, and any component documentation. Do not ask it to create a second incompatible design system.

For every phase, work in a new version/branch and inspect the generated code. Use Design Mode for precise UI corrections, not as a reason to abandon the original Figma design. Confirm the app still runs, is responsive, and passes the project checks.

## 131.2 v0 Global Implementation Brief — copy/paste

```text
You are implementing an approved Figma design for an enterprise-grade AI-powered Property Intelligence Platform. You are acting as a senior frontend engineer and design-system implementation specialist.

SOURCE OF TRUTH
The attached Figma file and the exact frames named in this task are the visual source of truth. Read the Figma frame structure, layout, variables/tokens, typography, text, components, and assets. Reproduce the design faithfully. Do not invent a new visual direction, redesign the experience, or replace it with a generic SaaS/property-listing template.

PRODUCT CONTEXT
This is not a conventional real-estate marketplace. The platform helps users understand a property before committing, make evidence-backed decisions, and later manage the property's transformation and lifecycle. Property is the central object. The first commercial product is an independent pre-purchase Property Health Report for resale residential buyers.

LOCKED VISUAL SYSTEM
Pure black main canvas #000000. Supporting surfaces #050505, #0A0A0A, #111111, #151515. Borders #222222 and #2A2A2A. Text #FFFFFF, #A1A1AA, #71717A. Restrained accents blue #3B82F6, cyan #22D3EE, violet #8B5CF6, success #22C55E, warning #F97316, danger #EF4444.

Do NOT introduce gold, beige, brown, cream, tan, yellow, mustard, champagne, warm luxury colors, warm off-white page backgrounds, or warm brown overlays. Do not add excessive glassmorphism, cyberpunk neon, generic AI gradients, floating blobs, decorative cards, or generic dashboard chrome.

IMPLEMENTATION RULES
1. Inspect the existing codebase before editing. Preserve its framework, routing strategy, naming, package manager, design tokens, and established conventions.
2. If this is a new project, use the approved repository baseline. Prefer Next.js + TypeScript + Tailwind CSS and accessible reusable components, but do not replace an existing routing architecture without explicit approval.
3. Reuse the existing design-system components and tokens. Do not hardcode one-off colors or arbitrary spacing when a token exists.
4. Implement the complete approved flow, including meaningful interactions, validation, responsive states, and empty/loading/error/success states.
5. Use typed mock data if live APIs do not exist. Clearly isolate mock data behind types/services so backend integration can replace it later. Never fabricate real inspection findings, verification, partner ratings, or market facts.
6. Preserve semantic product distinctions: AI-detected is not professionally verified; not assessed is not passed; estimate is not quote; quote is not actual cost; document extraction is not legal title certification.
7. Use semantic HTML, keyboard accessibility, visible focus, useful labels, and accessible dialog/drawer behavior.
8. Avoid `any`, duplicated components, unnecessary packages, giant page components, and changes unrelated to this feature.
9. Optimize images, lazy-load non-critical media, avoid layout shift, and use motion sparingly. Respect reduced-motion.
10. Do not expose secrets or add fake API keys. Do not deploy, run migrations against shared environments, or alter production resources unless explicitly requested.

WORK PROCESS
First inspect the reference frames and existing project. Summarize the exact screens, routes, shared components, data types, and states you intend to implement. Then implement the smallest complete feature slice. Run typecheck, lint, tests, and build commands available in the project. Inspect the live preview at desktop and mobile widths. Compare it against the Figma frame and report any known deviations.

ACCEPTANCE
Visual fidelity to approved Figma, coherent reuse of the design system, working interactions, responsive behavior, accessibility basics, correct domain semantics, no unrelated regressions, and successful available checks. If a required detail is ambiguous, state the assumption before changing product behavior. Do not silently redesign.
```

## 131.3 Phase 0 — Repository and Frontend Foundation

```text
PHASE 0 — FRONTEND FOUNDATION / REPOSITORY BASELINE

Before building screens, inspect the connected repository and identify framework, router, package manager, styling system, component library, lint/typecheck/test commands, current routes, and existing design tokens. Do not replace established choices without a documented reason and approval.

Create or update the minimal frontend structure needed for the approved Property Intelligence Platform. Define route organization, shared layout, design-system entry point, typed mock-data layer, API client boundary, error/loading patterns, and telemetry hooks only where appropriate.

Create the routes planned for the public/customer experience, but do not fabricate complete pages for features outside the current implementation phase. Create a maintainable component architecture and a route-to-Figma-frame map.

Deliver a working application shell, shared navigation shell where approved, token foundation, typed domain models, reusable layout primitives, and developer notes. Run all available checks. Do not redesign the homepage.
```

## 131.4 Phase 1 — Design System Implementation

```text
PHASE 1 — IMPLEMENT THE APPROVED DESIGN SYSTEM

Use the approved Figma foundations and component library as the source. Read the variables and component references. Implement semantic CSS variables/design tokens for colors, typography, spacing, radius, borders, shadows, breakpoints, focus, and motion.

Implement reusable accessible components for buttons, links, navigation, form fields, upload areas, tabs, dialogs, drawers, popovers, tooltips, alerts, toasts, badges, tables, filters, pagination, skeletons, empty states, property identity, evidence preview, finding severity, confidence, document status, cost range, and Passport events.

Match the exact approved visual language. Do not introduce warm neutral colors or new component styles. Provide all useful variants and interaction states. Add Storybook or an equivalent component showcase only if it fits the existing repo and is useful; do not add major tooling solely for appearance.

Verify responsive behavior, keyboard navigation, contrast, and component consistency. Do not rebuild feature pages in this phase.
```

## 131.5 Phase 2 — Approved Homepage Preservation

```text
PHASE 2 — HOMEPAGE IMPLEMENTATION / PRESERVATION

The approved Figma homepage is the visual source of truth. Attach the approved Figma file and the exact homepage frames. Reproduce the current approved design with high fidelity. Do not reinterpret, simplify, or replace it with a generic SaaS landing page.

Preserve the hero, typography, imagery, visual rhythm, section order, CTA hierarchy, dark surfaces, borders, and motion from the approved frame. Reuse the design-system components from Phase 1. Build the homepage as maintainable sections with responsive layouts and accessible controls.

Do not change the product message or add unapproved sections. Use realistic but clearly illustrative property content and avoid claims such as verified, certified, or guaranteed unless the data actually supports them.

Compare the running implementation against the Figma frames at 1440px and 390px. Make targeted corrections without redesigning the concept. Report any unavoidable mismatch.
```

## 131.6 Phase 3 — Property Discovery and Intake

```text
PHASE 3 — PROPERTY DISCOVERY + INTAKE IMPLEMENTATION

Implement the approved Figma Property Intake flow. This is not a marketplace search or listing submission flow; it lets a customer bring any property into the platform from another portal, broker, seller, developer, or personal network.

Use the approved frames for URL input, manual address, Property ID, property details, documents, photos/media/floor plan, review/consent, and final submission. Implement the multi-step experience with clear progress, back/continue behavior, save/resume where specified, per-step validation, and responsive layouts.

Support URL parsing UI states: idle, loading, success, partial extraction, unsupported source, invalid URL, duplicate candidate, and manual fallback. Use mocked extraction behind a typed service boundary unless a real backend endpoint exists. Do not claim a URL was parsed when no integration exists.

Support file selection, upload progress, remove/replace, validation errors, retry, and privacy context. Keep documents separate from legal verification. Make property-type-specific fields conditional so irrelevant questions are not shown.

Implement typed data structures and isolated services for PropertyDraft, PropertySource, PropertyDetails, Address, DocumentUpload, MediaUpload, and IntakeSubmission. Do not add a backend or persistent database unless explicitly in scope.

Test keyboard access, mobile behavior, validation, failed uploads, duplicate property, partial URL extraction, and the full happy path. Preserve the approved homepage design system.
```

## 131.7 Phase 4 — Property Intelligence Overview

```text
PHASE 4 — PROPERTY INTELLIGENCE OVERVIEW

Implement the approved Figma property intelligence workspace. Build the property identity header, navigation, intelligence summary, assessment coverage, evidence count, findings by severity, confidence, professional-review indicators, and categories for Structure, Electrical, Plumbing, Interior, Exterior/Surroundings, and Documents.

A score or status must be derived from typed demo data and clearly marked illustrative until real assessment data exists. Never infer “passed” from missing data. Each finding must link to its evidence/source and show severity, observation, location, date, confidence/limitations, recommendation, and review status.

Create reusable PropertyHealthSummary, AssessmentCoverage, FindingList, FindingDetailDrawer, EvidenceReference, and CategoryStatus components. Implement empty, partial, loading, and review-required states. Keep navigation modular so later report, cost, Passport, and transformation modules can be added without reworking the whole page.
```

## 131.8 Phase 5 — Property Health Report

```text
PHASE 5 — PROPERTY HEALTH REPORT IMPLEMENTATION

Implement the approved digital report screens: summary, scope, inspection information, findings, categories, evidence, cost implications where available, recommendations, limitations, and professional review.

Make it readable as a real customer report and usable on mobile. Support expandable findings, evidence preview, navigation anchors, report version/date, and print/export-friendly styles where part of the approved design.

Keep “not assessed”, “not accessible”, “limited inspection”, “specialist review”, and “no issue observed in assessed area” as distinct states. Avoid “passed” or certification claims unless specifically supplied by the authorized professional workflow. Mock report data must be labeled as sample data.
```

## 131.9 Phase 6 — Evidence and Document Intelligence

```text
PHASE 6 — EVIDENCE + DOCUMENT WORKSPACE

Implement the approved evidence gallery/list, filters, evidence detail drawer, document table/list, document detail, and event/timeline views. Each evidence item must have a stable ID and metadata such as source, date, category, uploader, related claim/finding, review status, and privacy state.

Implement document statuses for uploaded, extracted, source-checked, matched, professionally reviewed, incomplete, expired, and issue-identified. Do not collapse AI extraction and human/legal review into one verified badge.

Use mock data behind typed services until APIs are available. Include upload, processing, failure, retry, and missing-data states. Ensure access to sensitive documents is permission-aware. Build filters and detail views to match Figma.
```

## 131.10 Phase 7 — Cost and Decision Intelligence

```text
PHASE 7 — COST + DECISION IMPLEMENTATION

Implement the approved cost and decision screens with explicit range, assumptions, exclusions, estimate date, confidence, and data source. Keep Estimate, Vendor Quote, Accepted Quote, Actual Cost, Completed Work, and Warranty as distinct domain states and types.

Build cost breakdowns by finding/category, priority, timing, TCO (cash required now and expected 5-year cost), quote comparison, and negotiation view. Market comparables or negotiated ranges must only appear when backed by supplied data; otherwise show unavailable/insufficient data.

Do not label a cost estimate as a quotation, guarantee, appraisal, or exact price. Use typed mock data and clearly identify assumptions. Test range rendering, missing values, currency formatting for INR, and mobile layouts.
```

## 131.11 Phase 8 — Property Passport

```text
PHASE 8 — PROPERTY PASSPORT

Implement the approved Passport overview and chronological lifecycle timeline. Events may include documents, inspections, findings, report versions, verified remediation, invoices, warranties, maintenance, designs, and projects.

Every timeline event opens a detail panel with source, actor/provider, date, evidence, related record, cost where known, warranty, and verification level. Build access-sharing UI with scope, recipient, duration, revoke flow, and permission checks represented in typed state.

Do not expose sensitive records by default. Clearly communicate that Passport is an evidence-backed property record, not a title guarantee or proof that every event in the property's history is known.
```

## 131.12 Phase 9 — Renovation and Transformation

```text
PHASE 9 — RENOVATION / TRANSFORMATION

Implement the approved property transformation flow and connect suggested work to findings in the Property Health Report. Build before/after visual comparison, scope, room/area, design exploration, budget range, exclusions, quote request, provider selection where data exists, milestones, progress, completion evidence, and warranty records.

Mark AI-generated images as conceptual visualizations. Do not present them as engineering drawings, structural approval, or guaranteed construction output. No structural modification workflow may bypass a qualified professional review requirement.

Do not create a generic contractor directory unless the approved Figma and product requirements explicitly include it.
```

## 131.13 Phase 10 — Contextual AI Assistant

```text
PHASE 10 — CONTEXTUAL PROPERTY AI ASSISTANT

Implement the approved assistant UI with property context. It should answer only from the available property's reports, evidence, documents, Passport, and cost records. Each substantive response should expose citations/links to the underlying records, dates, confidence/limitations, and professional-review requirements.

Build states for grounded answer, partial evidence, conflicting records, insufficient data, review required, and unable to answer. Do not fabricate sources or generate unsupported structural, legal, valuation, lending, or insurance conclusions.

Use a mocked typed AI service unless a real orchestrator endpoint exists. Keep conversation state scoped to the selected property and handle errors, retries, streaming, cancellation, and feedback.
```

## 131.14 Phase 11 — Customer Workspace

```text
PHASE 11 — CUSTOMER WORKSPACE

Implement the property-centric workspace from the approved Figma frames. Show properties, active inspections, reports ready, documents needing attention, next steps, Passport activity, and renovation projects where available.

Do not invent counts, notification states, or completion claims. Provide a first-time empty state, loading skeleton, error state, and property-add action. Ensure each property row/card links to its property workspace and the next meaningful task.
```

## 131.15 Phase 12 — Search and Comparison

```text
PHASE 12 — GLOBAL SEARCH + PROPERTY COMPARISON

Implement search across property/address/Property ID/report/finding/document/Passport/project entities according to the approved Figma. Include recent queries only if allowed by privacy settings. Build keyboard behavior, loading, empty, error, results, and filters.

Implement comparison for two to four properties. Compare only fields supported by data: price, location/type, assessment coverage, critical findings, documents, estimate range, TCO, evidence, and confidence. Missing or not-assessed information must be explicit. Do not invent ratings or score missing values as zero.
```

## 131.16 Phase 13 — Authentication and Account

```text
PHASE 13 — AUTHENTICATION + ACCOUNT

Implement the approved authentication screens and account settings using the authentication provider and patterns already chosen by the repository. Do not invent a real provider integration if none exists.

Include validation, error/loading/success, expired verification, cooldown, session expiry, account security, notification preferences, privacy/data sharing, and account deletion request states where specified. Use secure server-side patterns for secrets and tokens; never store credentials or access tokens in client-side local storage unless the approved security architecture explicitly requires it and has reviewed the risk.
```

## 131.17 Phase 14 — Responsive Implementation

```text
PHASE 14 — RESPONSIVE IMPLEMENTATION QA

Validate and refine the complete approved flow at 1440px, 1024px, 768px, 430px, 390px, and 360px. Do not merely shrink the desktop layout.

Verify navigation, tables, filters, charts, upload areas, drawers, dialogs, evidence viewer, image sizing, comparison, form progression, sticky actions, and horizontal overflow. Use mobile-specific composition matching the Figma frames. Ensure keyboard and touch interactions work and no important information is hidden behind hover-only controls.
```

## 131.18 Phase 15 — Motion and Interactions

```text
PHASE 15 — MOTION + INTERACTION POLISH

Implement only the motion defined in approved Figma notes. Use motion to communicate state and hierarchy, not as decoration. Keep micro-interactions around 150–250ms and selected larger transitions around 400–800ms where performance permits.

Support reduced-motion preferences. Avoid expensive blur, excessive parallax, infinite loops, and animation that blocks input. Verify that transitions do not cause layout shift or impair low-powered mobile devices.
```

## 131.19 Phase 16 — Accessibility and Performance

```text
PHASE 16 — ACCESSIBILITY + PERFORMANCE HARDENING

Audit the implemented phase against semantic HTML, labels, keyboard access, focus order, visible focus, contrast, error identification, screen-reader behavior, chart descriptions, reduced motion, and touch target sizing.

Audit loading behavior, images, layout shift, client bundle size, hydration, network waterfall, expensive components, and animation cost. Implement the smallest justified corrections without changing the approved design direction.

Run the available tests, lint, typecheck, and production build. Report measured issues and any gaps that still require real-device or assistive-technology testing.
```

## 131.20 Phase 17 — Final Code and Design QA

```text
PHASE 17 — FINAL POLISH + HANDOFF

Compare the running implementation with the approved Figma frames. Review every route, responsive state, interaction, error/loading/empty state, and design-system component.

Fix deviations in typography, spacing, layout, component reuse, labels, responsive behavior, accessibility, and motion. Do not introduce a new design style or expand product scope.

Remove temporary scaffolding that is no longer needed, keep mock data clearly isolated, and document API gaps. Run all available quality checks. Provide a concise handoff listing completed requirements, test commands and results, known gaps, routes, components, and any design deviations.
```

## 131.21 Phase 18 — Inspector Capture (added v2.1)

```text
PHASE 18 — INSPECTOR CAPTURE (MOBILE WEB / PWA PROTOTYPE)

Implement the approved Inspector Capture frames as a mobile-first web app suitable for pilot use. Native mobile apps come later.

Implement job list, job detail, checklist by category, assessment status per item (assessed / not accessible / not assessed, with a required reason), observation, severity, photo capture via the device camera, structured measurements including room dimensions, findings linked to evidence, and submission.

Store work locally first so an inspection survives poor network: queue media and data, show per-item upload state, retry failures, and never lose captured evidence silently. Use typed models: InspectionJob, ChecklistItem, AssessmentStatus, Observation, Finding, EvidenceItem, Measurement, RoomDimension. Use a mocked typed service unless a backend exists.

Test at 360px and 390px, offline/online transitions, failed uploads, and a full inspection happy path.
```

## 131.22 Phase 20 — AI Designer Prototype (added v2.1)

```text
PHASE 20 — AI DESIGNER PROTOTYPE

Implement the approved AI Designer frames one slice at a time, starting with room restyling from photos, then the 2D room editor.

Architecture rule: the design is structured data, not an image. Define typed models: Design, DesignVersion, Room, Wall, Opening (door/window), Item (furniture/appliance; existing or proposed), Module (kitchen/wardrobe), LightingPoint, Material, Template (visibility: platform / private / shared). The canvas renders this data; prompts produce validated patches to it; manual edits change it directly. Conceptual renders are images generated from a design version and are always labelled "Conceptual".

Put all AI calls behind a typed DesignAIService interface with a mock implementation. Do not hard-code a model provider, expose API keys in the client, or present mock output as real AI output. Validate every AI patch (positive dimensions, items inside rooms, modules fit walls, no overlaps) before applying it; on failure show a clear message and keep the previous version.

Implement undo/redo, version history, template save/load, a parts list with indicative cost ranges from typed mock rates, and the "Conceptual" / "Confirm on site" / "Requires professional review" labels. Customer designs may use any colours and materials; only the studio UI follows the platform palette.

Do not build CAD features, structural calculation, or construction drawings.
```

---

# 132. Third Prompt System: Coding with OpenCode, Claude Code, and Codex

## 132.1 One shared engineering contract

Use a common repository instruction file named `AGENTS.md`. This is the portable baseline because OpenCode and Codex document support for it, and Claude Code documents that it can read an existing `AGENTS.md` in place of `CLAUDE.md`.

The root `AGENTS.md` should contain durable project facts and non-negotiable engineering rules. It should not contain a full product encyclopedia or every step of every feature. Keep detailed product/architecture documents in `docs/` and reference them from `AGENTS.md`.

## 132.2 Root AGENTS.md — starter content

Create this only after confirming repository paths and real commands. Replace placeholders in angle brackets with actual values.

```markdown
# Property Intelligence Platform — Engineering Instructions

## Product context
This repository implements an AI-powered Property Intelligence Platform, initially focused on an independent pre-purchase Property Health Report for Indian resale residential buyers. It is not a generic property-listing marketplace.

## Source of truth
- Product strategy and scope: `docs/product/SSOT.md`
- Product requirements: the relevant feature PRD under `docs/requirements/`
- Approved visual design: the linked Figma file and its approved feature frames, recorded in `docs/design/figma-map.md`
- Architecture: `docs/architecture/system-design.md` and accepted ADRs
- API contracts: `docs/api/` OpenAPI specifications
- Quality gates: `docs/quality/`
- The running code is implementation truth, not proof of product correctness.
- Do not silently change approved business or design decisions. Report conflicts.

## Non-negotiable product semantics
- Property is the central object.
- Important claims must be traceable to evidence.
- AI-detected is not professionally verified.
- Not assessed is not passed.
- Estimate is not quote; quote is not actual cost; completed work and warranty are separate states.
- Document extraction or review is not a legal title guarantee.
- AI-generated designs and renders are conceptual, not construction drawings or approvals. The platform palette applies to its own UI, not to customer designs.
- AI is decision support and must not independently certify structural safety, title, legal ownership, insurance coverage, or loan approval.

## Visual system
- Pure black is the primary canvas: `#000000`.
- Supporting surfaces: `#050505`, `#0A0A0A`, `#111111`, `#151515`.
- Borders: `#222222`, `#2A2A2A`.
- Text: `#FFFFFF`, `#A1A1AA`, `#71717A`.
- Restrained accents: blue `#3B82F6`, cyan `#22D3EE`, violet `#8B5CF6`, success `#22C55E`, warning `#F97316`, danger `#EF4444`.
- Never introduce gold, beige, brown, cream, tan, yellow, mustard, champagne, or warm luxury palettes.
- Reuse tokens and components. Do not invent a new visual language in a feature task.

## Engineering principles
- Inspect the existing repository before editing.
- Follow the existing framework, routing, package manager, lint, format, and test conventions.
- Domain boundaries must follow business capabilities, not programming languages.
- Do not introduce a new service, package, dependency, database, or infrastructure component without a clear need and documented approval.
- Keep changes scoped. Avoid unrelated refactors.
- Use strict types and validation at boundaries. Avoid `any` and unsafe casts.
- Treat untrusted user content, files, URLs, and model output as untrusted input.
- Never commit secrets, credentials, private documents, customer PII, or real production data.
- Do not run destructive commands, production migrations, deployments, or external side effects without explicit approval.
- Never claim work is complete unless the relevant checks were actually run.

## Required workflow
1. Inspect Git status and preserve existing user changes.
2. Read the relevant SSOT, PRD, architecture notes, Figma frames, and API contracts.
3. State the implementation plan, assumptions, risks, and files likely to change.
4. Implement the smallest complete slice.
5. Add/update tests for changed behavior.
6. Run the relevant formatter, linter, typecheck, tests, and build.
7. Inspect the final diff for unrelated changes, secrets, regressions, and missing tests.
8. Report exactly what changed, what checks ran, results, and remaining gaps.

## Commands
- Install: `<actual command>`
- Development: `<actual command>`
- Lint: `<actual command>`
- Typecheck: `<actual command>`
- Unit tests: `<actual command>`
- Integration tests: `<actual command>`
- Build: `<actual command>`

Do not invent commands. Discover them from package manifests, build files, CI, or project documentation.
```

## 132.3 Universal coding-agent task prompt — copy/paste

Use this prompt in OpenCode, Claude Code, or Codex. Keep `AGENTS.md` as persistent context and use this as the task-level instruction.

```text
You are the senior engineer responsible for implementing one approved feature in the Property Intelligence Platform.

TASK
<Describe one bounded feature or bug fix.>

AUTHORITATIVE INPUTS
- Product SSOT: <path>
- Feature PRD / acceptance criteria: <path>
- Approved Figma file and exact frames: <links>
- Architecture / relevant ADRs: <paths>
- API contract: <path or “not available yet”>
- Related code areas: <paths if known>

SCOPE
In scope: <explicit list>
Out of scope: <explicit list>

BEFORE EDITING
1. Read AGENTS.md and relevant documentation.
2. Inspect the repository structure, current branch, Git status, and existing changes. Do not overwrite or discard user work.
3. Identify the current framework, router, package manager, test setup, and existing patterns.
4. Inspect the exact Figma frames and note the visual/interaction requirements. If you cannot access Figma, state that limitation and request or use the supplied exports/notes; do not pretend to have inspected it.
5. Identify data/API dependencies and whether each is real, mocked, or not yet available.
6. Produce a concise plan and list any assumptions that could affect user-visible behavior.

IMPLEMENTATION
- Follow existing architecture and naming conventions.
- Implement the approved UI and behavior without redesigning it.
- Reuse existing components and design tokens.
- Keep domain logic out of presentation components where the repository architecture provides a domain/service layer.
- Use strict types and runtime validation at untrusted boundaries.
- Include loading, empty, error, success, disabled, and partial-data states that apply to the feature.
- Add tests for new behavior and regressions.
- Keep changes limited to the stated scope.
- Do not invent backend APIs, partner data, certifications, verification, pricing, or property facts. Use clearly labeled typed mocks when required.
- Do not add dependencies unless justified and approved.
- Do not change shared architecture or public contracts without documenting the impact.

VERIFICATION
Run the relevant formatter, linter, typecheck, unit/integration tests, and build. Use only commands discovered from the repository. Inspect the final diff and test the primary flow plus important edge cases. Where visual validation is possible, compare desktop and mobile against Figma.

STOP CONDITIONS
Stop and report before making a change if the task requires a destructive operation, production access, secret exposure, data migration, a new external paid service, an unapproved architecture change, or a product decision not covered by the authoritative inputs.

FINAL REPORT
1. Summary of behavior implemented.
2. Files/components/routes changed.
3. Tests and commands run, with actual outcomes.
4. Visual comparison result and deviations, if applicable.
5. Assumptions and limitations.
6. Remaining work.
7. Git status / branch and whether any commit was created. Do not commit unless asked.
```

## 132.4 OpenCode: operating instructions

**Recommended role:** flexible primary coding workspace or secondary implementation/review agent.

### Setup principles

- Start OpenCode from the repository root so it discovers the root `AGENTS.md`.
- Use the Plan agent for repository exploration and implementation planning before allowing edits on a complex feature.
- Use Build for implementation.
- Use a separate read-only reviewer subagent for code review where useful.
- Set permissions so risky shell commands, dependency changes, destructive operations, deployment, and Git pushes require approval.
- Keep `opencode.jsonc` minimal. Configure only the model/provider, agent permissions, MCP servers that are supported, skills, and commands actually needed.
- Use worktrees for parallel tasks rather than multiple sessions editing the same checkout.

### OpenCode kickoff prompt

```text
Start by reading AGENTS.md and the relevant docs listed there. Use Plan mode first. Inspect the current repository, Git status, framework, package manager, tests, and implementation conventions. Do not edit files yet.

I am about to implement: <feature>

Read these inputs: <PRD path>, <Figma links>, <ADR/API paths>.

Return:
- current architecture relevant to this feature;
- exact Figma screens/states you can inspect;
- current components/services that should be reused;
- proposed files to add/change;
- domain/data/API changes required;
- tests and verification commands;
- risks, unknowns, and assumptions.

Do not make edits until you have presented the plan and identified any product or architecture conflict.
```

### OpenCode implementation prompt

```text
Implement the approved plan for <feature> in this repository. Follow AGENTS.md and the approved Figma frames. Keep the work scoped. Reuse project tokens/components. Do not redesign or invent requirements. Add tests, run the discovered checks, inspect the final diff, and report verified results. Ask for approval before any destructive command, dependency change, external side effect, schema migration, deployment, or Git push.
```

### OpenCode review prompt

```text
Act as a read-only senior reviewer. Do not edit files. Review the current diff for correctness, security, data privacy, architectural boundaries, accessibility, responsive behavior, visual mismatch against Figma, missing error states, and missing tests. Report findings ordered by severity with file and line references. Separate confirmed defects from questions and improvement suggestions. If no critical findings exist, state remaining risk and untested areas.
```

### Optional OpenCode project configuration

Use the current OpenCode configuration schema and validate it against the installed version. Example only:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "default_agent": "plan",
  "instructions": [
    "docs/product/SSOT.md",
    "docs/architecture/system-design.md",
    "docs/quality/definition-of-done.md"
  ],
  "permissions": [
    { "action": "shell", "resource": "git push *", "effect": "ask" },
    { "action": "shell", "resource": "rm -rf *", "effect": "ask" }
  ]
}
```

Do not copy a configuration blindly if a field name or permission rule has changed in the installed OpenCode version. Use the official [OpenCode configuration documentation](https://opencode.ai/docs/config/).

### Optional OpenCode reviewer agent

```markdown
---
description: Read-only review for correctness, security, accessibility, and regressions
mode: subagent
---

Review the current diff. Do not edit files and do not run destructive commands. Read the relevant requirements and architecture documentation. Report findings in severity order with file and line references. Check for business-rule violations, missing tests, privacy issues, unsafe assumptions, and divergence from approved Figma. Distinguish confirmed defects from suggestions.
```

Save as `.opencode/agents/reviewer.md` if using this custom agent structure supported by the installed version.

## 132.5 Claude Code: operating instructions

**Recommended role:** deep repository investigation, coordinated multi-file implementation, workflow automation, and review using skills/hooks/subagents.

### Setup principles

- Start Claude Code from the repository root.
- Ensure it reads `AGENTS.md`; Claude Code's documentation says it can read an existing `AGENTS.md` in place of `CLAUDE.md`.
- Use Plan mode for complex tasks and avoid editing before the plan is understood.
- Store repeatable procedures in `.claude/skills/<skill-name>/SKILL.md`.
- Use `.claude/agents/` for specialized subagents such as read-only reviewer, test planner, or security reviewer.
- Use hooks for deterministic checks, such as running a formatter after edits or blocking a protected command. Natural-language instructions alone are not a deterministic security boundary.
- Use permission controls and checkpoints. Keep secrets out of the model context.

### Claude Code kickoff prompt

```text
Read AGENTS.md and the relevant product, design, architecture, and quality documents. Begin in Plan mode. Inspect Git status and preserve all existing changes.

Task: <feature>
Figma: <exact file and frame links>
Requirements: <PRD / acceptance criteria>
Architecture: <ADR / system design paths>

Before editing, map the user journey, files/components involved, current patterns, APIs/data types, likely tests, and any gaps between Figma and the requirements. Use subagents only for isolated research or read-only reviews. Return a focused implementation plan and wait for approval if a product or architecture decision is required.
```

### Claude Code implementation prompt

```text
Implement the approved feature using the existing repository conventions and AGENTS.md. Follow the approved Figma frames precisely. Keep the change bounded, typed, accessible, responsive, and testable. Separate UI from domain/data logic according to the existing architecture. Add or update tests. Run the discovered lint, typecheck, test, and build commands. Review the final diff for unrelated changes and report exact verification results. Do not deploy, migrate production data, expose secrets, or commit unless explicitly asked.
```

### Claude Code subagent roles

Recommended isolated agents:

- `design-reviewer`: read-only comparison of implemented UI against approved Figma.
- `test-planner`: identify meaningful unit, integration, and end-to-end tests.
- `security-reviewer`: inspect auth, authorization, upload handling, document privacy, injection, and secrets exposure.
- `architecture-reviewer`: check bounded contexts, dependency direction, event/API contracts, and accidental distributed call chains.

Each subagent should be given a narrow task and should return findings rather than making overlapping code changes.

### Claude Code skill example

```markdown
---
name: implement-approved-figma-feature
description: Implement one approved Property Intelligence feature from Figma and its PRD in the existing repository, with visual and automated verification.
---

1. Read AGENTS.md, the feature PRD, relevant ADRs, and quality requirements.
2. Inspect Git status and the current implementation.
3. Inspect the exact approved Figma frames and list components, states, responsive behavior, and assets.
4. Identify reusable components and the smallest implementation scope.
5. Implement the feature without redesigning it.
6. Add tests and handle loading, empty, error, disabled, and success states.
7. Run formatter, lint, typecheck, tests, and build commands available in the repository.
8. Compare the result with Figma and report deviations.
9. Review the diff for unrelated changes, secrets, unsafe data handling, and missing tests.
10. Report completed work, actual checks, assumptions, and remaining gaps.
```

Save under `.claude/skills/implement-approved-figma-feature/SKILL.md`.

### Figma MCP with Claude Code

Figma's first-party remote MCP instructions currently document a Claude Code setup using the Figma plugin. Follow the current Figma instructions and confirm OAuth access. MCP access gives the agent structured design information; it does not make the agent's implementation automatically correct. The agent must still follow the PRD, architecture, and repository tests.

## 132.6 Codex: operating instructions

**Recommended role:** scoped implementation tasks, worktree-based parallel work, test-driven changes, and independent code review.

### Setup principles

- Use the Codex app, CLI, or IDE integration that fits the repository workflow.
- Keep `AGENTS.md` at repository root and add more specific nested instruction files only when a subdirectory has genuinely different conventions.
- Use a dedicated Git branch or Codex worktree for a substantial task.
- Ask Codex to inspect and plan before editing when scope spans multiple domains.
- Use Codex skills for reusable workflows. Skill instructions should be concise and have a clear trigger condition.
- Use Codex review workflows to inspect completed changes, not as a substitute for the project's own tests.
- For parallel tasks, separate worktrees and explicit file ownership are required.

### Codex kickoff prompt

```text
Read AGENTS.md and the authoritative feature documents. Inspect the repository and Git status before making changes. Do not overwrite existing user work.

Task: <feature>
Requirements: <PRD path>
Figma frames: <links>
Architecture: <ADR / system design paths>

First produce a plan: relevant modules, reuse opportunities, intended file changes, data/API implications, tests, risks, and any ambiguity. Do not change product scope or architecture without approval. If the work is independent and large, propose a separate worktree and define file ownership.
```

### Codex implementation prompt

```text
Implement <feature> according to the approved plan, AGENTS.md, PRD, and Figma frames. Preserve the repository's conventions and limit the diff to this feature. Add tests for expected and failure behavior. Run the appropriate checks discovered from the project. Inspect the final diff and report actual results and remaining risks. Do not commit, push, deploy, run production migrations, or modify shared external systems unless explicitly authorized.
```

### Codex review prompt

```text
Review the current change as a production code reviewer. Prioritize bugs, behavioral regressions, security/privacy, authorization, missing tests, incorrect property/evidence semantics, performance problems, and design mismatch. Report only actionable findings with severity and file/line references first. Then list questions, test gaps, and a concise change summary. Do not edit the code during review.
```

### Codex skills

Use the portable Agent Skills layout when the installed Codex version supports it. Example project skill path:

```text
.agents/skills/implement-approved-figma-feature/SKILL.md
```

Use a clear `name` and a specific `description` in YAML front matter. Keep detailed procedure in the skill and cross-project facts in `AGENTS.md`.

### Figma with Codex

Figma's remote MCP documentation recommends installing the Figma plugin in the Codex app where supported. Use the official plugin workflow and grant only the required access. For CLI workflows, follow Figma's current Codex-specific setup instructions. Do not reuse outdated setup commands from old blog posts or assume the old Codex MCP server is still available.

## 132.7 Which coding agent should be primary?

Do not select based on hype. Use the same test task and compare:

- correctness against acceptance criteria;
- ability to understand the repository;
- visual fidelity against Figma;
- amount of manual correction;
- tests created and actually passed;
- unintended files changed;
- security and privacy behavior;
- latency and cost for equivalent quality;
- review quality and clarity.

A sensible trial is to use one small feature branch per tool with identical inputs, then compare the output. Do not run all three agents against the same mutable checkout.

**Starting recommendation:** choose one primary coding agent for day-to-day implementation, keep the others available for second opinions or independent reviews. The product's architecture and quality rules remain the same regardless of which model/agent is selected.

---

# 133. Implementation Task Templates and Quality Gates

## 133.1 Feature specification template

```markdown
# Feature: <Name>
Status: Draft | Approved | Implemented | Released
Owner:
Target phase:

## User problem
<What problem is being solved?>

## Primary user and permissions
<Who can use it? What are they allowed to see/do?>

## User journey
<Start state → actions → end state>

## Functional requirements
- ...

## Business rules
- ...

## Data requirements
- Entities, required fields, validation, retention, privacy classification.

## Evidence / trust requirements
- What is the source of each claim?
- What is AI generated?
- What requires professional review?

## Figma references
- File:
- Page:
- Frame links:

## API / integration contracts
- Existing endpoint/schema:
- Mocked dependency:
- Not yet designed:

## States
- Loading:
- Empty:
- Error:
- Success:
- Partial:
- Disabled / permission denied:

## Acceptance criteria
- [ ] ...

## Out of scope
- ...

## Telemetry
- Events and metrics to record, excluding unnecessary personal data.

## Risks and open questions
- ...
```

## 133.2 Definition of Done

A feature is done only when all applicable items are complete:

### Product and UX
- [ ] Meets the approved user problem and requirements.
- [ ] Uses the correct approved Figma frames.
- [ ] Does not silently add or remove product scope.
- [ ] Correctly communicates evidence, confidence, and unknowns.

### Frontend
- [ ] Uses shared design tokens and components.
- [ ] Works at approved desktop/tablet/mobile widths.
- [ ] Has loading, empty, error, success, and permission states as applicable.
- [ ] Keyboard navigation and focus behavior are usable.
- [ ] No major overflow, layout shift, or console errors.

### Backend / contracts (if applicable)
- [ ] Validates inputs at boundaries.
- [ ] Enforces authentication and authorization server-side.
- [ ] Uses documented APIs/events and stable error contracts.
- [ ] Handles idempotency/retries where required.
- [ ] Does not leak sensitive property documents or PII.

### Quality
- [ ] Formatter and linter pass.
- [ ] Typecheck passes.
- [ ] Unit tests pass.
- [ ] Integration/E2E tests pass where defined.
- [ ] Build passes.
- [ ] Diff reviewed; no unrelated changes or secrets.
- [ ] Actual verification results are reported honestly.

### Operational
- [ ] Logs/metrics/traces are adequate for the feature.
- [ ] Performance impact is understood.
- [ ] Feature flags/rollback considered where risk warrants.
- [ ] Documentation and ADRs updated where required.

## 133.3 Visual QA protocol

For each major page:

1. Run the actual application at the required viewport.
2. Capture a screenshot of the same state represented in Figma.
3. Compare macro layout: section order, grid, column widths, image cropping, vertical rhythm.
4. Compare typography: family, size, weight, line height, tracking, wrapping.
5. Compare tokens: background, surfaces, borders, accent, status.
6. Compare states and interactions: hover, focus, selected, disabled, error, loading, expanded.
7. Compare responsive composition at mobile width.
8. Fix the highest-impact differences first; do not spend time polishing icons while the page structure is wrong.
9. Record any deviation that is intentional or technically constrained.

## 133.4 Testing layers

- Unit tests for pure business logic, formatting, reducers, validators, calculations, and state transitions.
- Component tests for critical controls, upload flows, drawers, evidence citations, and forms.
- Integration tests for API boundaries, authorization, event consumers, and document handling.
- End-to-end tests for buyer intake, inspection ordering, report reading, document sharing, and key workspace flows.
- Visual regression tests for high-value pages and design-system components when the tooling and maintenance cost are justified.
- Security tests for uploads, authorization, IDOR, URL parsing/SSRF risk, injection, secrets handling, and sensitive-document access.

---

# 134. Execution Roadmap: From the Current Design State to Working Product

The Figma homepage has already been tested and judged stronger than the v0 result. Treat it as the current visual baseline rather than restarting the homepage.

## Immediate sequence

1. Write the Phase 0 Operating Plan (Section 138) and start pilot preparation; this does not wait for software.
2. Freeze the approved homepage and extract only the tokens/components the next screens need.
3. Save existing Figma and v0 samples: export frames and push code to a Git repository.
4. Design the Health Report (Phase 5), including a print/PDF version usable in pilots.
5. Design Inspector Capture (Phase 18).
6. Design Property Discovery + Intake (Phase 3), then minimal Operations (Phase 19).
7. Implement each approved phase with v0 or directly with the coding agent; bring the code into the canonical repository.
8. Use one coding agent to integrate, add tests and verify.
9. Repeat one feature phase at a time. Start the AI Designer (Phase 20) after the report is validated.

## Recommended phase order

Phase numbers are labels; follow the priority order in Section 130.1.

| Phase | Figma | v0 | Coding-agent focus |
|---|---|---|---|
| 0 | UX foundation | App/repo foundation | Inspect architecture and create contracts |
| 1 | Design system | Tokens/components | Component tests and conventions |
| 2 | Approved homepage freeze | Preserve/implement approved homepage | Integration and responsive QA |
| 3 | Property intake | Implement intake | Validation, uploads, URL parsing boundary |
| 4 | Property intelligence | Implement intelligence overview | Domain types, evidence links, data states |
| 5 | Health report | Implement report | Report data model and trust semantics |
| 6 | Evidence/documents | Implement evidence workspace | File handling, metadata, access control |
| 7 | Cost/decision | Implement cost & decision | Money types, assumptions, confidence |
| 8 | Passport | Implement timeline/sharing | Event integrity, sharing permissions, audit |
| 9 | Transformation | Implement project workflow | Quotes, milestones, completion evidence |
| 10 | AI assistant | Implement contextual assistant UI | Retrieval boundaries, citations, human review |
| 11 | Customer workspace | Implement dashboard | Property-centric aggregation |
| 12 | Search/compare | Implement search and comparison | Query contracts, missing-data semantics |
| 13 | Authentication | Implement account screens | Identity, authorization, secure session handling |
| 14 | Responsive | Implement responsive fixes | Device/browser verification |
| 15 | Motion | Implement approved motion | Performance and reduced-motion checks |
| 16 | Accessibility/performance audit | Harden UI | Test automation, profiling, optimization |
| 17 | Final polish/handoff | Final code polish | Full review, regression, docs, release readiness |
| 18 | Inspector capture | Mobile web / PWA prototype | Offline queue, evidence integrity, measurements |
| 19 | Minimal operations | Internal tools | Scheduling, QA review, delivery |
| 20 | AI Designer & Interior Studio | Studio prototype | Design data model, AI patch validation, cost per session |

## Feature delivery loop

```text
DISCOVER
   ↓
READ SSOT + PRD + FIGMA + ADR
   ↓
PLAN / SURFACE CONFLICTS
   ↓
IMPLEMENT ONE BOUNDED SLICE
   ↓
RUN CHECKS + TESTS
   ↓
VISUAL QA AGAINST FIGMA
   ↓
REVIEW DIFF + SECURITY + ACCESSIBILITY
   ↓
UPDATE DOCS / ADR / SSOT STATUS
   ↓
APPROVE / MERGE
   ↓
MEASURE IN REAL USAGE
```

---

# 135. Final Rules for AI-Generated Work

1. A visually impressive output is not automatically an approved design.
2. An approved Figma screen is not automatically a complete product requirement.
3. A generated React page is not automatically production-ready.
4. A successful local build is not proof that the feature is correct.
5. A passing test suite is not proof of visual fidelity unless visual behavior is tested.
6. A tool's ability to connect to MCP does not imply every MCP server supports that client.
7. A model's confident statement is not evidence that a claim is true.
8. No agent may silently expand scope, change architecture, add a paid dependency, expose secrets, run destructive commands, deploy, or alter production data.
9. Keep one canonical task branch/worktree per active implementation task.
10. Measure visual fidelity, correctness, test quality, security, maintainability, latency, and cost—not just how much code was generated.

---

# 136. Current Project Status and Next Action

> **Live status (6 Dec 2026):** see `docs/product/implementation-status.md` for the audited, up-to-date status of every area. The MVP backend language decision is recorded as **ADR-002** (`docs/architecture/adr/0002-mvp-backend-express-typescript.md`); ADR-001 is the monorepo structure.

| Area | Status | Next action |
|---|---|---|
| Product strategy | Freeze | Preserve current positioning and wedge |
| Initial commercial offer | Test | Validate willingness to pay and delivery economics |
| System architecture principles | Freeze | Create detailed bounded contexts and ADRs when implementation begins |
| Frontend product architecture | Freeze as target | Implement Public Web, Inspector Mobile, Operations Web first |
| Design language | Freeze | Pure-black-first; no warm luxury palette |
| Figma homepage | Approved by current user feedback | Preserve as visual source of truth |
| Design system | Formalize/validate | Extract reusable variables and components from the approved homepage |
| Phase 3 Property Intake | After Health Report + Inspector Capture | Design and approve in Figma |
| v0 implementation | After Figma approval | Attach exact Figma frames and implement one approved phase at a time |
| Coding agent | To be selected | Run a small identical evaluation task across available agents, then choose one primary |
| National marketplace | Later | Do not build before the initial offer is validated |
| Finance and insurance | Later | Use appropriately regulated partners and counsel |
| Phase 0 operating plan | Next | Fix city, price, checklist, report template, inspector sourcing, PI insurance and numeric go/no-go thresholds (Section 138) |
| MVP backend | Direction decided | Modular monolith in one language; record ADR-001 |
| Existing Figma / v0 samples | Partial (free plans) | Export frames, push code to Git, reuse where they match the approved homepage |
| AI Designer & Interior Studio | Approved future product line | Optional concept test after the report pilot; full studio later (Section 137) |
| Custom AI model | Very late | Only after revenue; collect consented training data from launch |

**The next concrete task is the Phase 0 Operating Plan (Section 138)**, together with the Figma work it needs: the Health Report format (Phase 5) and Inspector Capture (Phase 18). Phase 3 Intake follows. After each design is approved, implement it with v0 or directly with the selected coding agent, bring the code into the canonical repository, and use the universal implementation prompt and `AGENTS.md` contract.

---

# 137. AI Designer & Interior Design Studio

## 137.1 Status and purpose

**Status:** Approved future product line (added v2.1). Not part of Phase 0 or the initial MVP build, apart from an optional concept test (Section 138.5).

**Owner decisions, 21 Dec 2026:**

- Building starts now, ahead of the plan, **behind a switch that stays off** (`STUDIO_ENABLED`) until the owner judges the Studio complete. While off, its pages and API answer as if they did not exist. **Opened by the owner on 26 Dec 2026**; `STUDIO_ENABLED=false` closes it again.
- **Two applications in one repository:** a standalone Design Studio that anyone can use without an inspection, and the same Studio as a feature of Property Intelligence for linked properties. One customer account; using a property's report in a design needs the owner's agreement.
- **No custom-trained model for now** (Section 137.17 is set aside): only existing AI services, open-source models or third-party APIs, behind the provider-neutral port.
- The Studio is chat first: the customer describes changes in a chat beside the design; every result is a saved version that opens again without being generated twice.
- **3D, real products, images as input and photo-quality images** (23 Dec 2026) follow `docs/product/studio-3d-plan.md`. The design data stays the only source: chat, plan, 3D, prices and images all read it.

**Purpose:** let customers design or redesign homes freely with AI help — from styling a single room to planning a whole new home — and turn a chosen design into a scope, a parts list, a cost range and quotes. It is to homes what Figma or v0 is to websites: describe, generate, refine, save, share.

It serves both:

- owners and buyers changing an **existing property** (linked to its Property ID, Health Report and Passport); and
- people planning a **new home** from a blank canvas or template.

## 137.2 Design freedom principle

> **Customers have full creative freedom. The platform guides and labels; it does not restrict taste.**

- Any style, colour, material, layout or furniture is allowed.
- The platform palette (Section 129) applies only to the platform UI, never to customer designs.
- No design is blocked for style reasons.
- Guardrails are honest labels and safety flags, not prohibitions:
  - **Conceptual** — on every AI render and layout.
  - **Approximate — confirm on site before ordering** — when dimensions are not measured.
  - **Requires review by a qualified architect / engineer** — for changes to walls, columns, beams, slabs, wet-area relocation, gas lines or electrical load.
  - **Condition note** — when Health Report findings affect the design.
- Exploring is always allowed. Professional review is required only before a design is used for construction, permits, structural work or ordering.

## 137.3 Capabilities

| Capability | What the AI does | Main inputs |
|---|---|---|
| Room restyling | Restyles the customer's own room photos into conceptual before/after renders | Room photos, style, budget |
| Decoration and styling | Suggests style, colours, materials, décor and soft furnishings | Photos, likes/dislikes, budget |
| Furniture placement | Places sofa, TV, bed, dining, fridge and other items using layout rules (walkways, viewing distance, door swing, sockets, optional Vastu), including items the customer already owns | Room dimensions, list/photos of existing items |
| Lighting design | Plans ambient, task and accent lighting, colour temperature and fixture positions; day/night renders | Floor plan, windows, room use |
| Modular kitchen | Lays out L, U, parallel, straight or island kitchens from standard modules; places sink, hob and fridge sensibly; selects finishes | Exact wall measurements, plumbing and gas points |
| Custom wardrobe | Plans internal layout (hanging, shelves, drawers), shutters and finishes | Wall size, ceiling height, storage needs |
| Whole-home / new-home design | Generates and edits room layouts from prompts (e.g. "3BHK on a 30×40 plot, Vastu-friendly, open kitchen") | Plot or carpet area, budget, preferences |
| Templates | Start from platform, private or shared designs | — |
| Consultation mode | Customer and a designer/architect work on the same canvas | — |

## 137.4 Architecture: not CAD, two layers

The studio is **not** CAD software. It uses two layers:

1. **Design as structured data.** A language model turns prompts into a design file (rooms, walls, openings, items, modules, lighting, materials). The platform's own renderer draws it as a 2D plan and a simple 3D view. The customer can edit it by prompt or by direct manipulation.
2. **Images for look and feel.** Image models produce conceptual renders from a design version, or restyle the customer's own photos.

```text
Prompt / manual edit
        ↓
LLM → patch to design data (only the parts that change)
        ↓
Validation rules
        ↓
Renderer → editable 2D plan / 3D view
        ↓
Optional image model → conceptual render
        ↓
Parts list + cost range → save version / template / request quotes
```

Why structured data, not generated plan images:

- dimensions and areas are exact and checkable;
- a prompt changes only what was asked;
- costs and parts lists come directly from the data;
- templates are simply saved design files;
- versions can be compared and recorded in the Passport;
- the data is clean training material for a future model (Section 137.17).

Use existing canvas and 3D rendering libraries and standard export formats (e.g. PDF, image, DXF where useful). Do not build structural calculation, construction drawings or permit documents.

## 137.5 AI approach

- Use **third-party models through APIs**. No custom model initially.
- All AI calls go through a provider-neutral `DesignAIService` inside the AI platform, so providers can change without touching the product.
- Route by task (Section 26): small/fast models for simple edits and classification; stronger models for whole-home layout; image models only when a render is requested.
- Send compact context: the current design version, the selected room and the request — not the whole history.
- **Validation before applying any AI patch:** positive dimensions; items inside rooms; no overlaps; modules fit walls; minimum clearances; total area within the plot or carpet area. On failure, keep the previous version and explain why.
- **Cost control:** measure cost per design session from day one; cache renders keyed by design version + style + model version; set usage limits on free use; batch where possible.
- Never present mock or failed output as real AI output.

## 137.6 Inputs and measurement accuracy

Kitchen and wardrobe designs are useless if dimensions are wrong. Measurement sources, best first:

1. **Inspector measurements** — room dimensions captured as structured values during inspection (Phase 18).
2. **Phone scanning** (AR / LiDAR where available).
3. **Manual entry** by the customer, with guidance.
4. **Photos** — for style only, not for dimensions.

Designs built on unmeasured dimensions carry the "Approximate — confirm on site" label, and parts lists from them are indicative only.

## 137.7 Condition-aware design (the differentiator)

The studio knows the property's condition when the design is linked to a Property ID. Examples:

- "This bedroom wall shows dampness. Resolve waterproofing before installing a wardrobe here."
- "Kitchen wiring appears under-rated for an induction hob and microwave. Get an electrician's check first."
- "Measured ceiling height is 2.9 m, so this full-height wardrobe fits."

Condition notes link to the underlying finding and evidence (Section 111). They inform; they do not block the design.

## 137.8 Templates

| Type | Who creates it | Visibility | Rules |
|---|---|---|---|
| Platform | The platform | All users | Curated common Indian layouts (2BHK, 3BHK, kitchen styles, etc.) |
| Private | Any user | Only that user | Saved for reuse |
| Shared | Any user or professional | Public, opt-in | Explicit consent; anonymised (no address, exact plot or identifying photos); moderated; credited to the creator; clear licence terms; reportable |

Later, professionals may publish or promote templates as part of the Professional Portal.

## 137.9 Consultation mode

- Shared canvas with roles: customer, family viewer, designer, architect, engineer.
- Comments, suggestions, version compare and "approve this version".
- Full audit trail of who changed what.
- Realtime collaboration through the integration/realtime layer (Section 47).
- Delivered with the Professional Portal (Section 38).

## 137.10 Outputs, states and commercial model

Outputs: conceptual renders, 2D/3D views, a parts/materials list (modules, sizes, finishes, quantities) and an indicative cost range.

Design states (consistent with Section 14: estimate ≠ quote ≠ actual cost):

```text
CONCEPT
   ↓
PROFESSIONALLY_REVIEWED (where required)
   ↓
APPROVED_FOR_QUOTE
   ↓
QUOTED
   ↓
ORDERED / IN_EXECUTION
   ↓
COMPLETED → COMPLETION_VERIFIED → WARRANTY
```

Commercial principles:

- The platform stays **neutral**: any qualified maker or contractor can quote against a parts list.
- Referral fees are disclosed (Section 6).
- Revenue options: premium design features, paid professional consultations, disclosed quote referrals.

## 137.11 Data model (initial)

```text
Design            id, propertyId?, ownerId, title, status, createdAt
DesignVersion     id, designId, version, data (rooms, walls, openings, items, modules, lighting, materials), source (prompt/manual/template), createdBy, createdAt
Room              id, name, type, polygon, dimensions, measurementSource
Item              id, roomId, type, existing|proposed, dimensions, position, rotation, material
Module            id, roomId, kind (kitchen/wardrobe), moduleType, width, height, depth, finish
LightingPoint     id, roomId, kind (ambient/task/accent), position, colourTemperature
Template          id, creatorId, visibility (platform/private/shared), designVersionId, consent, moderationStatus
DesignSession     id, designId, participants, roles, startedAt
DesignComment     id, designVersionId, authorId, anchor, text, status
Render            id, designVersionId, model, prompt, storageRef, label="Conceptual"
PartsList         id, designVersionId, lines, costRange, rateSource, rateDate
```

Approved designs and executed work are recorded in the Property Passport as lifecycle events.

## 137.12 Events

```text
DesignCreated
DesignVersionSaved
DesignShared
TemplatePublished
DesignReviewRequested
DesignApprovedForQuote
```

## 137.13 Legal, naming and privacy

- Name the feature **"AI Designer"**, never "AI Architect". The title "architect" is protected in India under the Architects Act, 1972.
- Drawings for building approval require a registered architect or qualified engineer. The studio does not produce permit or construction documents.
- Floor plans and interiors of identifiable homes are security-sensitive (Section 59).
- Template ownership and licence terms must be clear before sharing is enabled.
- Using designs, prompts or media as training data requires opt-in consent and anonymisation under the DPDP Act.

## 137.14 Competition and positioning

Established Indian interior companies already offer design tools, usually tied to selling their own furniture and fit-outs. Competing on design tools alone is hard. The positioning is:

- **condition-aware** — designs informed by verified property condition;
- **neutral** — any maker can quote; no forced product;
- **lifecycle-linked** — designs and executed work become part of the Property Passport;
- **free to design** — full creative freedom for the customer.

## 137.15 Metrics

- design sessions started and completed
- prompt results accepted vs. reverted
- manual edit rate after AI generation
- validation failure rate
- AI cost per session; render cache hit rate
- design → quote request conversion; quote → execution conversion
- variance between design cost range and actual cost
- template creation, sharing and reuse

## 137.16 Roadmap

| Stage | Scope | Timing |
|---|---|---|
| 0 | Concept test: show pilot customers manually produced restyles of one room; measure interest. No build. | Optional, during Phase 0 |
| 1 | Room restyling from photos, linked to findings and cost ranges | After the report is validated |
| 2 | Furniture placement and lighting plans on a 2D room plan | With Transformation (Phase 2–3) |
| 3 | Modular kitchen and wardrobe designer with parts list and quote requests | Phase 3 |
| 4 | Whole-home / new-home design from prompts; platform, private and shared templates | Phase 3 |
| 5 | Consultation mode with professionals | With the Professional Portal |
| 6 | ~~Custom-trained model (Section 137.17)~~ | Set aside by the owner on 21 Dec 2026: existing AI services only |

## 137.17 Future custom model

> **Set aside (owner, 21 Dec 2026):** no custom model is planned for now. Kept for reference only.

Build only when all are true: the business has revenue; enough consented data exists; evaluation shows off-the-shelf models are insufficient for quality, cost or latency.

Path:

1. **From launch:** collect, with opt-in consent and anonymisation, design files, prompts, edits, accepted and rejected results, renders, and as-built outcomes with actual costs.
2. **First:** fine-tune existing open models on this data.
3. **Only if justified:** train a proprietary model for 3D architectural and interior generation (homes, flats, rooms).
4. Apply the evaluation and release gates in Section 25. Professional review still applies to anything used for construction.

## 137.18 Service placement

- **Design** bounded context (Section 56): designs, versions, templates, sessions, parts lists.
- **Its own service in TypeScript** (`design-service`), decided by the owner on 25 Dec 2026 (ADR-006): it shares its rules with the Studio website, keeps the customers' account, and calls existing AI services through `DesignAIService`. This replaces the earlier placement on the Python AI platform (Section 46). A model of our own, if there ever is one, would be a small Python service that it calls.
- **Object storage:** renders, photos, exports.
- **Integration / realtime layer:** consultation mode.
- **Passport:** approved designs and executed work as lifecycle events.
- **Transformation:** quotes, projects, completion and warranty.

---

# 138. Phase 0 Operating Plan

## 138.1 Purpose

Answer the most important question (Section 122) with 5–30 paid inspections over about 90 days, using as little custom software as possible.

## 138.2 Decisions to fix before the first pilot

| Decision | Notes | Status |
|---|---|---|
| City and target localities | Inspector supply, resale volume, travel time | Open |
| Target customer | e.g. first-time resale apartment buyers | Open |
| Price points | Test 2–3 ₹ price points, possibly by property size | Open |
| Report scope and limitations | What is and is not assessed; standard wording | Open |
| Inspection checklist and defect taxonomy v0 | Per Section 23 | Open |
| Report template | Digital + print/PDF; the paid deliverable | Open |
| Inspector profile, qualification, training, calibration | Including how structural observations are reviewed or signed by a qualified engineer | Open |
| Professional indemnity insurance | Before the first paid inspection | Open |
| Customer terms, consent and privacy notice | DPDP Act compliant | Open |
| Seller / occupant access consent process | Who arranges access and how | Open |
| Payment and refund policy | Including inspection cancelled on site | Open |
| Turnaround target | Request → inspection → report | Open |

## 138.3 Minimal tooling

- Landing page or form for requests (the approved homepage can link to it).
- Payment links.
- Scheduling and job tracking in a spreadsheet.
- Inspector capture: a structured form or the Phase 18 PWA prototype if ready.
- Report produced from the template (digital and PDF).
- Messaging for customer communication.

No microservices, Kafka or native apps in Phase 0.

## 138.4 Go / no-go thresholds

Set every threshold **before** the first pilot. The example values are illustrative starting points only and must be replaced by the founder's own targets.

| Metric | Threshold | Example (replace) |
|---|---|---|
| Paid conversion of qualified leads | `<set>` | ≥ 15% |
| Contribution margin per report by the 20th inspection | `<set>` | ≥ 0 |
| Findings corrected after QA | `<set>` | ≤ 10% |
| Customers reporting a changed decision (negotiated, walked away, planned repairs) | `<set>` | ≥ 40% |
| Request-to-report turnaround | `<set>` | ≤ 72 hours |
| Unresolved serious complaints | `<set>` | 0 |

## 138.5 Channels and experiments

- Direct to buyers (search, social, community groups).
- Property lawyers and home-loan advisers.
- Broker-friendly framing tests.
- Seller "Sell-Ready" reports.
- Optional AI Designer concept test (Section 137.16, Stage 0): measure interest only.

## 138.6 Record for every inspection

Lead source, price paid, property type and size, travel time, inspection duration, report preparation time, QA time, specialist cost, findings count and severity, corrections after QA, customer decision outcome, complaints, refunds, and service or design interest.

## 138.7 Exit

At weeks 11–13, compare results with the thresholds and decide **BUILD / PIVOT / STOP** (Sections 81–83). Production software investment starts only after a BUILD decision.

---

# 140. Workforce App and Admin Panel

**Status:** Approved for development (v2.2). Defaults applied by the product owner's "start development": Figma design only; inspector app as a web app inside Workforce until the native app.

## 140.1 Why

Today the customer website also contains the inspector screens (`/inspector`) and the operations console (`/ops`). Workers and customers have different users, security needs and release cycles, so they should be **separate applications** sharing one backend. This matches the plan's existing direction (SSOT 32–35, 95: Public Web, Inspector Mobile and Operations Web are the three Phase 1 apps).

## 140.2 Applications

| # | Application | Users | Platform | SSOT ref | When |
|---|---|---|---|---|---|
| 1 | **Customer web** (`frontend/figma`, `frontend/v0`) | Buyers, sellers | Web | 33 | Exists |
| 2 | **Workforce web — "PI Workforce"** (`frontend/workforce`, new) | Operations, QA, inspector leads, admins | Web (desktop-first) | 35, 38 | **Next** |
| 3 | Inspector app — interim | Inspectors | Web app (PWA) inside Workforce web | 34, 71 | Moves with #2 |
| 4 | **Inspector mobile** (`mobile/inspector`, new) | Inspectors | Android + iOS | 34, 71, 95 Phase 1 | After #2 |
| 5 | **Customer mobile** (`mobile/customer`, new) | Buyers, sellers | Android + iOS | 36, 95 Phase 2 | After #4 |

All five use the **same backend API**. Workforce screens get their own API area (`/v1/admin/*`, `/v1/ops/*`), which is the "Workforce BFF" in SSOT 41.

## 140.3 Roles (SSOT 58)

| Role | Can do |
|---|---|
| Operations | Jobs, scheduling, payments and refunds, customers, support |
| QA reviewer | QA queue, approve or return findings, approve reports |
| Inspector lead | Inspector profiles, availability, quality metrics |
| Inspector | Own jobs only (inspector app) |
| Platform admin | Users and roles, settings, checklist publishing, integrations |
| Security admin | Audit log, sessions, access reviews |

Permissions are scoped per action (for example "approve report", "issue refund"), not just per role.

## 140.4 Modules

| Module | What it does | Exists today? |
|---|---|---|
| **Dashboard** | Today's inspections, needs-action list, QA queue, refunds pending, report turnaround, inspector utilisation (SSOT 107 metrics) | 🟡 needs-action list only |
| **Jobs & scheduling** | Status board, calendar view, assign inspector by city and availability, reschedule, cancel | 🟡 board + assignment |
| **QA review** | Findings beside their evidence, approve / request changes with note, return to inspector | ✅ |
| **Report authoring** | Turn an approved inspection into a report: edit wording, cost ranges, recommendations; preview; **PDF**; versions; deliver | ❌ |
| **Customers & properties** | Search customers and properties, intake submissions, duplicate detection and merge, property record | ❌ |
| **Inspectors** | Profiles, qualifications, cities, availability, workload, quality (correction rate, reinspection rate) | ❌ |
| **Payments & refunds** | Payment list and status, manual recording until a gateway exists, refunds, reconciliation | 🟡 manual record + refund |
| **Documents queue** | Document statuses, assign professional (legal/engineer) review, missing-document follow-up | ❌ (backend in document-service) |
| **Support & disputes** | Customer requests, complaints, dispute workflow (SSOT 90): evidence → response → review → resolution | ❌ |
| **Checklist & taxonomy** | Versioned inspection checklists and defect taxonomy (SSOT 23); publishing needs engineer approval | ❌ |
| **Admin** | Users, invitations, roles, settings (cities, prices, turnaround targets), integrations status | ❌ |
| **Audit log** | Every staff action, filterable; export for reviews (SSOT 57) | 🟡 per-job audit only |
| **AI usage & cost** | Requests, tokens, cost by feature, failures (SSOT 26, 105) | ❌ (backend log exists) |

## 140.5 Phasing

| Phase | Scope | Why first |
|---|---|---|
| **W1 — pilot-critical** | Staff sign-in + roles, dashboard, jobs & scheduling, QA, **report authoring + PDF**, manual payments/refunds, inspector list, audit log, inspector PWA moved here | Needed to run Phase 0 paid inspections (SSOT 138) |
| **W2 — operations depth** | Customers & properties, documents queue, support & disputes, checklist & taxonomy management | Needed once volume grows past a handful of jobs |
| **W3 — management** | Analytics, AI usage & cost, settings, integrations status, inspector quality metrics | Needed for unit economics and scaling decisions |

## 140.6 Design and security

- **One design**, in the Figma black-first system (desktop-dense, as the current `/ops` screens). No separate v0 version for staff tools.
- Separate address (for example `ops.<domain>`, SSOT 35), never indexed by search engines.
- Staff sign-in with multi-factor authentication; sessions expire; optional office/VPN IP allowlist.
- Every write is audited (who, what, when, before/after).
- Customer personal data is shown only to roles that need it; exports are logged.

## 140.7 Repository changes

```text
frontend/
  figma/        customer web (Figma design) — /ops and /inspector move OUT
  v0/           customer web (v0 design)
  workforce/    NEW: operations + admin + interim inspector PWA (port 3002)
mobile/         LATER (Section 141)
  inspector/    Expo app — Android + iOS
  customer/     Expo app — Android + iOS
packages/
  domain/       NEW: shared types + business rules (trust model, inspection rules, job workflow), with tests
  ui/           LATER: shared tokens/components if web and mobile need them
backend/
  monolith/     + workforce API modules (Section 140.8)
  microservices/ + gateway routes for /v1/admin
devops/         + workforce image, Compose service, Kubernetes deployment
```

Detailed steps:
1. Create `packages/domain`: move `trust`, `property`, `inspection`, `operations` types, `rules.ts`, `workflow.ts` and their tests into it. Both web apps import `@pi/domain` instead of keeping copies. (The monolith keeps its copy until the package also builds to JavaScript for Node; then it switches too.)
2. Create `frontend/workforce` (Next.js + TypeScript, same tokens as `frontend/figma`).
3. Move `/ops`, `/inspector`, their components, stores, sample data and styles from `frontend/figma` to `frontend/workforce`. Links from Workforce to a customer report use a configurable customer-app URL.
4. Add the W1 admin pages.
5. CI: add `workforce` to the frontend and Docker matrices; add `packages/domain` tests. Docker/Compose/Kubernetes: add the workforce image and deployment.
6. Update `AGENTS.md`, `README.md`, `docs/design/source-map.md`, `docs/product/implementation-status.md`, and add **ADR-003** (separate workforce app, shared domain package, mobile approach).

## 140.8 Backend changes for Workforce

| Area | Change | Monolith module |
|---|---|---|
| Identity | Staff users, invitations, roles, permissions, sessions, MFA via the identity provider | new `identity` |
| Inspectors | Profiles, cities, availability, workload | new `inspectors` |
| Report authoring | Create report draft from an approved inspection; edit; versions; approve; deliver; PDF generation | new `reports` |
| Payments | Payment and refund records (manual now, gateway later) | new `payments` |
| Support | Tickets, disputes, resolution | new `support` |
| Checklists | Versioned checklists and taxonomy, approval to publish | `inspection` |
| Audit | Query endpoint across all modules | `platform` |
| Metrics | Dashboard numbers (counts, turnaround, utilisation) | read model |
| API | `/v1/admin/*` (staff-only), extend OpenAPI contract | — |

The microservices gateway gets matching `/v1/admin` routes; services follow later.

## 140.9 Sequence

| Step | Work | Depends on |
|---|---|---|
| 0 | Plan approved and added to the SSOT (v2.2) ✅ | You |
| 1 | `packages/domain`, `frontend/workforce`, move `/ops` + `/inspector`, CI/Docker/K8s | Step 0 |
| 2 | W1 frontend screens (dashboard, scheduling calendar, report authoring + PDF, inspectors, audit log) | Step 1 |
| 3 | Backend W1 modules (identity, reports, payments, inspectors, admin API) and connect Workforce + customer web to the monolith | Step 1 |
| 4 | Identity provider (Keycloak ✅ decided, integrated in code) and object storage connected | Section 141.7 |
| 5 | Inspector mobile app (M1) | Steps 3–4 |
| 6 | W2 modules | Step 3 |
| 7 | Customer mobile app (M2) | Step 5 |
| 8 | W3 modules | Step 6 |

---

# 141. Mobile Apps (Android and iOS)

**Status:** Planned (v2.2). Inspector app first (M1), customer app second (M2). Start after Workforce W1 and the backend sign-in and storage are in place.

## 141.1 Technology
**React Native with Expo**, TypeScript (SSOT A.5.2 already names React Native + Expo).
- One codebase builds both Android and iOS.
- Reuses `@pi/domain`, so the inspection rules on the phone are exactly the server's rules.
- Expo libraries cover the needs: camera, image picker, file system and SQLite (offline queue), secure storage for sign-in tokens, push notifications, background tasks.
- Builds and store submissions via Expo EAS.

## 141.2 Order — recommendation
1. **Inspector app first** (SSOT 95 Phase 1). Inspectors need the camera, offline work in basements, and background uploads, which a web app does poorly.
2. **Customer app second** (SSOT 36, Phase 2). The customer website already works on phones, so the app adds notifications and convenience rather than new capability.

## 141.3 Inspector app — features
Sign-in, assigned jobs, check-in, offline checklist, camera with capture time and item link, measurements and room dimensions, findings, **offline queue with resumable full-size photo uploads**, background sync, conflict handling, storage and battery warnings, submit.

## 141.4 Customer app — features
Sign-in, my properties, add a property (intake), book and pay for an inspection, report and evidence viewer, documents upload, Passport, assistant, notifications ("inspection scheduled", "report ready").

## 141.5 Backend changes for mobile — "not much" is right

The API, data and business rules stay the same. These additions are needed:

| # | Change | Why |
|---|---|---|
| 1 | Sign-in for mobile: OIDC Authorization Code + PKCE, refresh tokens, revoke on logout or lost device | Secure mobile login |
| 2 | Push notifications: register device tokens; notification-service adapter for FCM (Android) and APNs (iOS) | "Report ready" etc. |
| 3 | Resumable / multipart photo and video uploads straight to storage, with SHA-256 check on completion (evidence-service already checks the hash) | Large media on weak networks |
| 4 | Offline sync policy: draft versions exist; add a clear conflict rule and a "server has newer" response the app can resolve | Same job edited on two devices |
| 5 | API versioning + "minimum supported app version" endpoint | Force updates when needed |
| 6 | Paginated lists, image thumbnails, signed media URLs | Small, fast payloads |
| 7 | Deep links / universal links | Open the right screen from a notification |
| 8 | Device and session list per user | Security (lost phones) |
| 9 | In-app account deletion and privacy policy | Required by Google Play and the Apple App Store |

## 141.6 Accounts you will need
Apple Developer Program, Google Play Console, Expo account (for EAS builds), Firebase project (FCM push).

## 141.7 Decisions

1. ✅ **Identity provider: self-hosted Keycloak** (product owner, 6 Dec 2026; ADR-004). Open source (Apache 2.0, CNCF). Two realms: `pi-staff` (MFA required) and `pi-customers`. OIDC Authorization Code + PKCE for web and mobile.
2. ⏳ Owner of the Apple Developer, Google Play, Expo and Firebase accounts — to be added later by the product owner.
3. ✅ v0 visual identity (green accent, light auth pages): **kept as is for now** (product owner, 6 Dec 2026). Revisit before the v0 frontend is used by customers.
4. ✅ **File storage is configurable**: local server disk or any S3-compatible cloud bucket, chosen per deployment (product owner, 6 Dec 2026).
5. ✅ **AI models are provider-agnostic**: OpenAI, Anthropic, Google Gemini or any OpenAI-compatible server (including self-hosted open models), chosen per deployment (product owner, 6 Dec 2026).

---

# Appendix A — Detailed System Design Reference

The following appendix preserves the service-level architecture developed in the earlier standalone System Design v2 document. It is included here so this SSOT contains both the strategic plan and the detailed architecture. The governing product/architecture status and any later approved ADRs in the main body take precedence if a legacy statement in this appendix conflicts with a newer decision.

## A.1. Executive Summary

The Property Intelligence Platform is designed as an enterprise-grade, cloud-native platform that creates a persistent intelligence layer around real-estate assets.

The system must support the complete lifecycle:

```text
Property Discovery
       ↓
Property Intake
       ↓
Document & Evidence Collection
       ↓
Inspection
       ↓
Property Intelligence
       ↓
Health Report
       ↓
Cost Intelligence
       ↓
Decision Support
       ↓
Property Passport
       ↓
Renovation / Transformation
       ↓
Maintenance
       ↓
Warranty
       ↓
Future Transaction
```

The architecture will use a **polyglot microservices model**, but technology choices will follow business boundaries rather than dictate them.

Proposed backend technologies:

- **Spring Boot** — core property/lifecycle/transactional domains
- **ASP.NET Core** — identity, access, gateway/BFF and selected platform services
- **Django** — operations, administration and data-heavy business applications
- **FastAPI/Python** — AI, computer vision, document intelligence, ML and cost intelligence
- **Node.js** — integrations, webhooks, real-time communication and notification orchestration

The system will use:

- REST/gRPC for selected synchronous communication
- Kafka-compatible event streaming for asynchronous integration
- PostgreSQL as the primary transactional database technology
- Object storage for property evidence and documents
- Redis for caching and short-lived state
- OpenSearch for advanced search
- Vector search for AI retrieval
- Kubernetes for production orchestration
- OpenTelemetry for distributed observability

The most important architectural principle is:

> **Services are organized around business capabilities and bounded contexts, not programming languages or technical layers.**

---

## A.2. Architectural Principles

### A.2.1 Domain First

The business domain determines service boundaries.

Not:

```text
Java Service
Python Service
Node Service
```

But:

```text
Property Domain
Inspection Domain
Evidence Domain
Document Domain
AI Domain
Passport Domain
Transformation Domain
```

Technology is selected after the domain boundary is understood.

This follows Domain-Driven Design principles: bounded contexts should represent coherent business models and microservices should be aligned to business capabilities rather than arbitrary technical layers.

---

## A.3. Core Architectural Principles

#### Principle 1 — Property is the central business object

The platform is not fundamentally an inspection application.

The central object is:

```text
PROPERTY
```

Everything else progressively enriches it.

```text
Property
   ↓
Evidence
   ↓
Condition
   ↓
Decision
   ↓
Transformation
   ↓
Lifecycle History
```

---

#### Principle 2 — Evidence is a first-class object

Every important assertion should be traceable.

```text
Claim
 ├── Source
 ├── Evidence
 ├── Date
 ├── Actor
 ├── Verification status
 ├── Confidence
 └── Related event
```

---

#### Principle 3 — No shared database ownership

A service owns its data.

Other services cannot directly modify another service's database.

```text
Property Service
       ↓
Property Data

Inspection Service
       ↓
Inspection Data
```

not:

```text
All services
      ↓
ONE GIANT DATABASE
```

A common database platform may be used initially, but ownership remains logically separated.

---

#### Principle 4 — Events represent business facts

Bad:

```text
DatabaseRowInserted
```

Good:

```text
InspectionCompleted
FindingVerified
ReportApproved
QuoteAccepted
ProjectCompleted
WarrantyRegistered
```

Events communicate business meaning.

---

#### Principle 5 — Synchronous calls must be intentional

Use synchronous communication when the caller genuinely needs an immediate response.

Use asynchronous events when work can happen independently.

---

#### Principle 6 — AI is advisory, not authoritative

AI can:

- detect
- classify
- summarize
- compare
- estimate
- recommend
- retrieve
- visualize

AI should not independently:

- certify structural safety
- certify title
- provide definitive legal conclusions
- guarantee financing
- certify insurance coverage

Human/professional verification remains part of the trust architecture.

---

#### Principle 7 — Design for evolution

The system must be able to move from:

```text
MVP
↓
Multi-city
↓
Multi-tenant
↓
B2B
↓
Enterprise
↓
National ecosystem
```

without requiring a complete rewrite.

---

## A.4. High-Level System Architecture

```text
                           USERS
                             |
        +--------------------+--------------------+
        |                    |                    |
     Web App            Customer Mobile      Inspector Mobile
        |                    |                    |
        +--------------------+--------------------+
                             |
                             v
                  +-----------------------+
                  | API GATEWAY / BFF     |
                  | ASP.NET Core          |
                  +-----------+-----------+
                              |
                 +------------+-------------+
                 |                          |
                 v                          v
          Identity / Access            Domain APIs
                 |                          |
                 |          +---------------+---------------+
                 |          |               |               |
                 v          v               v               v
             Identity   Property       Inspection       Evidence
                        Service         Service          Service
                           |               |               |
                           +---------------+---------------+
                                           |
                                           v
                                    EVENT PLATFORM
                                      Kafka/Redpanda
                                           |
             +-----------------------------+-----------------------------+
             |             |               |              |              |
             v             v               v              v              v
            AI          Reports         Passport        Costs        Notifications
         Platform       Engine          Service        Engine          / Integrations
             |             |               |              |              |
             +-------------+---------------+--------------+--------------+
                                           |
                              +------------+------------+
                              |                         |
                              v                         v
                         Search Layer              Analytics
                         OpenSearch               / Warehouse

                              DATA PLATFORM
                                    |
          +-------------------------+-------------------------+
          |                         |                         |
     PostgreSQL               Object Storage               Redis
     service-owned            Documents/media              Cache
```

---

## A.5. Client Layer

### A.5.1 Web Application

Technology:

- Next.js
- React
- TypeScript
- Tailwind CSS
- Design system
- Accessibility-first UI

Primary users:

- customers
- sellers
- buyers
- operations
- administrators
- partners

---

### A.5.2 Customer Mobile Application

Technology:

- React Native
- Expo initially

Capabilities:

- property management
- inspection booking
- document upload
- report viewing
- Passport
- quotes
- project tracking
- notifications

---

### A.5.3 Inspector Mobile Application

Separate application experience.

Capabilities:

- assigned inspections
- property details
- offline checklist
- evidence capture
- photos/videos
- measurements
- findings
- signatures
- completion workflow
- synchronization

Offline-first behavior is important because inspectors may work in basements, remote locations or buildings with poor connectivity.

---

## A.6. API Gateway / BFF

Technology:

**ASP.NET Core**

> **v2.2 implementation note:** default is ASP.NET Core + YARP (`backend/microservices/gateway`). A **Kong** option (open source 3.9, DB-less, same routes and checks) is available at the product owner's request (`backend/microservices/gateway-kong`, Compose profile `kong`). Open-source Kong no longer gets new releases after 3.9; choose a licence before using it in production.

Responsibilities:

- authentication enforcement
- token validation
- request routing
- rate limiting
- API versioning
- tenant context
- request correlation
- response composition
- security policies
- client-specific aggregation
- WAF integration

The gateway must NOT contain business-domain rules.

Bad:

```text
Gateway decides whether a property passes inspection.
```

Good:

```text
Gateway → Inspection Service
```

---

## A.7. Identity and Access Domain

Technology:

**ASP.NET Core**

Potential services:

```text
identity-service
access-service
tenant-service
consent-service
audit-service
```

Responsibilities:

- authentication
- authorization
- roles
- permissions
- organizations
- tenant membership
- service accounts
- partner access
- consent
- session/security policies

Identity is separate from business domains.

---

## A.8. Property Domain

Technology:

**Spring Boot**

Service:

```text
property-service
```

This is one of the core domains.

Responsibilities:

- property creation
- property identity
- property type
- address
- unit
- building
- plot
- project
- metadata
- property relationships
- property lifecycle state

Example:

```text
Property
 ├── Property ID
 ├── Address
 ├── Type
 ├── Unit
 ├── Building
 ├── Area
 ├── Construction Year
 ├── Location
 └── Status
```

The Property Service owns the canonical property identity.

---

## A.9. Inspection Domain

Technology:

**Spring Boot**

Service:

```text
inspection-service
```

Responsibilities:

- inspection orders
- inspection scheduling
- inspector assignment
- inspection templates
- checklist versions
- inspection sessions
- observations
- inspection state
- completion
- QA workflow

State example:

```text
REQUESTED
   ↓
SCHEDULED
   ↓
ASSIGNED
   ↓
IN_PROGRESS
   ↓
SUBMITTED
   ↓
QA_REVIEW
   ↓
APPROVED
   ↓
COMPLETED
```

---

## A.10. Evidence Domain

Technology:

**FastAPI/Python + object storage integration**

Service:

```text
evidence-service
```

Responsibilities:

- evidence metadata
- photo records
- video records
- measurement records
- evidence relationships
- integrity metadata
- evidence classification
- evidence lifecycle

Actual binary files live in object storage.

The service stores metadata and relationships.

Example:

```text
Finding
   ↓
Evidence ID
   ↓
Photo
   ↓
Object Storage
```

---

## A.11. Document Domain

Technology:

**Django**

Service:

```text
document-service
```

Responsibilities:

- document upload
- document versioning
- classification
- metadata
- access permissions
- document lifecycle
- document review workflow
- extraction requests

Example document types:

```text
Sale Deed
Agreement
Tax Receipt
Electricity Bill
Building Approval
Occupancy Certificate
Floor Plan
Maintenance Record
Invoice
Warranty
```

---

## A.12. Document Intelligence

Technology:

**FastAPI / Python**

Service:

```text
document-ai-service
```

Pipeline:

```text
Document
   ↓
Virus Scan
   ↓
OCR
   ↓
Classification
   ↓
Extraction
   ↓
Normalization
   ↓
Cross-document comparison
   ↓
Potential issue
   ↓
Human review
```

AI produces:

```text
EXTRACTED FACT
CONFIDENCE
SOURCE LOCATION
```

not legal certification.

---

## A.13. AI Platform

Technology:

**FastAPI + Python**

The AI platform should be modular.

```text
ai-platform
├── ai-orchestrator
├── vision-service
├── document-ai-service
├── report-ai-service
├── recommendation-service
├── cost-ai-service
└── ml-service
```

---

## A.14. AI Orchestrator

The orchestrator manages AI workflows.

Example:

```text
Inspection Completed
       ↓
AI Orchestrator
       ↓
Image analysis
       ↓
Finding classification
       ↓
Evidence linking
       ↓
Report generation
       ↓
Human review
```

The orchestrator should maintain:

- model version
- prompt version
- input references
- output
- confidence
- execution metadata
- reviewer decision

This is necessary for AI auditability.

---

## A.15. Vision AI

Potential pipeline:

```text
Photo
 ↓
Quality Check
 ↓
Room/Object Detection
 ↓
Potential Condition Detection
 ↓
Classification
 ↓
Confidence
 ↓
Human Review
```

The AI result should be:

```text
Potential dampness indicator
Confidence: Medium (uncalibrated model output)
Evidence: photo-123
Requires professional verification: YES
```

not:

```text
Structure unsafe.
```

---

## A.16. Report Service

Technology:

**Django or Spring Boot**

Service:

```text
report-service
```

Responsibilities:

- report assembly
- report templates
- report versions
- findings
- evidence references
- cost references
- reviewer approvals
- report PDF generation
- customer delivery

Workflow:

```text
Inspection
 ↓
Findings
 ↓
Evidence
 ↓
AI assistance
 ↓
Report Draft
 ↓
Inspector Review
 ↓
QA
 ↓
Final Report
```

---

## A.17. Property Intelligence Domain

This is the central analytical layer.

It should combine:

```text
Property
+
Inspection
+
Evidence
+
Documents
+
Cost
+
Market data
+
Historical events
```

into structured intelligence.

Example:

```text
PROPERTY INTELLIGENCE

Condition
Risk
Evidence
Confidence
Estimated cost
Required action
Professional review
```

---

## A.18. Cost Intelligence

Technology:

**FastAPI / Python**

Service:

```text
cost-intelligence-service
```

Core data loop:

```text
Platform Estimate
       ↓
Vendor Quote
       ↓
Approved Scope
       ↓
Actual Cost
       ↓
Completion
       ↓
Post-work Verification
```

This allows the system to learn:

```text
City
Property Type
Work Type
Area
Material
Severity
Scope
Actual Cost
```

Cost outputs should always contain:

- range
- assumptions
- confidence
- date
- geography
- exclusions

---

## A.19. Decision Engine

Technology:

**Spring Boot + Python intelligence services**

Service:

```text
decision-service
```

Inputs:

```text
Asking Price
+
Property Condition
+
Estimated Repairs
+
Transaction Costs
+
Market Evidence
+
Documentation Status
+
Financing Context
```

Output:

```text
Decision Summary
Risks
Unknowns
Estimated Total Cost
Negotiation Range
Recommended Next Actions
Confidence
```

The system should separate:

```text
FACT
ESTIMATE
PROFESSIONAL OPINION
RECOMMENDATION
```

---

## A.20. Property Passport

Technology:

**Spring Boot**

Service:

```text
passport-service
```

The Passport is the persistent lifecycle record.

```text
Property Passport
├── Identity
├── Documents
├── Inspections
├── Findings
├── Evidence
├── Repairs
├── Renovations
├── Quotes
├── Actual Costs
├── Warranties
├── Maintenance
├── Ownership/transaction events
└── Verification history
```

Important:

The Passport does not blindly copy data from every service.

It maintains a controlled, versioned representation of important lifecycle facts and references.

---

## A.21. Transformation Domain

Technology:

**Spring Boot**

Service:

```text
transformation-service
```

Responsibilities:

- renovation projects
- project scope
- tasks
- milestones
- vendor assignment
- quote acceptance
- work completion
- inspection
- warranty

Workflow:

```text
Finding
 ↓
Recommended Work
 ↓
Quote
 ↓
Approval
 ↓
Project
 ↓
Execution
 ↓
Verification
 ↓
Invoice
 ↓
Warranty
```

---

## A.22. Vendor / Partner Domain

Technology:

**Django + Spring Boot**

Responsibilities:

- service providers
- credentials
- service categories
- geographic coverage
- verification
- performance
- quotations
- contracts
- compliance

The platform should distinguish:

```text
Registered
Verified
Professionally Licensed
Platform Approved
Historically Verified
```

These are different states.

---

## A.23. Integration Domain

Technology:

**Node.js**

Service:

```text
integration-service
webhook-service
notification-service
```

External integrations:

- WhatsApp
- SMS
- Email
- Payment gateway
- Maps
- Calendar
- CRM
- partner systems
- lenders
- insurers
- external data providers

Node is especially useful for API orchestration and webhook-heavy workflows.

---

## A.24. Event Platform

Recommended technology:

**Kafka or Redpanda**

Events should represent business facts.

Examples:

```text
PropertyCreated
PropertyUpdated

InspectionRequested
InspectionScheduled
InspectionStarted
InspectionCompleted

EvidenceUploaded
FindingCreated
FindingVerified

DocumentUploaded
DocumentExtracted
DocumentReviewRequired

ReportGenerated
ReportApproved
ReportDelivered

CostEstimateGenerated
VendorQuoteReceived
QuoteAccepted

ProjectCreated
ProjectCompleted

WarrantyRegistered
PassportUpdated
```

---

## A.25. Event Flow Example

When an inspection completes:

```text
Inspection Service
       |
       | InspectionCompleted
       v
      Kafka
       |
       +--------------------+
       |                    |
       v                    v
Report Service        AI Orchestrator
       |                    |
       v                    v
Report Draft           AI Findings
       |                    |
       +----------+---------+
                  |
                  v
             QA Workflow
                  |
                  v
             ReportApproved
                  |
                  v
               Kafka
                  |
       +----------+-----------+
       |          |           |
       v          v           v
   Passport     Customer     Analytics
    Update      Notify
```

The producer does not need to know which consumers exist.

This is a major advantage of event-driven architecture.

---

## A.26. Event Contracts

Events should have explicit schemas.

Example:

```json
{
  "eventId": "uuid",
  "eventType": "InspectionCompleted",
  "eventVersion": "1.0",
  "occurredAt": "2026-10-06T12:00:00Z",
  "tenantId": "uuid",
  "propertyId": "uuid",
  "inspectionId": "uuid",
  "actorId": "uuid",
  "correlationId": "uuid",
  "payload": {}
}
```

Never publish raw database rows as events.

Events should represent business intent.

---

## A.27. Synchronous vs Asynchronous Communication

### Use REST/gRPC when:

- response is immediately required
- request/response semantics are natural
- operation is lightweight
- strong immediate consistency is required

Example:

```text
Customer
 ↓
Property API
 ↓
Property Service
```

### Use events when:

- multiple services react to an event
- work can happen later
- AI processing is expensive
- notifications are involved
- analytics need the event
- cross-domain synchronization is required

Example:

```text
InspectionCompleted
 ↓
Kafka
 ↓
AI + Report + Passport + Analytics
```

---

## A.28. Avoid the Distributed Monolith

The architecture must explicitly avoid:

```text
Service A → Service B → Service C → Service D
```

for every request.

If a customer request requires seven synchronous calls, the architecture is becoming fragile.

Prefer:

```text
Command
 ↓
One authoritative service
 ↓
Event
 ↓
Independent processing
```

---

## A.29. Saga Pattern

Some workflows span multiple services.

Example:

```text
Inspection Purchase
       ↓
Payment
       ↓
Inspection Order
       ↓
Inspector Assignment
       ↓
Inspection
       ↓
Report
```

Do not use distributed database transactions.

Use a Saga/process workflow.

Example failure:

```text
Payment successful
        ↓
Inspection creation fails
        ↓
Compensation workflow
        ↓
Refund / retry / manual review
```

---


## Performance, Optimization & AI Efficiency Engineering

Performance and optimization are first-class architecture requirements, not a post-launch activity. The platform must continuously optimize application latency, throughput, infrastructure utilization, cloud cost, database efficiency, network usage, media handling, AI latency, AI token consumption, and output quality.

### Optimization Principles

- Measure before optimizing.
- Optimize bottlenecks, not arbitrary code.
- Prefer simple architectures until scale justifies complexity.
- Optimize for quality-adjusted cost, not lowest raw cost.
- Preserve evidence quality, security, correctness, and reliability while optimizing.
- Treat performance budgets and AI budgets as engineering constraints.
- Every optimization must be observable and benchmarkable.

### Performance Domains

```text
Performance Engineering
│
├── Frontend
│   ├── Core Web Vitals
│   ├── bundle size
│   ├── lazy loading
│   ├── caching
│   ├── image/video optimization
│   └── rendering performance
│
├── Backend
│   ├── API latency
│   ├── throughput
│   ├── concurrency
│   ├── connection pooling
│   ├── async processing
│   └── service-to-service calls
│
├── Database
│   ├── query plans
│   ├── indexes
│   ├── connection management
│   ├── partitioning
│   ├── read models
│   └── caching
│
├── Event Platform
│   ├── Kafka throughput
│   ├── partition strategy
│   ├── batching
│   ├── payload size
│   └── consumer efficiency
│
├── Infrastructure
│   ├── CPU/memory utilization
│   ├── autoscaling
│   ├── Kubernetes resources
│   ├── CDN
│   └── cloud cost
│
└── AI
    ├── model selection
    ├── inference latency
    ├── token consumption
    ├── context optimization
    ├── retrieval optimization
    ├── semantic caching
    └── quality/cost trade-offs
```

### AI Token Optimization

AI services must expose measurable usage metadata for every request:

```text
AI Request
├── Feature / Use Case
├── Model
├── Prompt Version
├── Input Tokens
├── Output Tokens
├── Cached Tokens
├── Retrieved Context Size
├── Latency
├── Estimated Cost
├── Quality / Evaluation Score
└── Result Reuse / Cache Status
```

#### Context Optimization

Do not repeatedly send an entire Property Passport or document corpus to an LLM. Use intent-aware retrieval and send only the evidence and facts required for the task.

```text
User Request
    ↓
Intent Classification
    ↓
Relevant Property Data
    ↓
Relevant Evidence
    ↓
Relevant Documents
    ↓
Compact Context
    ↓
LLM
```

#### Model Routing

Use the least expensive model that satisfies the required quality and risk level:

```text
Simple extraction / classification
        ↓
Small / fast model

Moderate reasoning
        ↓
Mid-tier model

Complex property intelligence
        ↓
Advanced reasoning model

High-risk / critical decision support
        ↓
Advanced model + evidence + human review
```

Model routing must be evaluated against accuracy, latency, cost, and failure rates.

#### AI Caching

Where safe, cache deterministic or repeatable AI results using an input fingerprint that can include:

- property/version identifier
- source/evidence version
- prompt version
- model version
- retrieval/knowledge version
- relevant feature parameters

Never reuse stale intelligence when the underlying property evidence has materially changed.

#### AI Quality Gate

Token reduction must never override critical quality requirements. For inspection findings, document intelligence, legal-adjacent workflows, structural concerns, and customer-facing decisions, optimization is accepted only when required quality thresholds remain satisfied.

### Performance Budgets

Each major application and service should eventually define budgets for:

- p50/p95/p99 latency
- error rate
- throughput
- CPU/memory utilization
- database query latency
- event processing lag
- frontend bundle size
- media payload size
- AI latency
- AI token usage
- AI cost per workflow

Targets should be established through baseline measurement rather than arbitrary numbers.

### Optimization Lifecycle

```text
BUILD
  ↓
MEASURE
  ↓
PROFILE
  ↓
IDENTIFY BOTTLENECK
  ↓
OPTIMIZE
  ↓
LOAD / STRESS TEST
  ↓
QUALITY + SECURITY TEST
  ↓
COST TEST
  ↓
DEPLOY
  ↓
MONITOR
  ↓
CONTINUOUS OPTIMIZATION
```

### Optimization Observability

OpenTelemetry-based tracing and metrics should connect user requests to downstream services, database queries, events, external APIs, and AI calls. AI observability should additionally report token usage, model choice, cache hit rate, retrieval size, latency, cost, and evaluation results.

### Cost-Aware Architecture

Architecture reviews should consider both technical performance and total cost of ownership:

```text
Performance
+
Reliability
+
Security
+
Developer Complexity
+
Cloud Cost
+
AI Cost
+
Quality
=
Architecture Decision
```

The objective is not maximum performance at any cost. The objective is the best reliable customer experience and intelligence quality for the required economic envelope.

### Optimization Governance

Create recurring performance and AI-efficiency reviews covering:

- top slow endpoints
- expensive database queries
- highest-cost services
- highest-cost AI workflows
- token growth
- cache effectiveness
- cloud resource utilization
- regressions after releases
- quality regressions caused by optimization

This capability is part of the software development plan from Day 1 and evolves continuously as traffic, data volume, AI usage, and product complexity increase.

## A.30. Outbox Pattern

For reliable event publishing:

```text
Business Transaction
       ↓
Service Database
       +
Outbox Record
       ↓
Commit
       ↓
Outbox Publisher
       ↓
Kafka
```

This prevents the classic problem:

```text
DB updated
BUT
event never published
```

---

## A.31. Data Architecture

Initial logical structure:

```text
                    DATA PLATFORM

       +----------------+----------------+
       |                |                |
       v                v                v
 PostgreSQL        Object Storage      Redis
 Service Data      Documents/Media      Cache
       |
       +-------------------+
       |
       v
 Search / Analytics
```

---

## A.32. Database Ownership

Logical ownership:

```text
Property DB
Inspection DB
Evidence DB
Document DB
Passport DB
Project DB
Identity DB
```

At MVP stage these may run on the same PostgreSQL cluster.

Later they can be separated physically.

The architectural boundary exists before infrastructure separation.

---

## A.33. Object Storage

Use object storage for:

- photos
- videos
- PDFs
- reports
- contracts
- invoices
- floor plans
- generated documents

Example:

```text
object://property/{propertyId}/
    documents/
    inspections/
    evidence/
    reports/
    projects/
    warranties/
```

Access should use controlled, time-limited URLs rather than exposing buckets publicly.

---

## A.34. Search Architecture

OpenSearch can support:

- property search
- document search
- finding search
- vendor search
- Passport search
- operational search

Example:

```text
"show properties with unresolved waterproofing findings"
```

The search index is a derived read model, not the system of record.

---

## A.35. AI Retrieval Architecture

Potential stack:

```text
Documents
   ↓
Chunking
   ↓
Embeddings
   ↓
Vector Store
   ↓
Metadata Filtering
   ↓
Retrieval
   ↓
LLM
   ↓
Cited Answer
```

AI responses should reference source evidence.

For example:

```text
Question:
"When was waterproofing completed?"

Answer:
"Waterproofing was recorded as completed in May 2027."

Evidence:
Invoice #...
Completion inspection...
Warranty document...
```

---

## A.36. CQRS

Use CQRS selectively.

Do not force CQRS everywhere.

Good use:

```text
Operational database
       ↓
Events
       ↓
Read model
       ↓
Customer dashboard
```

For complex Passport/dashboard queries:

```text
Multiple domain events
       ↓
Passport read model
       ↓
Fast customer query
```

---

## A.37. Property Evidence Graph

Long-term architecture:

```text
                    PROPERTY
                       |
        +--------------+--------------+
        |              |              |
     Document       Inspection       Event
        |              |              |
        v              v              v
      Claim          Finding        Action
        |              |              |
        +--------------+--------------+
                       |
                     Evidence
                       |
          +------------+------------+
          |            |            |
         Cost        Quote       Invoice
          |            |            |
          +------------+------------+
                       |
                    Project
                       |
                    Warranty
```

This becomes the backbone of Property Intelligence.

---

## A.38. Security Architecture

Security must be layered.

```text
Internet
   ↓
CDN / WAF
   ↓
API Gateway
   ↓
Identity / Authorization
   ↓
Service Authorization
   ↓
Data Access Policies
   ↓
Audit
```

Required:

- OAuth/OIDC
- short-lived access tokens
- refresh token security
- RBAC
- ABAC where needed
- tenant isolation
- encryption in transit
- encryption at rest
- secret management
- audit logs
- security monitoring
- data retention policies
- consent management

---

## A.39. Service-to-Service Security

Use:

```text
TLS
+
service identity
+
authorization
```

At larger scale:

```text
mTLS
+
service mesh
```

Do not rely only on the network boundary.

Each service should assume requests may be untrusted.

---

## A.40. Tenant Isolation

The platform should support:

```text
Platform
 ├── Tenant A
 │    ├── Users
 │    ├── Properties
 │    └── Reports
 │
 └── Tenant B
      ├── Users
      ├── Properties
      └── Reports
```

Tenant identity must flow through:

```text
Gateway
 ↓
Service
 ↓
Database policy
 ↓
Audit
```

No service should rely solely on a UI-level tenant filter.

---

## A.41. Observability

Use OpenTelemetry across services.

Collect:

```text
Metrics
Logs
Traces
Events
```

Example trace:

```text
Customer Request
 ↓
Gateway
 ↓
Property Service
 ↓
Inspection Service
 ↓
Kafka
 ↓
AI Service
 ↓
Report Service
```

A single correlation/trace ID should allow operations teams to follow the complete transaction.

---

## A.42. Reliability Patterns

Required patterns:

- timeout
- retry with exponential backoff
- circuit breaker
- bulkhead isolation
- idempotency
- dead-letter queues
- backpressure
- health checks
- graceful degradation

Example:

If AI is unavailable:

```text
Inspection still completes.
Report enters:
AI assistance unavailable.
Human workflow continues.
```

AI must not become a single point of failure.

---

## A.43. Deployment Architecture

Development:

```text
Docker Compose
```

Staging:

```text
Kubernetes
Managed PostgreSQL
Kafka
Object Storage
Redis
Observability
```

Production:

```text
Cloud
 |
Kubernetes
 |
+-------------------------+
| Services                |
| Spring / .NET / Python  |
| Django / Node           |
+-------------------------+
 |
+----------+---------+---------+
|          |         |         |
DB        Kafka     Redis    Storage
```

---

## A.44. Kubernetes

Kubernetes should manage:

- deployments
- replicas
- health checks
- rolling updates
- autoscaling
- service discovery
- configuration
- secrets integration

Do not deploy every small component independently on day one.

Start with a controlled set of production services.

---

## A.45. CI/CD

Each service should have:

```text
Repository
 ↓
Build
 ↓
Unit Tests
 ↓
Security Scan
 ↓
Container Build
 ↓
Integration Tests
 ↓
Contract Tests
 ↓
Deploy Staging
 ↓
Smoke Tests
 ↓
Production
```

A service should be independently deployable.

---

## A.46. Repository Strategy

Recommended initially:

```text
platform/
│
├── frontend/
│
├── services/
│   ├── identity/
│   ├── property/
│   ├── inspection/
│   ├── evidence/
│   ├── documents/
│   ├── passport/
│   ├── reports/
│   ├── ai/
│   ├── cost/
│   ├── decision/
│   ├── transformation/
│   └── integrations/
│
├── mobile/
│   ├── customer/
│   └── inspector/
│
├── contracts/
│   ├── openapi/
│   ├── events/
│   └── protobuf/
│
├── infrastructure/
│   ├── docker/
│   ├── kubernetes/
│   ├── terraform/
│   └── environments/
│
├── docs/
│
└── tooling/
```

A monorepo is reasonable initially if the team is small.

Repositories can be split later if organizational boundaries justify it.

---

## A.47. Initial MVP Service Set

Do NOT launch with 20+ production microservices.

**v2.1:** the list below is the MVP set of **modules** inside one deployable modular monolith (Section 42), not ten separately deployed services.

Recommended MVP:

```text
1. Identity Service
2. Property Service
3. Inspection Service
4. Evidence Service
5. Document Service
6. Report Service
7. AI Service
8. Operations Service
9. Notification/Integration Service
10. Payment Service
```

The Passport can initially live as a module within Property/Lifecycle and become its own service once its boundaries are validated.

Cost intelligence can initially be part of the AI/Intelligence service.

---

## A.48. MVP Communication

```text
Customer
   ↓
Gateway
   ↓
Property Service
   ↓
Inspection Service
   ↓
Evidence Service
   ↓
AI Service
   ↓
Report Service
   ↓
Customer
```

Asynchronous:

```text
InspectionCompleted
 ↓
Kafka
 ├── AI
 ├── Report
 ├── Operations
 ├── Analytics
 └── Passport
```

---

## A.49. First End-to-End Business Flow

### Buyer orders inspection

```text
1. Customer creates property
2. Customer requests inspection
3. Payment is authorized
4. Inspection order created
5. Operations assigns inspector
6. Inspector receives assignment
7. Inspector visits property
8. Inspector captures evidence
9. Inspection submitted
10. AI analyzes evidence
11. Inspector reviews findings
12. Report generated
13. QA approves
14. Report delivered
15. Property record updated
16. Passport/read model updated
17. Customer sees decision intelligence
```

---

## A.50. Failure Scenario

Suppose AI fails.

```text
InspectionCompleted
       ↓
Kafka
       ↓
AI Service unavailable
       ↓
Retry
       ↓
Still unavailable
       ↓
Dead-letter / retry queue
       ↓
Human review workflow
```

The inspection platform continues operating.

---

## A.51. Data Consistency Model

Use:

#### Strong consistency

Within a single service transaction.

Example:

```text
Inspection status
```

#### Eventual consistency

Across services.

Example:

```text
Inspection completed
       ↓
Passport updates 1–5 seconds later
```

This is acceptable.

Do not attempt global ACID transactions across all microservices.

---

## A.52. API Design

Every service exposes domain APIs.

Example:

```text
POST /v1/properties
GET  /v1/properties/{id}

POST /v1/inspections
GET  /v1/inspections/{id}
POST /v1/inspections/{id}/complete

POST /v1/evidence
GET  /v1/evidence/{id}

POST /v1/documents
GET  /v1/documents/{id}

GET /v1/reports/{id}
POST /v1/reports/{id}/approve
```

API contracts should be versioned.

---

## A.53. API Standards

Every API should standardize:

- authentication
- authorization
- pagination
- filtering
- sorting
- error format
- request IDs
- correlation IDs
- idempotency keys
- API versioning
- timestamps
- localization
- rate limits

---

## A.54. Domain Ownership

| Domain | Primary Service | Technology |
|---|---|---|
| Identity | Identity | ASP.NET Core |
| Tenant | Tenant | ASP.NET Core |
| Property | Property | Spring Boot |
| Inspection | Inspection | Spring Boot |
| Evidence | Evidence | FastAPI |
| Documents | Documents | Django |
| AI | AI Platform | FastAPI |
| Reports | Report | Django/Spring |
| Cost | Cost Intelligence | FastAPI |
| Decision | Decision | Spring + Python |
| Passport | Passport | Spring Boot |
| Transformation | Projects | Spring Boot |
| Operations | Operations | Django |
| Integrations | Integration | Node.js |
| Notifications | Notification | Node.js |
| Design (AI Designer) | Design | FastAPI (AI calls) + core module — later phase |

The Technology column is the target state. At MVP these domains are modules in one backend language (Section 42).

---

## A.55. What Should NOT Be a Microservice Yet

Avoid premature decomposition.

Do not initially create separate services for:

```text
Photo
Video
Measurement
Room
Finding
Recommendation
Warranty
Invoice
Quote
```

These are entities/modules inside larger bounded contexts unless scale or team ownership proves they deserve separation.

A service should be cohesive enough to justify independent deployment and operational overhead.

---

## A.56. Architectural Evolution

### Stage 1 — Validation

```text
1 modular monolith (10–12 internal modules)
Shared PostgreSQL infrastructure
Outbox + simple durable queue (Kafka when justified)
Object Storage
Redis
```

### Stage 2 — Growth

```text
Independent databases
Dedicated AI infrastructure
Search cluster
Read models
Advanced observability
```

### Stage 3 — Scale

```text
Kubernetes
Autoscaling
Dedicated Kafka clusters
Multi-region capability where required
Advanced service mesh
Data warehouse
ML platform
```

### Stage 4 — Enterprise

```text
Multi-tenant enterprise
B2B APIs
Partner ecosystem
Finance
Insurance
Developer platform
Institutional data products
```

---

## A.57. Architecture Decision: Polyglot Microservices

**Status (v2.1):** target state. The MVP is a modular monolith in one backend language (Section 42); services are extracted when Section 109's criteria are met.

The system explicitly permits:

```text
Java
.NET
Python
Django
Node.js
```

But polyglot development requires platform standards.

Every service must conform to:

```text
Authentication
Authorization
Logging
Metrics
Tracing
Health endpoints
Error contracts
API conventions
Event conventions
Container conventions
Security scanning
CI/CD
```

The language/framework can differ.

The engineering contract cannot.

---

## A.58. Architecture Decision: Kafka

Kafka/Redpanda is recommended as the event backbone because the platform will eventually produce a high-value stream of lifecycle events.

Examples:

```text
Property events
Inspection events
Evidence events
Cost events
Project events
Warranty events
Maintenance events
Transaction events
```

This event history can later support analytics, ML and lifecycle intelligence.

---

## A.59. Architecture Decision: Property Intelligence as a Platform Layer

Do not allow individual services to independently invent intelligence.

Instead:

```text
Raw Operational Data
       ↓
Evidence
       ↓
Intelligence Layer
       ↓
Decision Layer
```

This prevents duplicated business logic.

---

## A.60. Architecture Decision: Property Passport

Passport should become a controlled aggregation of verified lifecycle facts.

It should not become:

```text
A random document folder.
```

It should become:

```text
A structured property history
with evidence-backed claims.
```

---

## A.61. Architecture Decision: Human-in-the-Loop

Critical workflow:

```text
AI Detection
    ↓
Confidence
    ↓
Human Review
    ↓
Verification
    ↓
Customer-facing conclusion
```

This should be implemented into the architecture rather than treated as an operational exception.

---

## A.62. Core Trust Model

The trust model is defined in Section 10 as three independent dimensions — assessment coverage, verification level and issue lifecycle — with severity and confidence as separate attributes. This replaces the earlier single list of states and is preferable to a simplistic property score.

---

## A.63. Critical Architectural Risks

#### Risk 1 — Too many microservices

Mitigation:

- bounded contexts
- service ownership
- merge services when boundaries are weak

#### Risk 2 — Chatty services

Mitigation:

- events
- read models
- aggregate boundaries

#### Risk 3 — Shared database

Mitigation:

- service-owned schemas
- API/event communication

#### Risk 4 — AI dependency

Mitigation:

- asynchronous AI
- human fallback
- retry/DLQ

#### Risk 5 — Event inconsistency

Mitigation:

- transactional outbox
- idempotent consumers
- event versioning

#### Risk 6 — Data privacy

Mitigation:

- least privilege
- encryption
- consent
- tenant isolation
- auditability

#### Risk 7 — Polyglot operational complexity

Mitigation:

- common engineering standards
- containers
- observability
- platform tooling
- limited number of technologies

---

## A.64. Final System Design

The target architecture is:

```text
                           CLIENTS
                              |
                  +-----------+-----------+
                  |                       |
                WEB                    MOBILE
                  |                       |
                  +-----------+-----------+
                              |
                       API GATEWAY
                        ASP.NET Core
                              |
             +----------------+----------------+
             |                                 |
        IDENTITY                         DOMAIN SERVICES
             |                                 |
             |        +------------------------+------------------------+
             |        |            |            |          |            |
             |        v            v            v          v            v
             |    PROPERTY     INSPECTION    EVIDENCE   DOCUMENT      REPORT
             |    Spring       Spring        FastAPI    Django        Spring/Django
             |        |            |            |          |            |
             |        +------------+------------+----------+------------+
             |                                 |
             |                              EVENTS
             |                              Kafka
             |                                 |
             |          +----------------------+----------------+
             |          |          |            |              |
             |          v          v            v              v
             |         AI        COST       PASSPORT      TRANSFORMATION
             |       FastAPI    FastAPI      Spring          Spring
             |          |          |            |              |
             |          +----------+------------+--------------+
             |                                 |
             |                          READ / SEARCH
             |                                 |
             |                 +---------------+---------------+
             |                 |               |               |
             |              Redis          OpenSearch       Analytics
             |                 |
             +-----------------+-------------------------------+
                               |
                       DATA PLATFORM
                               |
               +---------------+---------------+
               |               |               |
          PostgreSQL      Object Storage      Kafka
```

---

## A.65. The Most Important Design Rule

The platform should be understood as:

```text
                    PROPERTY
                       ↓
                    EVIDENCE
                       ↓
                  INTELLIGENCE
                       ↓
                    DECISION
                       ↓
                   PASSPORT
                       ↓
                 TRANSFORMATION
                       ↓
                   LIFECYCLE
```

The microservices are implementation boundaries around these business capabilities.

The architecture is therefore **not**:

> “A collection of Django, Spring, .NET, FastAPI and Node services.”

It is:

> **A Property Intelligence platform whose bounded contexts happen to use different technologies where those technologies provide a meaningful advantage.**

---

## A.66. Recommended Next Architecture Documents

This System Design should become the parent architecture document.

The next documents should be produced in this order:

```text
01 — Domain & Bounded Context Design
        ↓
02 — Service Boundary Specification
        ↓
03 — Database Architecture & ERD
        ↓
04 — Event Architecture & Kafka Contracts
        ↓
05 — API Architecture & OpenAPI
        ↓
06 — Authentication / Authorization Design
        ↓
07 — AI Platform Architecture
        ↓
08 — Evidence Graph Architecture
        ↓
09 — Property Passport Architecture
        ↓
10 — Infrastructure / Kubernetes Architecture
        ↓
11 — DevOps / CI/CD Architecture
        ↓
12 — Observability Architecture
        ↓
13 — Security & Privacy Architecture
        ↓
14 — Application UX Architecture
        ↓
15 — Development Roadmap
```

---

## A.67. Architecture Status

| Area | Status |
|---|---|
| Overall Architecture | **BASELINE** |
| Microservices Direction | **APPROVED AS TARGET; MVP = MODULAR MONOLITH** |
| Polyglot Backend | **APPROVED WITH GOVERNANCE** |
| DDD/Bounded Contexts | **REQUIRED** |
| Event-Driven Architecture | **APPROVED** |
| Kafka/Redpanda | **RECOMMENDED WHEN JUSTIFIED; outbox + simple queue at MVP** |
| Service-Owned Data | **REQUIRED** |
| PostgreSQL | **PRIMARY TRANSACTIONAL DB** |
| Object Storage | **REQUIRED** |
| Redis | **RECOMMENDED** |
| OpenSearch | **LATER / RECOMMENDED** |
| Kubernetes | **PRODUCTION TARGET** |
| AI as Separate Platform | **APPROVED** |
| Human-in-the-loop | **REQUIRED** |
| Property Passport | **CORE DOMAIN** |
| Evidence Graph | **CORE LONG-TERM CAPABILITY** |
| Finance | **FUTURE DOMAIN** |
| Insurance | **FUTURE DOMAIN** |
| Marketplace | **FUTURE DOMAIN** |
| AI Designer & Interior Studio | **APPROVED FUTURE PRODUCT LINE** |

---

## A.68. Final Recommendation

Freeze this as the **System Architecture baseline**, but do not freeze the exact number of microservices.

The next architecture exercise should be **Domain Decomposition / Bounded Context Design**.

That exercise should answer, precisely:

1. What is the canonical Property entity?
2. Which service owns each property field?
3. Which service owns each business rule?
4. Which entities are aggregates?
5. Which services need synchronous communication?
6. Which interactions become events?
7. What are the exact Kafka topics?
8. What are the event schemas?
9. Which databases/schemas belong to each service?
10. Which services should exist in MVP versus later phases?

Only after those answers should implementation repositories be created.

---

### Reference Architecture Principles

This design follows established microservice architecture guidance around bounded contexts, business-capability-oriented service boundaries, service-owned data, API gateways, asynchronous messaging, event schemas, observability and avoiding overly granular services.

The event model also follows the distinction between domain events and cross-service integration events, with integration events handled asynchronously.

# 139. Version and Change Record

| Version | Date | Change |
|---|---|---|
| 1.0 | October 2026 | Original consolidated product, architecture, software-development and business plan |
| 2.0 | 5 December 2026 | Consolidated SSOT and added current research on Figma, v0, OpenCode, Claude Code, Codex; merged the detailed service-level system design appendix; added complete Figma and v0 phase prompt systems; added coding-agent engineering workflow, shared instructions, quality gates, and current execution sequence |
| 2.1 | 5 December 2026 | Review fixes: trust model split into independent dimensions; platform conflict-of-interest safeguards; India-specific TCO costs, negotiation-range caveat, DPDP Act, and market-access / substitute / liability / data-source risks; MVP backend set as a modular monolith (polyglot microservices = target state; Kafka when justified); sequencing reconciled with Phase 0; design priority reordered (Health Report and Inspector Capture before Intake); added Phases 18–20 (Inspector Capture, Minimal Operations, AI Designer) with Figma and v0 prompts; free-plan tooling notes; added Section 137 AI Designer & Interior Design Studio (full customer design freedom, decoration, lighting, furniture placement, modular kitchen, wardrobe, templates, consultation mode, future custom model) and Section 138 Phase 0 Operating Plan; removed export artefacts and fixed appendix numbering |
| 2.2 | 6 December 2026 | Added Section 140 Workforce App and Admin Panel (roles, 13 modules, W1–W3 phasing, design and security, repository and backend changes) and Section 141 Mobile Apps (React Native + Expo, inspector app first, customer app second, backend additions for mobile, accounts needed); notes in Sections 32, 35, 40 and 95 |

