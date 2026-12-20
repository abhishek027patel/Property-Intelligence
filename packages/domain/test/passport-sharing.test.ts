import { test } from "node:test";
import assert from "node:assert/strict";
import {
  correctionDecisionProblem,
  correctionProblems,
  ownerShareView,
  shareExpiry,
  shareInputProblems,
  shareStatus,
  SHARE_VIEW_LOG,
  toSharedView,
  withCorrections,
  withView,
  type PassportCorrection,
  type PassportShare,
  type ShareInput,
} from "../src/passport-sharing.ts";
import type { PropertyWorkspace } from "../src/property.ts";
import { samplePropertyWorkspace } from "../src/sample/sample-property.ts";

const NOW = "2026-12-20T10:00:00.000Z";
const share = (over: Partial<PassportShare> = {}): PassportShare => ({
  id: "SH-1", propertyId: samplePropertyWorkspace.property.id, ownerId: "cust-1", recipientName: "Anita Rao", relationship: "Lender",
  scope: "PASSPORT", includeDocuments: false, createdAt: NOW, expiresAt: shareExpiry(NOW, 7), revokedAt: null, tokenHash: "h", viewCount: 0, views: [], status: "LIVE", ...over,
});

/** A workspace carrying things that must never reach a recipient. */
const w: PropertyWorkspace = {
  ...samplePropertyWorkspace,
  records: { ...samplePropertyWorkspace.records, costs: { ...samplePropertyWorkspace.records.costs, negotiation: { ...samplePropertyWorkspace.records.costs.negotiation, askingPrice: 98_76_543 } } },
};

test("the shared view is an allow-list: no purchase figures, costs view, evidence photos or files", () => {
  const v = toSharedView(w, share({ scope: "PASSPORT_AND_REPORT" }));
  const json = JSON.stringify(v);
  assert.ok(!json.includes("9876543"), "purchase figures");
  assert.ok(!json.includes("ownership"), "cost of ownership");
  assert.ok(!json.includes('"evidence"'), "evidence items");
  assert.ok(!json.includes("conclusionChain"), "conclusion chain");
  assert.ok(!json.includes("tokenHash") && !json.includes("cust-1"), "share internals");
  assert.ok(!/"url"|"src"|\.jpe?g|\.png/i.test(json), "no photo links");
  assert.equal(v.report?.findings.length, w.report.findings.length);
  assert.ok(v.report?.findings.every((f) => typeof f.evidenceCount === "number"));
});

test("Passport-only shares carry no report; documents only when the owner chose them", () => {
  const p = toSharedView(w, share());
  assert.equal(p.report, null);
  assert.equal(p.documents, null);
  assert.equal(p.missingDocuments, null);
  assert.ok(p.passport.every((e) => !("documents" in e)));
  const d = toSharedView(w, share({ includeDocuments: true }));
  assert.equal(d.documents?.length, w.records.documents.length);
  assert.ok(d.documents?.every((x) => Object.keys(x).sort().join() === "documentDate,status,type"));
  assert.match(p.notice, /not a legal title certificate/);
});

test("owner entries stay marked as owner reported for the recipient", () => {
  const ws: PropertyWorkspace = { ...w, records: { ...w.records, passport: [...w.records.passport, { id: "PE-1", date: "2026-11-01", title: "New wiring", kind: "Repair", verification: "OWNER_REPORTED", provider: null, actualCost: 50_000, documents: [], evidenceCount: 0, warranty: null, ownerEntry: true }] } };
  const e = toSharedView(ws, share()).passport.find((x) => x.id === "PE-1");
  assert.equal(e?.ownerReported, true);
  assert.equal(e?.verification, "OWNER_REPORTED");
});

test("status, views and the owner's view", () => {
  assert.equal(shareStatus(share(), NOW), "ACTIVE");
  assert.equal(shareStatus(share({ expiresAt: NOW }), NOW), "EXPIRED");
  assert.equal(shareStatus(share({ revokedAt: NOW }), NOW), "REVOKED");
  let s = share();
  for (let i = 0; i < SHARE_VIEW_LOG + 5; i++) s = withView(s, `2026-12-20T10:${String(i % 60).padStart(2, "0")}:00Z`);
  assert.equal(s.viewCount, SHARE_VIEW_LOG + 5);
  assert.equal(s.views.length, SHARE_VIEW_LOG);
  const o = ownerShareView(s, NOW);
  assert.ok(!("tokenHash" in o) && !("ownerId" in o));
  assert.equal(o.shareStatus, "ACTIVE");
  assert.equal(shareExpiry(NOW, 1), "2026-12-21T10:00:00.000Z");
});

test("share input checks", () => {
  const ok: ShareInput = { recipientName: "Anita Rao", relationship: "Lender", scope: "PASSPORT", includeDocuments: false, days: 7, consent: true };
  assert.deepEqual(shareInputProblems(ok), []);
  assert.ok(shareInputProblems({ ...ok, consent: false }).length);
  assert.ok(shareInputProblems({ ...ok, recipientName: "anita@example.com" }).length);
  assert.ok(shareInputProblems({ ...ok, recipientName: "9876543210" }).length);
  assert.ok(shareInputProblems({ ...ok, days: 365 as 7 }).length);
});

const correction = (over: Partial<PassportCorrection> = {}): PassportCorrection => ({
  id: "PC-1", propertyId: "P", ownerId: "o", eventId: "E1", eventTitle: "Waterproofing", text: "The date is wrong; it was done in March 2024.", documentIds: [],
  status: "OPEN", createdAt: NOW, decidedAt: null, decidedBy: null, staffNote: null, ...over,
});

test("corrections: checks, decisions and how they show on the record", () => {
  const events = [{ id: "E1" }, { id: "PE-9", ownerEntry: true }];
  assert.deepEqual(correctionProblems({ eventId: "E1", text: "The date is wrong, it was March.", documentIds: [] }, events, []), []);
  assert.ok(correctionProblems({ eventId: "PE-9", text: "The date is wrong, it was March.", documentIds: [] }, events, []).some((p) => /own entry/.test(p)));
  assert.ok(correctionProblems({ eventId: "nope", text: "short", documentIds: ["D9"] }, events, ["D1"]).length >= 3);
  assert.equal(correctionDecisionProblem(correction(), "ACCEPTED", "Date corrected to March 2024 per invoice."), null);
  assert.ok(correctionDecisionProblem(correction(), "DECLINED", "no"));
  assert.ok(correctionDecisionProblem(correction({ status: "ACCEPTED" }), "DECLINED", "Already handled properly."));
  const base = samplePropertyWorkspace.records.passport;
  const id = base[0]?.id ?? "";
  const merged = withCorrections(base, [
    correction({ eventId: id, status: "ACCEPTED", decidedAt: "2026-12-02T00:00:00Z", staffNote: "Second" }),
    correction({ eventId: id, status: "ACCEPTED", decidedAt: "2026-12-01T00:00:00Z", staffNote: "First" }),
    correction({ eventId: id, status: "DECLINED", decidedAt: "2026-12-03T00:00:00Z", staffNote: "Not shown" }),
  ]);
  const e = merged.find((x) => x.id === id);
  assert.deepEqual(e?.corrections?.map((c) => c.text), ["First", "Second"]);
  assert.equal(e?.title, base[0]?.title, "the original record is kept");
  assert.equal(withCorrections(base, []), base);
});
