import { test } from "node:test";
import assert from "node:assert/strict";
import type { OpsJob } from "../src/operations.ts";
import type { SupportCase } from "../src/support.ts";
import type { StoredDocument } from "../src/documents.ts";
import {
  anonymiseCase,
  anonymiseJob,
  consentChangeProblem,
  currentConsents,
  deletionPlan,
  deletionRequestProblem,
  DRAFT_POLICIES,
  eraseDocument,
  needsAcceptance,
  newConsent,
  policyProblems,
} from "../src/privacy.ts";
import { settingsProblems, withDefaults } from "../src/settings.ts";
import { permissionsFor } from "../src/access.ts";

const job = (o: Partial<OpsJob>): OpsJob => ({
  id: "J", propertyId: "P1", propertyTitle: "T", city: "Indore", customerName: "Asha", customerId: "u1", customerEmail: "asha@example.com", customerPhone: "+919800000000",
  accessContact: "Seller, +919811111111", whatsappOptIn: true, product: "Inspection + Report", priceInr: 14900, payment: "PAID", status: "DELIVERED",
  requestedAt: "2026-12-01T10:00:00Z", scheduledAt: null, inspectorId: null, customerNotes: "Gate code 1234", internalNotes: "", qa: [], audit: [], ...o,
});
const kase = (o: Partial<SupportCase>): SupportCase => ({
  id: "C1", kind: "QUESTION", subject: "s", customerId: "u1", customerName: "Asha", propertyId: null, jobId: null, status: "CLOSED", stage: null, outcome: null,
  messages: [{ at: "2026-12-01T10:00:00Z", from: "customer", author: "Asha", text: "hi", internal: false }, { at: "2026-12-01T11:00:00Z", from: "staff", author: "Ravi", text: "hello", internal: false }],
  createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z", ...o,
});
const doc = (o: Partial<StoredDocument>): StoredDocument => ({
  id: "D1", propertyId: "P1", type: "Sale deed", fileName: "deed.pdf", contentType: "application/pdf", sizeBytes: 10, sha256: "a".repeat(64), objectKey: "properties/P1/documents/D1",
  stored: true, status: "UPLOADED", documentDate: null, uploadedBy: "u1", uploadedAt: "2026-12-01T10:00:00Z", reviewer: null, notes: [], ...o,
});

test("consent: latest decision per purpose; new policy versions need acceptance again", () => {
  const at = (h: number) => `2026-12-01T${String(h).padStart(2, "0")}:00:00Z`;
  const records = [
    newConsent({ id: "1", customerId: "u1", purpose: "ai-training", granted: true, policies: DRAFT_POLICIES, at: at(9), source: "account" }),
    newConsent({ id: "2", customerId: "u1", purpose: "ai-training", granted: false, policies: DRAFT_POLICIES, at: at(10), source: "account" }),
    newConsent({ id: "3", customerId: "u2", purpose: "service", granted: true, policies: DRAFT_POLICIES, at: at(9), source: "intake" }),
  ];
  assert.equal(currentConsents(records, "u1")["ai-training"]?.granted, false);
  assert.equal(currentConsents(records, "u1").service, null);
  assert.equal(needsAcceptance(records, "u1", DRAFT_POLICIES), true);
  assert.equal(needsAcceptance(records, "u2", DRAFT_POLICIES), false);
  assert.equal(needsAcceptance(records, "u2", { ...DRAFT_POLICIES, termsVersion: "2027-01" }), true);
  assert.match(consentChangeProblem("service", false) ?? "", /request deletion/);
  assert.equal(consentChangeProblem("ai-training", false), null);
  assert.equal(policyProblems({ ...DRAFT_POLICIES, termsVersion: "bad version!" }).length, 1);
});

test("settings saved before policies existed get the draft policies", () => {
  const s = withDefaults({ products: [], aiPrices: [], updatedAt: null, updatedBy: null });
  assert.deepEqual(s.policies, DRAFT_POLICIES);
  assert.ok(settingsProblems({ ...s, policies: { ...DRAFT_POLICIES, privacyNoticeVersion: "" } }).some((p) => p.includes("Privacy notice")));
});

test("deletion waits for open jobs, refunds and cases", () => {
  const plan = deletionPlan({
    customerId: "u1",
    jobs: [job({ id: "A", status: "SCHEDULED" }), job({ id: "B", status: "CANCELLED", payment: "REFUND_PENDING" }), job({ id: "C" }), job({ id: "X", customerId: "u2" })],
    cases: [kase({ id: "K", kind: "DISPUTE", status: "OPEN" })],
    documents: [],
    propertyIds: ["P1"],
    consents: [],
  });
  assert.equal(plan.holds.length, 3);
  assert.equal(plan.counts.jobsAnonymised, 3);
});

test("deletion plan counts what is erased, anonymised and kept", () => {
  const plan = deletionPlan({
    customerId: "u1",
    jobs: [job({})],
    cases: [kase({})],
    documents: [doc({}), doc({ id: "D2", propertyId: "P9" }), doc({ id: "D3", objectKey: "" })],
    propertyIds: ["P1"],
    consents: [newConsent({ id: "1", customerId: "u1", purpose: "service", granted: true, policies: DRAFT_POLICIES, at: "2026-12-01T09:00:00Z", source: "intake" })],
  });
  assert.deepEqual(plan.holds, []);
  assert.deepEqual(plan.counts, { jobsAnonymised: 1, casesAnonymised: 1, documentsErased: 1, propertiesUnlinked: 1, consentsUnlinked: 1 });
  assert.ok(plan.retain.some((r) => r.what.startsWith("Payment")));
});

test("anonymising removes contact details and the account link, keeps the business record", () => {
  const j = anonymiseJob(job({}), "R1");
  assert.equal(j.customerName, "Deleted customer");
  assert.equal(j.customerId, "deleted:R1");
  assert.equal(j.customerEmail, null);
  assert.equal(j.customerPhone, null);
  assert.equal(j.accessContact, undefined);
  assert.equal(j.customerNotes, "");
  assert.equal(j.whatsappOptIn, false);
  assert.equal(j.priceInr, 14900);
  assert.equal(j.status, "DELIVERED");
  const c = anonymiseCase(kase({}), "R1");
  assert.deepEqual(c.messages.map((m) => m.author), ["Deleted customer", "Ravi"]);
  const d = eraseDocument(doc({}));
  assert.equal(d.objectKey, "");
  assert.equal(d.stored, false);
  assert.ok(!d.fileName.includes("deed"));
});

test("one open deletion request at a time; privacy.manage for platform and security admins", () => {
  const r = { id: "R", customerId: "u1", customerName: "Asha", reason: "", status: "RECEIVED" as const, requestedAt: "x", closedAt: null, closedBy: null, outcome: null };
  assert.ok(deletionRequestProblem([r], "u1"));
  assert.equal(deletionRequestProblem([{ ...r, status: "COMPLETED" }], "u1"), null);
  assert.ok(permissionsFor(["security_admin"]).includes("privacy.manage"));
  assert.ok(permissionsFor(["platform_admin"]).includes("privacy.manage"));
  assert.ok(!permissionsFor(["operations"]).includes("privacy.manage"));
});
