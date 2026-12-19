import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyResult } from "../src/inspection.ts";
import { fromApiDraft, newDraft, toApiDraft, waitingPhotos } from "../src/inspection-sync.ts";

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
