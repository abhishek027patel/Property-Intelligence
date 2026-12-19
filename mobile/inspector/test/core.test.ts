import { test } from "node:test";
import assert from "node:assert/strict";
import { needsRefresh, parseTokens, tokensFrom } from "../lib/session-core.ts";
import { apiError, joinUrl } from "../lib/api-core.ts";
import { sections } from "../lib/checklist-core.ts";
import { residentialChecklist } from "@pi/domain/sample-inspection";

test("tokens: expiry from the server, refreshed a minute early; rotated refresh tokens are kept", () => {
  const t = tokensFrom({ accessToken: "a1", refreshToken: "r1", expiresIn: 300, issuedAt: 1_000 }, 0);
  assert.equal(t.expiresAt, 1_000_000 + 300_000);
  assert.equal(needsRefresh(t, 1_000_000 + 200_000), false);
  assert.equal(needsRefresh(t, 1_000_000 + 250_000), true);
  const next = tokensFrom({ accessToken: "a2" }, 5_000, t);
  assert.equal(next.refreshToken, "r1", "no new refresh token: keep the old one");
  assert.equal(next.expiresAt, 5_000 + 300_000, "no lifetime given: Keycloak's 5 minutes");
});

test("stored tokens that are damaged count as signed out", () => {
  assert.equal(parseTokens(null), null);
  assert.equal(parseTokens("{not json"), null);
  assert.equal(parseTokens(JSON.stringify({ accessToken: 1 })), null);
  assert.deepEqual(parseTokens(JSON.stringify({ accessToken: "a", expiresAt: 5 })), { accessToken: "a", refreshToken: null, idToken: null, expiresAt: 5 });
});

test("API errors use the server's explanation, then a plain fallback", () => {
  const e = apiError(410, { type: "https://docs.property-intelligence.local/problems/device-removed", title: "This device was removed", detail: "Sign in again to use it." });
  assert.equal(e.code, "device-removed");
  assert.equal(e.message, "Sign in again to use it.");
  assert.match(apiError(404, null).message, /not assigned to you/);
  assert.match(apiError(503, "oops").message, /Try again/);
  assert.equal(joinUrl("http://api/", "/v1/me"), "http://api/v1/me");
});

test("the checklist is shown by system, in its own order", () => {
  const s = sections(residentialChecklist);
  assert.deepEqual(s.map((x) => x.category), ["Structure", "Electrical", "Plumbing", "Interior", "Exterior"]);
  assert.equal(s.reduce((n, x) => n + x.items.length, 0), residentialChecklist.length);
});

import { addPhoto, addRoom, checkIn, patchResult, pendingPhotos, removePhoto, setEvidence, updateRoom } from "../lib/draft-core.ts";
import { allParts, hex, partRange } from "../lib/upload-core.ts";
import { fieldWarnings } from "../lib/warnings-core.ts";
import { newDraft } from "@pi/domain/inspection-sync";
import { checkSubmission } from "@pi/domain/inspection-rules";
import { UPLOAD_PART_BYTES } from "@pi/domain/mobile";

test("draft edits stamp the time; choosing 'assessed' or removing an issue clears what no longer applies", () => {
  let d = newDraft("JOB-1", "t0");
  d = patchResult(d, "STR-01", { coverage: "LIMITED", coverageReason: "Locked room" }, "t1");
  assert.equal(d.updatedAt, "t1");
  d = patchResult(d, "STR-01", { coverage: "ASSESSED" }, "t2");
  assert.equal(d.results["STR-01"]?.coverageReason, "");
  d = patchResult(d, "STR-01", { severity: "HIGH", noEvidenceReason: "Too dark" }, "t3");
  d = patchResult(d, "STR-01", { severity: null }, "t4");
  assert.equal(d.results["STR-01"]?.noEvidenceReason, "");
  assert.equal(checkIn(checkIn(d, "t5"), "t6").checkedInAt, "t5", "check-in keeps the first arrival time");
});

test("photos wait for upload, then refer to evidence without counting as an edit", () => {
  let d = newDraft("JOB-1", "t0");
  d = addPhoto(d, "ELE-01", { id: "p1", name: "p1.jpg", thumbnail: "file:///t.jpg", capturedAt: "t1", evidenceId: null }, "t1");
  d = addPhoto(d, "ELE-01", { id: "p2", name: "p2.jpg", thumbnail: "file:///u.jpg", capturedAt: "t2", evidenceId: null }, "t2");
  assert.deepEqual(pendingPhotos(d).map((p) => p.photo.id), ["p1", "p2"]);
  const uploaded = setEvidence(d, "p1", "EV-9");
  assert.equal(uploaded.updatedAt, "t2");
  assert.deepEqual(pendingPhotos(uploaded).map((p) => p.photo.id), ["p2"]);
  assert.equal(removePhoto(uploaded, "ELE-01", "p2", "t3").results["ELE-01"]?.photos.length, 1);
});

test("rooms are added, edited and checked by the shared rules", () => {
  let d = checkIn(newDraft("JOB-1", "t0"), "t0");
  d = addRoom(d, "R1", "t1");
  d = updateRoom(d, "R1", { room: "Bedroom", lengthM: "-3", widthM: "3", heightM: "2.8" }, "t2");
  assert.equal(checkSubmission(d, []).roomIssues.length, 1);
  d = updateRoom(d, "R1", { lengthM: "3.4" }, "t3");
  assert.equal(checkSubmission(d, []).ready, true);
});

test("upload parts cover the file exactly", () => {
  const size = UPLOAD_PART_BYTES + 10;
  assert.deepEqual(allParts(size), [1, 2]);
  assert.deepEqual(partRange(size, 1), [0, UPLOAD_PART_BYTES]);
  assert.deepEqual(partRange(size, 2), [UPLOAD_PART_BYTES, size]);
  assert.throws(() => partRange(size, 3));
  assert.equal(hex(new Uint8Array([0, 15, 255]).buffer), "000fff");
});

test("field warnings: low battery, battery saver, low space", () => {
  assert.equal(fieldWarnings({ level: 0.5, lowPower: false }, 2e9).length, 0);
  assert.match(fieldWarnings({ level: 0.12, lowPower: true }, null)[0] ?? "", /Battery at 12%/);
  assert.match(fieldWarnings({ level: null, lowPower: true }, null)[0] ?? "", /Battery saver/);
  assert.match(fieldWarnings({ level: 0.9, lowPower: false }, 100 * 1024 * 1024)[0] ?? "", /100 MB free/);
});

import { takeServerCopy } from "../lib/draft-core.ts";

test("taking the server copy keeps photos still waiting on the phone", () => {
  let local = newDraft("JOB-1", "t1");
  local = addPhoto(local, "PLB-01", { id: "p9", name: "p9.jpg", thumbnail: "file:///p9.jpg", capturedAt: "t1", evidenceId: null }, "t1");
  local = patchResult(local, "PLB-01", { coverage: "LIMITED", coverageReason: "mine" }, "t2");
  const server = patchResult(newDraft("JOB-1", "t9"), "PLB-01", { coverage: "ASSESSED" }, "t9");
  const merged = takeServerCopy(local, server);
  assert.equal(merged.results["PLB-01"]?.coverage, "ASSESSED", "the server's answers win");
  assert.deepEqual(merged.results["PLB-01"]?.photos.map((p) => p.id), ["p9"], "the waiting photo stays");
  assert.equal(merged.updatedAt, "t9");
});
