# Event contract

Services never call each other in a chain (SSOT 48). Each keeps a local copy of what it needs from the others' events. This page is the contract for those events: change a payload here first, and keep it backwards compatible (add fields; never rename or remove one without a new `eventVersion`).

Every message is an envelope (SSOT 101), written by the producer's outbox in the same transaction as the change:

```json
{ "eventId": "uuid", "eventType": "PropertyCreated", "eventVersion": 1, "occurredAt": "2026-12-12T09:00:00Z",
  "producer": "property-service", "aggregateId": "PI-IND-2026-000123", "correlationId": null, "payload": { } }
```

The Kafka message key is `aggregateId`, so the events of one property or job arrive in order. Payloads carry the **current state** of what others copy, so a consumer can apply them again without harm. Personal data is kept to what a consumer needs: user ids (opaque Keycloak subjects), never notes, QA, audit trails or document contents.

## Topics and payloads

### `property.events` (property-service)

| Event | Payload | Consumers |
|---|---|---|
| `PropertiesMerged` | `from`, `into`, `intoTitle` (staff merged a duplicate of the same customer) | inspection-service (moves jobs), document-service (moves documents, cases, quote requests and vendor projects), design-service (designs that use the report) |
| `PropertyCreated` | `propertyId`, `title`, `location`, `type`, `intent`, `createdBy`, `address` (the address, or "city — listing: URL") | inspection-service (bookings are owner only; the inspector's address; the property shown in the delivered report), document-service (documents are owner only), ai-service (customers ask only about their own properties), notification-service |

### `inspection.events` (inspection-service)

| Event | Payload | Consumers |
|---|---|---|
| `InspectionRequested`, `PaymentCaptured`, `InspectionScheduled`, `InspectionStarted`, `InspectionSubmitted`, `QaReviewStarted`, `FindingReviewed`, `InspectionReturned`, `ReportApproved`, `ReportDelivered`, `InspectionCancelled`, `RefundCompleted` | `jobId`, `propertyId`, `customerId`, `inspectorId`, `product`, `priceInr`, `listPriceInr`, `discountInr`, `offer` (the offer's label or null), `status`, `payment`, `requestedAt`, `scheduledAt` | property-service (`job_view`: the customer's jobs), evidence-service (who may see a job's files), document-service (cases link to the customer's jobs; refunds need a paid job), notification-service |
| `InspectorChanged` | `inspectorId`, `userId` (linked Keycloak user, or null), `active` | evidence-service (an inspector sees only their jobs' files) |
| `PaymentRecorded` | `recordId`, `jobId`, `kind` (PAYMENT or REFUND), `amountInr`, `method`, `recordedBy` (never card or account details) | notification-service (receipts), audit log |
| `InternalNotesChanged` | `jobId` (the notes stay in inspection-service) | audit log |
| `ReportPublished` | `propertyId`, `jobId`, `reportVersion`, `workspace` (the customer workspace exactly as the API returns it, built by `publishWorkspace`) | property-service (stores it as the property's workspace; never replaces the public sample), ai-service (the assistant answers from it), document-service (each finding's id, photos and estimate, for quote requests) |
| `PoliciesAccepted` | `customerId`, `termsVersion`, `privacyNoticeVersion`, `source` ("account"), `at` | backoffice privacy (records the consent and publishes `ConsentRecorded`) |

### Buying decision (monolith: property area; services: `property.events`)

| Event | Payload | Consumers |
|---|---|---|
| `DecisionInputsSaved` | `propertyId`, `comparables` (how many), `loan` (yes or no); never the figures | audit log |

### Passport (monolith: passport area; services: `property.events`)

| Event | Payload | Consumers |
|---|---|---|
| `PassportEntryAdded`, `PassportEntryWithdrawn`, `PassportEntryVerified` | `propertyId`, `kind`, `documents` (how many); `propertyId`; `level` | audit log |
| `PassportShared`, `PassportShareRevoked`, `PassportShareViewed` | `propertyId`, for a new link also `scope`, `includeDocuments`, `days` (never the recipient's name or the secret) | audit log |
| `PassportCorrectionRequested`, `PassportCorrectionWithdrawn`, `PassportCorrectionDecided` | `propertyId`, `eventId` or `decision` (never the text) | audit log |

### `report.events` (reports area of the monolith; services: `inspection.events`)

| Event | Payload | Consumers |
|---|---|---|
| `ReportCorrectionRequested`, `ReportCorrectionDecided` | `jobId`, `correctionId`, `from` or `decision` (never the text) | audit log |
| `ReportCorrectionDeclined` | `jobId`, `correctionId`, `decision` (a mistake the customer reported was rejected) | notifications (customer) |
| `ReportCorrected` | `jobId`, `version` (a delivered report was corrected; the services also publish `ReportPublished` with the new workspace) | notifications and push (customer) |

### `evidence.events` (evidence-service)

| Event | Payload | Consumers |
|---|---|---|
| `EvidenceStored` | `evidenceId`, `jobId`, `checklistItemId`, `fileName`, `storedAt`, `createdBy`, `sha256`, `contentType` (after the stored file's size and SHA-256 were checked) | inspection-service (links photos to report findings when the report is delivered) |

### `backoffice.events` (document-service: documents, support, privacy, configuration and partners)

| Event | Payload | Consumers |
|---|---|---|
| `SettingsChanged` | `products` (`name`, `description`, `siteVisit`, `priceInr`, `cityPrices`, `available`), `offers`, `cities`, `features` (`bookings`, `onlinePayments`, `assistant`, `documentUploads`), `policies` (`termsVersion`, `privacyNoticeVersion`), `aiPrices` (`provider`, `model`, `inputPerMillionInr`, `outputPerMillionInr`) | inspection-service (quotes and bookings: prices per city, offers, cities served, the bookings and online payment switches; the policy versions to accept), property-service (the online payment switch), ai-service (usage estimate, the assistant switch) |
| `DocumentChanged` | `documentId`, `propertyId`, `type`, `status`, `reviewer`, `stored` (false when deleted), `customerView` (the document as the customer's workspace lists it) | property-service (staff property page; current documents in the customer's workspace) |
| `SupportCaseChanged` | `caseId`, `propertyId` (or null), `subject`, `kind`, `status`, `stage` (messages stay in support) | property-service (staff property page) |
| `DisputeRefundDecided` | `caseId`, `jobId`, `reason`, `decidedBy` (a dispute decided with a refund; sent only for a paid job) | inspection-service (`START_REFUND`: the job's payment becomes refund pending) |
| `DocumentAiReviewSuggested`, `DocumentAiReviewDecided` | `documentId`, and `propertyId` and `fields` (how many), or `decision` and `edited`; never what the document says | audit log |
| `CostItemCreated`, `CostItemUpdated` | `itemId`, and `system` and `unit`, or `active` | audit log |
| `VendorRegistered`, `VendorChecked` | `vendorId`, and `categories` (how many) or `decision` | audit log |
| `QuoteRequested` | `requestId`, `propertyId` (or null), `category`, `invited` (how many), `startedBy`; never the customer or the description | property-service (what a merge moves) |
| `VendorQuoteReceived` | `requestId`, `vendorId`, `version`; never the price | audit log |
| `VendorQuoteAccepted` | `projectId`, `propertyId` (or null), `requestId`, `quoteId`, `vendorId`; never the contact that was shared | property-service (what a merge moves) |
| `VendorProjectUpdated` | `projectId`, `action`, `status` | audit log |
| `VendorWorkPaid` | `projectId`, `propertyId`, `entryId`, `actualCost` (all that the customer recorded as paid) | property-service (updates the cost, unless staff verified the entry) |
| `VendorWorkConfirmed` | `projectId`, `propertyId`, `ownerId`, `entryId`, `date`, `kind`, `title`, `provider`, `actualCost` (what the customer recorded as paid, or null), `warranty`, `createdAt` | property-service (adds it to the Passport once, as owner reported) |
| `DesignApprovedForQuote` | `designId`, `version`, `requestId` | audit log |
| `ConsentRecorded` | `customerId`, `purpose` ("service" or "ai-training"), `granted`, `termsVersion`, `privacyNoticeVersion`, `at` | inspection-service (who still has to accept the current terms) |
| `DeletionRequested` | `requestId` | none yet (notifications later: tell the privacy team) |
| `CustomerDataDeleted` | `requestId`, `erase`, `anonymise`, `keep` (counts from the deletion plan; no personal data) | none yet (audit later) |

### `design.events` (design-service: the Design Studio and the product catalogue)

Never a plan, a message, a name or a photo: ids and counts only.

| Event | Payload | Consumers |
|---|---|---|
| `DesignCreated` | `designId`, `template`, `linked`, `propertyId` (or null) | property-service (what a merge moves) |
| `DesignVersionSaved` | `designId`, `version`, `source`, and how many rooms and items | none yet |
| `DesignReportUnlinked`, `DesignDeleted` | `designId` | property-service (what a merge moves) |
| `ProductAdded`, `ProductChanged`, `ProductPublished`, `ProductRetired` | `type` or `status` | none yet |

Account deletion is not an event saga: document-service calls each service's `/internal/privacy/customers/{id}` (export part, and the deletion plan's jobs and property ids) and `/erase` directly, in parallel and one level deep, with `X-Internal-Token`. Every erase is idempotent, so a request that failed part way stays RECEIVED and is safe to run again. `CustomerDataDeleted` only records the outcome.

Until `SettingsChanged` arrives, inspection-service starts from the defaults in `packages/domain` (generated into `Defaults.java` by `scripts/gen-access.mjs`).
