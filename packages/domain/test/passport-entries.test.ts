import assert from "node:assert/strict";
import { test } from "node:test";
import { entryToEvent, eraseEntry, mergePassport, ownerEntryProblems, verifyProblem, type OwnerEntryInput, type PassportEntry } from "../src/passport-entries.ts";
import { deletionPlan } from "../src/privacy.ts";
import type { PassportEvent } from "../src/property.ts";

const input: OwnerEntryInput = { date: "2026-10-02", kind: "Repair", title: "Bedroom wall damp treated", provider: "Kumar Waterproofing", actualCost: 24000, warranty: null, documentIds: ["DOC-1"] };
const entry: PassportEntry = { ...input, id: "PE-1", propertyId: "P", ownerId: "c1", createdAt: "2026-10-03T00:00:00Z", verification: "OWNER_REPORTED", verifiedBy: null, verifiedAt: null, verificationNote: null, status: "ACTIVE" };

test("owner entries: past work, a real description, a positive amount, own documents only", () => {
  assert.deepEqual(ownerEntryProblems(input, "2026-12-15", ["DOC-1"]), []);
  assert.match(ownerEntryProblems({ ...input, date: "2027-01-01" }, "2026-12-15", ["DOC-1"]).join(), /future/);
  assert.match(ownerEntryProblems({ ...input, title: "Fix" }, "2026-12-15", ["DOC-1"]).join(), /what was done/);
  assert.match(ownerEntryProblems({ ...input, actualCost: 0 }, "2026-12-15", ["DOC-1"]).join(), /positive amount/);
  assert.match(ownerEntryProblems({ ...input, documentIds: ["DOC-OTHER"] }, "2026-12-15", ["DOC-1"]).join(), /uploaded to this property/);
  assert.match(ownerEntryProblems({ ...input, kind: "Warranty", warranty: "" }, "2026-12-15", ["DOC-1"]).join(), /warranty covers/);
});

test("document recorded needs an attached document and a note; withdrawn entries cannot be verified", () => {
  assert.equal(verifyProblem(entry, "DOCUMENT_RECORDED", "Invoice matches the work and date."), null);
  assert.match(verifyProblem({ ...entry, documentIds: [] }, "DOCUMENT_RECORDED", "Checked the invoice.") ?? "", /attached document/);
  assert.match(verifyProblem(entry, "DOCUMENT_RECORDED", "") ?? "", /what you checked/);
  assert.match(verifyProblem({ ...entry, status: "WITHDRAWN" }, "DOCUMENT_RECORDED", "Checked it.") ?? "", /withdrawn/);
});

test("the Passport shows published events and active owner entries by date, owner entries marked", () => {
  const published: PassportEvent[] = [
    { id: "R-1", date: "2026-09-01", title: "Report published", kind: "Report", verification: "PROFESSIONALLY_VERIFIED", provider: null, actualCost: null, documents: [], evidenceCount: 3, warranty: null },
  ];
  const merged = mergePassport(published, [entry, { ...entry, id: "PE-2", date: "2026-01-01", status: "WITHDRAWN" }]);
  assert.deepEqual(merged.map((e) => e.id), ["R-1", "PE-1"]);
  assert.equal(merged[1]?.verification, "OWNER_REPORTED");
  assert.equal(merged[1]?.ownerEntry, true);
  assert.equal(entryToEvent(entry).actualCost, 24000);
});

test("account deletion erases the owner's content and the plan says so", () => {
  const erased = eraseEntry(entry);
  assert.equal(erased.status, "ERASED");
  assert.equal(erased.provider, null);
  assert.deepEqual(erased.documentIds, []);
  const plan = deletionPlan({ customerId: "c1", jobs: [], cases: [], documents: [], propertyIds: ["P"], consents: [], passportEntries: 2 });
  assert.ok(plan.erase.some((l) => l.startsWith("2 Passport entries you added")));
  assert.equal(plan.counts.passportEntriesErased, 2);
  const none = deletionPlan({ customerId: "c1", jobs: [], cases: [], documents: [], propertyIds: ["P"], consents: [] });
  assert.equal("passportEntriesErased" in none.counts, false, "unchanged for customers without entries");
});
