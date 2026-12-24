import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyResult } from "../src/inspection.ts";
import { fromApiDraft, newDraft, reopenIfReturned, toApiDraft, waitingPhotos } from "../src/inspection-sync.ts";

test("only uploaded photos go to the API; the rest wait on the device", () => {
  const draft = newDraft("JOB-1", "2026-12-19T10:00:00.000Z");
  draft.results["STR-01"] = {
    ...emptyResult(),
    coverage: "ASSESSED",
    photos: [
      { id: "p1", name: "a.jpg", thumbnail: "file:///t1.jpg", capturedAt: "2026-12-19T10:01:00.000Z", evidenceId: "EV-1" },
      { id: "p2", name: "b.jpg", thumbnail: "file:///t2.jpg", capturedAt: "2026-12-19T10:02:00.000Z", evidenceId: null },
    ],
  };
  assert.equal(waitingPhotos(draft), 1);
  const api = toApiDraft(draft);
  assert.deepEqual(api.results["STR-01"]?.photoEvidenceIds, ["EV-1"]);
  assert.equal("photos" in (api.results["STR-01"] ?? {}), false);
  assert.equal(api.submittedAt, null, "the device never claims a submission");
  const back = fromApiDraft(api);
  assert.deepEqual(back.results["STR-01"]?.photos.map((p) => p.evidenceId), ["EV-1"]);
  assert.equal(waitingPhotos(back), 0);
});

test("an inspection QA sent back opens again on the device that submitted it", () => {
  const photo = { id: "p1", name: "a.jpg", thumbnail: "data:x", capturedAt: "", evidenceId: "EV-1" };
  const local = { ...newDraft("JOB-1", "2026-12-20T10:00:00.000Z"), submittedAt: "2026-12-20T11:00:00.000Z", results: { "STR-01": { ...emptyResult(), photos: [photo] } } };
  const server = { ...fromApiDraft(toApiDraft(local)), submittedAt: "2026-12-20T11:00:05.000Z" };
  assert.equal(reopenIfReturned(local, server), local, "still with QA: stays closed");
  assert.equal(reopenIfReturned(local, null), local, "the server could not be asked: stays closed");
  const returned = { at: "2026-12-21T09:00:00.000Z", reason: "Photo is blurred", changes: [{ title: "Crack", note: "Closer photo" }] };
  const open = reopenIfReturned(local, { ...server, submittedAt: null, returned });
  assert.equal(open.submittedAt, null);
  assert.deepEqual(open.returned, returned);
  assert.equal(open.results["STR-01"]?.photos[0]?.thumbnail, "data:x", "previews on this device are kept");
  const newer = reopenIfReturned(local, { ...server, submittedAt: null, updatedAt: "2026-12-21T10:00:00.000Z", checkedInAt: "2026-12-21T09:30:00.000Z" });
  assert.equal(newer.checkedInAt, "2026-12-21T09:30:00.000Z", "newer work from another device wins");
});
