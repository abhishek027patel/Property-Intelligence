import { test } from "node:test";
import assert from "node:assert/strict";
import { addMessage, advanceStage, customerView, newCase, recordOutcome, setStatus, type SupportCase } from "../src/support.ts";
import { missingDocuments, statusChangeProblem, type StoredDocument } from "../src/documents.ts";
import { duplicateCandidates, mergeProblem, searchProperties, similarity } from "../src/property-records.ts";
import { approveAndPublish, itemsProblems, newDraftFrom, publishedVersion, submitForReview, type ChecklistVersion } from "../src/checklists.ts";
import { apply } from "../src/job-workflow.ts";
import type { OpsJob } from "../src/operations.ts";

const at = "2026-12-06T10:00:00Z";
const ok = <T>(r: { ok: true; value: T } | { ok: false; reason: string }): T => {
  if (!r.ok) throw new Error(r.reason);
  return r.value;
};

test("disputes follow the SSOT 90 stages and need an outcome before closing", () => {
  assert.equal(newCase({ id: "C1", kind: "DISPUTE", subject: "Wrong finding", text: "The crack is not there at all.", customerId: "c", customerName: "Asha", propertyId: "P", jobId: null, at }).ok, false, "disputes need a job");
  let c: SupportCase = ok(newCase({ id: "C1", kind: "DISPUTE", subject: "Wrong finding", text: "The crack is not there at all.", customerId: "c", customerName: "Asha", propertyId: "P", jobId: "J", at }));
  assert.equal(c.stage, "COMPLAINT");
  assert.equal(advanceStage(c, "PLATFORM_REVIEW", at).ok, false, "no skipping evidence collection");
  for (const s of ["EVIDENCE_COLLECTION", "PROVIDER_RESPONSE", "PLATFORM_REVIEW"] as const) c = ok(advanceStage(c, s, at));
  c = ok(advanceStage(c, "RESOLUTION", at)); // re-inspection may be skipped
  assert.equal(setStatus(c, "RESOLVED", at).ok, false);
  assert.equal(advanceStage(c, "CLOSED", at).ok, false);
  c = ok(recordOutcome(c, { kind: "CORRECTION", note: "Finding removed after review of photos.", decidedBy: "Ops" }, at));
  assert.equal(c.status, "RESOLVED");
  c = ok(advanceStage(c, "CLOSED", at));
  assert.equal(c.status, "CLOSED");
  assert.equal(addMessage(c, { at, from: "customer", author: "Asha", text: "Thanks", internal: false }).ok, false);
});

test("internal notes never reach the customer; customer replies reopen", () => {
  let c = ok(newCase({ id: "C2", kind: "QUESTION", subject: "Report timing", text: "When will my report be ready?", customerId: "c", customerName: "Asha", propertyId: null, jobId: null, at }));
  c = ok(addMessage(c, { at, from: "staff", author: "Ops", text: "Check QA status first", internal: true }));
  assert.equal(c.status, "OPEN", "internal note does not change status");
  c = ok(addMessage(c, { at, from: "staff", author: "Ops", text: "Tomorrow evening.", internal: false }));
  c = ok(setStatus(c, "WAITING_ON_CUSTOMER", at));
  c = ok(addMessage(c, { at, from: "customer", author: "Asha", text: "Great, thanks", internal: false }));
  assert.equal(c.status, "OPEN");
  assert.equal(customerView(c).messages.some((m) => m.internal), false);
  assert.equal(addMessage(c, { at, from: "customer", author: "Asha", text: "x", internal: true }).ok, false);
});

test("a refund can be approved after delivery", () => {
  const job = { id: "J", status: "DELIVERED", payment: "PAID", audit: [] } as unknown as OpsJob;
  const r = apply(job, { type: "START_REFUND", reason: "Dispute outcome" }, "Ops", at);
  assert.ok(r.ok && r.job.payment === "REFUND_PENDING" && r.job.status === "DELIVERED");
});

const doc = (o: Partial<StoredDocument>): StoredDocument => ({
  id: "D", propertyId: "P", type: "Sale deed", fileName: "f.pdf", contentType: "application/pdf", sizeBytes: 1, sha256: "x", objectKey: "k", stored: true,
  status: "UPLOADED", documentDate: null, uploadedBy: "c", uploadedAt: at, reviewer: null, notes: [], ...o,
});

test("document review rules and what is missing", () => {
  assert.match(statusChangeProblem(doc({}), "PROFESSIONALLY_REVIEWED", "Looks fine overall", null) ?? "", /Assign/);
  assert.equal(statusChangeProblem(doc({}), "PROFESSIONALLY_REVIEWED", "Looks fine overall", "Adv. Rao"), null);
  assert.match(statusChangeProblem(doc({}), "ISSUE_IDENTIFIED", "", null) ?? "", /note/);
  assert.match(statusChangeProblem(doc({ stored: false }), "EXTRACTED", "", null) ?? "", /uploading/);
  const missing = missingDocuments([doc({}), doc({ type: "Encumbrance certificate", status: "EXPIRED" })]).map((m) => m.type);
  assert.ok(!missing.includes("Sale deed"));
  assert.ok(missing.includes("Encumbrance certificate"), "an expired document does not count");
});

test("duplicate detection, search and safe merging", () => {
  const a = { id: "A", title: "2 BHK", location: "Indore", source: "Flat 12, Sunrise Residency, Vijay Nagar", createdBy: "c1", createdAt: at };
  const b = { id: "B", title: "2 BHK", location: "Indore", source: "12 Sunrise Residency Vijay Nagar Indore", createdBy: "c1", createdAt: at };
  const c = { id: "C", title: "Villa", location: "Indore", source: "Plot 4 Green Valley", createdBy: "c2", createdAt: at };
  assert.ok(similarity(a.source, b.source) > 0.6);
  assert.deepEqual(duplicateCandidates(a, [a, b, c]).map((x) => x.id), ["B"]);
  assert.equal(mergeProblem(b, a), null);
  assert.match(mergeProblem(c, a) ?? "", /different customers/);
  assert.deepEqual(searchProperties([a, b, c], "green valley").map((p) => p.id), ["C"]);
  assert.deepEqual(searchProperties([a, b, c], "asha", { c2: "Asha Verma" }).map((p) => p.id), ["C"]);
});

test("checklists: second-person approval publishes and retires the previous version", () => {
  const v1: ChecklistVersion = {
    id: "RES-V1", family: "RES", version: 1, title: "Residential", status: "PUBLISHED", author: "a", submittedAt: at, approvedBy: "b", publishedAt: at, changeNote: "First",
    items: [{ id: "STR-01", category: "Structure", label: "Walls", guidance: "Look for cracks wider than 1 mm.", taxonomy: null }],
  };
  const draft = { ...newDraftFrom(v1, "admin", [v1]) };
  assert.equal(draft.id, "RES-V2");
  assert.equal(submitForReview(draft, at).ok, false, "needs a change note");
  const inReview = ok(submitForReview({ ...draft, changeNote: "Added damp guidance" }, at));
  assert.equal(approveAndPublish(inReview, "admin", at, [v1, inReview]).ok, false, "author cannot approve");
  const done = approveAndPublish(inReview, "lead", at, [v1, inReview]);
  assert.ok(done.ok);
  if (done.ok) {
    assert.equal(done.value.status, "PUBLISHED");
    assert.deepEqual(done.retired.map((r) => [r.id, r.status]), [["RES-V1", "RETIRED"]]);
    assert.equal(publishedVersion([done.value, ...done.retired], "RES")?.id, "RES-V2");
  }
  assert.ok(itemsProblems([{ id: "bad", category: "Structure", label: "", guidance: "", taxonomy: null }]).length >= 3);
});
