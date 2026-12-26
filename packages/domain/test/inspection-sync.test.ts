import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyResult, type InspectionDraft } from "../src/inspection.ts";
import { fromApiDraft, isUntouched, keepLocalCopy, mayReplaceDraft, newDraft, reopenIfReturned, sendDraft, toApiDraft, waitingPhotos, type ApiDraft } from "../src/inspection-sync.ts";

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

/** A server with the real rule, and devices that keep a draft. */
function world() {
  let stored: ApiDraft | null = null;
  const conflict = new Error("409");
  const device = (start: InspectionDraft) => {
    const d = { draft: start, loseAnswer: false, puts: 0 };
    const send = () => sendDraft(d.draft, {
      put: async (body, basedOn) => {
        d.puts++;
        if (stored && !mayReplaceDraft(stored.updatedAt, body.updatedAt, basedOn)) throw conflict;
        stored = body;
        if (d.loseAnswer) { d.loseAnswer = false; throw new Error("offline"); }
      },
      isConflict: (e) => e === conflict,
      server: async () => (stored ? fromApiDraft(stored) : null),
      remember: (change) => { d.draft = change(d.draft); },
    });
    const answer = (item: string, at: string) => { d.draft = { ...d.draft, updatedAt: at, results: { ...d.draft.results, [item]: { ...emptyResult(), coverage: "ASSESSED" } } }; };
    return Object.assign(d, { send, answer });
  };
  return { device, conflict, items: () => Object.keys(stored?.results ?? {}), copy: () => fromApiDraft(stored!) };
}

test("a second device cannot replace work it never saw, whatever its clock says", async () => {
  const w = world(), phone = w.device(newDraft("J", "2027-01-01T10:00:00.000Z"));
  phone.answer("STR-01", "2027-01-01T10:05:00.000Z");
  await phone.send();
  const web = w.device(newDraft("J", "2027-01-01T11:00:00.000Z"));
  await web.send();
  assert.equal(web.puts, 0, "an untouched draft is never sent");
  web.answer("ELE-01", "2027-01-01T11:01:00.000Z");
  await assert.rejects(web.send(), w.conflict);
  assert.deepEqual(w.items(), ["STR-01"]);

  web.draft = keepLocalCopy(web.draft, w.copy(), "2027-01-01T11:02:00.000Z");
  await web.send();
  assert.deepEqual(w.items(), ["ELE-01"], "only when the inspector chose it");
  phone.answer("STR-02", "2027-01-01T11:03:00.000Z");
  await assert.rejects(phone.send(), w.conflict, "and now the phone is asked");

  const late = w.device(w.copy());
  assert.equal(isUntouched(late.draft), false);
  late.answer("PLB-01", "2020-01-01T00:00:00.000Z"); // a phone with a wrong clock
  await late.send();
  assert.deepEqual(w.items(), ["ELE-01", "PLB-01"]);
});

test("a lost answer is not a conflict, and a draft is sent once", async () => {
  const w = world(), phone = w.device(newDraft("J", "2027-01-01T10:00:00.000Z"));
  phone.answer("STR-01", "2027-01-01T10:05:00.000Z");
  phone.loseAnswer = true;
  await assert.rejects(phone.send(), /offline/);
  phone.answer("STR-02", "2027-01-01T10:06:00.000Z");
  await phone.send();
  assert.deepEqual(w.items(), ["STR-01", "STR-02"]);
  const puts = phone.puts;
  await phone.send();
  assert.equal(phone.puts, puts, "nothing new, nothing sent");
  phone.draft = { ...phone.draft, unsent: true };
  await phone.send();
  assert.equal(phone.puts, puts + 1, "a photo that went up since is sent");
});
