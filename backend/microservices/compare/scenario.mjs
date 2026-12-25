// What people do on the platform, from intake to a deleted account, with the refusals in between. Every step goes to both
// sides; {name} stands for a value an earlier step saved, which each side has its own of.
import { createHash } from "node:crypto";

const SITE_VISIT = "Inspection + Report", DIGITAL = "Digital Review";
const who = (role, id, name) => ({ role, id, name: name ?? `Person ${id}`, email: role === "customer" ? `${id}@example.test` : undefined });
const asha = who("customer", "cust-asha", "Asha Verma"), other = who("customer", "cust-other"), priya = who("customer", "cust-priya", "Priya Test"), price = who("customer", "cust-price");
const ops = who("operations", "ops-1"), ops2 = who("operations", "ops-2"), qa = who("qa", "qa-1"), lead = who("inspector_lead", "lead-1"), admin = who("platform_admin", "admin-1"), security = who("security_admin", "sec-1");
const ravi = who("inspector", "kc-ravi"), stranger = who("inspector", "kc-stranger");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("crack photo bytes, as far as its first bytes say")]);
const pdf = Buffer.from("%PDF-1.4 sale deed of a flat in Indore\n%%EOF");
const intake = (source, city = "Indore", more = {}) => ({ sourceMode: "address", source, propertyType: "Apartment", intent: "Considering purchase", city, bedrooms: "2", area: "1100 sq ft", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() }, ...more });
const product = encodeURIComponent(SITE_VISIT);

export async function scenario(step) {
  /* ---- Who am I, and what is offered before anything happened ---- */
  for (const p of [asha, ops, qa, lead, admin, security, ravi]) await step("GET /v1/me", { as: p, expect: 200 });
  await step("GET /v1/site", { expect: 200 });
  await step("GET /v1/products", { as: asha, expect: 200 });
  await step("GET /v1/admin/settings", { as: admin, expect: 200, save: { settingsTag: "header:etag" } });
  await step("GET /v1/admin/settings", { as: ops, expect: 403 });
  await step("GET /v1/admin/checklists", { as: admin, expect: 200 });
  await step("GET /v1/admin/checklists/RES-V0", { as: lead, expect: 200 });
  await step("GET /v1/admin/checklists/NOPE", { as: lead, expect: 404 });
  await step("GET /v1/me/properties", { as: asha, expect: 200, note: "an empty account" });
  await step("GET /v1/me/cases", { as: asha, expect: 200, note: "an empty account" });
  await step("GET /v1/me/privacy", { as: asha, expect: 200, note: "an empty account" });
  await step("GET /v1/ops/jobs", { as: ops, expect: 200, note: "no jobs yet" });
  await step("GET /v1/admin/metrics", { as: ops, expect: 200, note: "no jobs yet" });

  /* ---- Intake ---- */
  await step("POST /v1/properties", { as: asha, body: { sourceMode: "url", source: "x" }, expect: 400, note: "incomplete intake" });
  await step("POST /v1/properties", { as: asha, body: "{", expect: 400, note: "broken JSON" });
  await step("POST /v1/properties", { as: asha, body: intake("Flat 4, Journey Heights, Vijay Nagar, Indore"), expect: 201, save: { pid: "id" } });
  await step("POST /v1/properties", { as: asha, body: intake("Flat 4, Journey Heights, Vijay Nagar, Indore"), expect: 409, note: "the same home again" });
  await step("POST /v1/properties", { as: other, body: intake("Flat 4, Journey Heights, Vijay Nagar, Indore"), expect: 201, save: { otherPid: "id" }, note: "another buyer of the same home" });
  await step("POST /v1/properties", { as: ops, body: intake("Flat 4, Journey Heights, Vijay Nagar, Indore"), expect: 409, note: "staff add a home that is there (two buyers have it: either may be named)", loose: true });
  await step("POST /v1/properties", { as: asha, key: "compare-replay-00000001", body: intake("https://example.test/listing/abc", undefined, { sourceMode: "url", propertyType: "Villa" }), expect: 201, save: { villa: "id" } });
  await step("POST /v1/properties", { as: asha, key: "compare-replay-00000001", body: intake("https://example.test/listing/abc", undefined, { sourceMode: "url", propertyType: "Villa" }), expect: 201, note: "the same request again (a retry)", loose: true });
  await step("POST /v1/properties", { as: ravi, body: intake("A road"), expect: 403 });
  await step("GET /v1/me/properties", { as: asha, expect: 200 });
  await step("GET /v1/properties/{pid}", { as: asha, expect: 200 });
  await step("GET /v1/properties/{pid}", { as: other, expect: 404, note: "someone else's" });
  await step("GET /v1/properties/{pid}/workspace", { as: asha, expect: 404, note: "no report yet" });
  await step("GET /v1/admin/properties?q=journey", { as: ops, expect: 200 });
  await step("GET /v1/admin/properties?limit=1", { as: ops, expect: 200, note: "one per page" });
  await step("GET /v1/admin/properties?q=journey", { as: ravi, expect: 403 });
  await step("GET /v1/admin/properties/{pid}", { as: ops, expect: 200 });
  await step("GET /v1/admin/properties/PI-IND-2026-999999", { as: ops, expect: 404 });

  /* ---- Booking ---- */
  const booking = { product: SITE_VISIT, notes: "Check the bathroom", accessContact: "Seller agent", preferredDates: ["2027-04-05"], phone: "98765 43210", whatsappOptIn: true };
  await step(`GET /v1/properties/{pid}/quote?product=${product}`, { as: asha, expect: 200 });
  await step(`GET /v1/properties/{pid}/quote?product=${product}&coupon=NOPE`, { as: asha, expect: 200, note: "an unknown coupon" });
  await step("GET /v1/properties/{pid}/quote?product=Nothing", { as: asha, note: "an unknown product" });
  await step(`GET /v1/properties/{pid}/quote?product=${product}`, { as: other, expect: 404 });
  await step("POST /v1/properties/{pid}/inspection-requests", { as: asha, body: booking, expect: 422, note: "terms not accepted" });
  await step("POST /v1/properties/{pid}/inspection-requests", { as: asha, body: { ...booking, phone: "12", acceptPolicies: true }, expect: 400, note: "a wrong phone number" });
  await step("POST /v1/properties/{pid}/inspection-requests", { as: asha, body: { ...booking, product: "Nothing", acceptPolicies: true }, note: "an unknown product" });
  await step("POST /v1/properties/{pid}/inspection-requests", { as: asha, body: { ...booking, acceptPolicies: true }, expect: 201, save: { job: "id" } });
  await step("POST /v1/properties/{pid}/inspection-requests", { as: asha, body: { product: SITE_VISIT }, expect: 409, note: "one open inspection per property" });
  await step("POST /v1/properties/{pid}/inspection-requests", { as: other, body: { product: SITE_VISIT }, expect: 404 });
  await step("GET /v1/me/privacy", { as: asha, expect: 200, note: "terms accepted with the booking" });
  await step("GET /v1/me/properties", { as: asha, expect: 200, note: "with a booking" });
  await step("GET /v1/properties/{pid}", { as: asha, expect: 200, note: "with a booking" });
  await step("POST /v1/me/jobs/{job}/payment-link", { as: asha, note: "no payment provider" });
  await step("POST /v1/me/jobs/{job}/payment-link", { as: other, note: "someone else's booking" });
  await step("POST /v1/payments/webhooks/razorpay", { body: { event: "payment_link.paid" }, headers: { "x-razorpay-signature": "bad" }, note: "no payment provider" });

  /* ---- Operations: inspectors, payment, schedule ---- */
  const inspector = { id: "INS-90", name: "Ravi Kumar", cities: ["Indore"], qualifications: ["Civil engineer"], active: true, userId: "kc-ravi", unavailable: [{ from: "2027-03-10", to: "2027-03-12", reason: "Leave" }], dailyCapacity: 2 };
  await step("POST /v1/admin/inspectors", { as: lead, body: inspector, expect: 201, save: { insTag: "header:etag" } });
  await step("POST /v1/admin/inspectors", { as: lead, body: inspector, expect: 409, note: "the same number again" });
  await step("POST /v1/admin/inspectors", { as: lead, body: { ...inspector, id: "INS-91", dailyCapacity: 99 }, expect: 400, note: "too many a day" });
  await step("POST /v1/admin/inspectors", { as: ops, body: inspector, expect: 403 });
  await step("GET /v1/admin/inspectors", { as: ops, expect: 200 });
  await step("GET /v1/admin/inspectors/INS-90", { as: ops, expect: 200, save: { insVersion: "version" } });
  await step("GET /v1/admin/inspectors/INS-00", { as: ops, expect: 404 });
  const { id: _id, ...profile } = inspector;
  await step("PUT /v1/admin/inspectors/INS-90", { as: lead, body: { ...profile, dailyCapacity: 1 }, note: "without a version" });
  await step("PUT /v1/admin/inspectors/INS-90", { as: lead, headers: { "if-match": '"99"' }, body: profile, expect: 409, note: "an old version" });
  await step("PUT /v1/admin/inspectors/INS-90", { as: lead, headers: { "if-match": '"{insVersion}"' }, body: { ...profile, dailyCapacity: 1 }, expect: 200 });
  const act = (body, more = {}) => step("POST /v1/ops/jobs/{job}/actions", { as: ops, body, ...more });
  const slot = { type: "SCHEDULE", inspectorId: "INS-90", scheduledAt: "2027-04-05T10:00:00+05:30" };
  await step("GET /v1/ops/jobs", { as: ops, expect: 200 });
  await step("GET /v1/ops/jobs?limit=1", { as: ops, expect: 200, note: "one per page" });
  await step("GET /v1/ops/jobs?status=REQUESTED", { as: ops, expect: 200, note: "by status" });
  await step("GET /v1/ops/jobs?status=NOPE", { as: ops, note: "an unknown status" });
  await step("GET /v1/ops/jobs", { as: asha, expect: 403 });
  await step("GET /v1/ops/jobs/{job}", { as: ops, expect: 200 });
  await step("GET /v1/ops/jobs/JOB-0", { as: ops, expect: 404 });
  await act(slot, { expect: 409, note: "before payment" });
  await act({ type: "MARK_PAID" }, { note: "paid without a record" });
  await act({ type: "NO_SUCH" }, { expect: 400, note: "an unknown action" });
  await act({ type: "MARK_PAID" }, { as: ravi, expect: 403, note: "an inspector marks it paid" });
  const pay = { jobId: "{job}", kind: "PAYMENT", amountInr: 8999, method: "UPI", reference: "UTR-COMPARE-1", note: "" };
  await step("POST /v1/admin/payments", { as: qa, body: pay, expect: 403 });
  await step("POST /v1/admin/payments", { as: ops, body: { ...pay, kind: "REFUND" }, expect: 409, note: "a refund before a payment" });
  await step("POST /v1/admin/payments", { as: ops, body: { ...pay, amountInr: 99_999 }, note: "more than the price" });
  await step("POST /v1/admin/payments", { as: ops, body: { ...pay, amountInr: 4_000 }, note: "less than the price" });
  await step("POST /v1/admin/payments", { as: ops, body: { ...pay, reference: "" }, note: "without a reference" });
  await step("POST /v1/admin/payments", { as: ops, body: { ...pay, jobId: "JOB-0" }, expect: 404 });
  await step("GET /v1/admin/payments/reconciliation", { as: ops, expect: 200, note: "one unpaid job" });
  await step("POST /v1/admin/payments", { as: ops, body: pay, expect: 201 });
  await step("POST /v1/admin/payments", { as: ops, body: pay, expect: 409, note: "a second time" });
  await step("GET /v1/admin/payments", { as: ops, expect: 200 });
  await step("GET /v1/admin/payments?jobId={job}", { as: ops, expect: 200, note: "of one job" });
  await step("GET /v1/admin/payments/reconciliation", { as: ops, expect: 200, note: "after the payment" });
  await act({ ...slot, inspectorId: "INS-00" }, { expect: 422, note: "an unknown inspector" });
  await act({ ...slot, scheduledAt: "2027-03-11T10:00:00+05:30" }, { expect: 422, note: "the inspector is on leave" });
  await act({ ...slot, scheduledAt: "2020-03-11T10:00:00+05:30" }, { note: "in the past" });
  await act({ type: "SCHEDULE" }, { expect: 400, note: "without a time" });
  await act(slot, { expect: 200, note: "scheduled" });
  await step("PUT /v1/ops/jobs/{job}/notes", { as: ops, body: { internalNotes: "Call the agent first" }, expect: 200 });
  await step("PUT /v1/ops/jobs/{job}/notes", { as: ravi, body: { internalNotes: "x" }, expect: 403 });
  await step("GET /v1/ops/jobs/{job}", { as: ops, expect: 200, note: "scheduled" });
  await step("GET /v1/admin/inspectors", { as: ops, expect: 200, note: "with a job" });

  /* ---- The inspector ---- */
  await step("GET /v1/inspector/jobs", { as: ravi, expect: 200 });
  await step("GET /v1/inspector/jobs", { as: stranger, expect: 200, note: "an inspector without jobs" });
  await step("GET /v1/inspector/jobs", { as: asha, expect: 403 });
  await step("GET /v1/inspector/jobs/{job}/checklist", { as: ravi, expect: 200 });
  await step("GET /v1/inspector/jobs/{job}/checklist", { as: stranger, expect: 404 });
  await step("GET /v1/inspector/jobs/{job}/draft", { as: ravi, note: "nothing recorded yet" });
  await act({ type: "START" }, { as: stranger, expect: 403, note: "another inspector starts it" });
  await act({ type: "START" }, { as: ravi, expect: 200, note: "started" });
  const items = await fetch(`${process.env.MONOLITH ?? "http://localhost:8090"}/v1/admin/checklists/RES-V0`, { headers: { "x-actor-role": "platform_admin", "x-actor-id": "admin-1" } }).then((r) => r.json()).then((c) => c.items.map((i) => i.id));
  const blank = { coverage: "ASSESSED", coverageReason: "", severity: null, observation: "", photoEvidenceIds: [], measurement: "", noEvidenceReason: "" };
  const at = new Date().toISOString();
  const draft = (results, more = {}) => ({ jobId: "{job}", checkedInAt: at, results, rooms: [], submittedAt: null, updatedAt: at, ...more });
  await step("PUT /v1/inspector/jobs/{job}/draft", { as: ravi, body: draft({}), expect: 200, note: "only checked in" });
  await step("PUT /v1/inspector/jobs/{job}/draft", { as: stranger, body: draft({}), expect: 404 });
  await step("PUT /v1/inspector/jobs/{job}/draft", { as: ravi, body: { jobId: "{job}" }, note: "half a draft" });
  await step("POST /v1/inspector/jobs/{job}/submit", { as: ravi, expect: 422, note: "incomplete" });

  const upload = { jobId: "{job}", checklistItemId: items[0], fileName: "crack.jpg", contentType: "image/jpeg", sizeBytes: photo.length, sha256: sha(photo) };
  await step("POST /v1/evidence/uploads", { as: stranger, body: upload, expect: 404 });
  await step("POST /v1/evidence/uploads", { as: ravi, body: { ...upload, contentType: "text/html" }, expect: 400, note: "a kind we do not take" });
  await step("POST /v1/evidence/uploads", { as: ravi, body: { ...upload, sizeBytes: 90_000_000 }, note: "too large for one piece" });
  await step("POST /v1/evidence/uploads", { as: ravi, body: upload, expect: 201, save: { ev: "evidenceId", evUrl: "uploadUrl" } });
  await step("POST /v1/evidence/{ev}/complete", { as: ravi, expect: 409, note: "before the file is there" });
  await step("PUT {evUrl}", { bytes: photo, type: "image/png", note: "another kind than agreed" });
  await step("PUT {evUrl}", { bytes: Buffer.concat([photo, photo]), type: "image/jpeg", note: "larger than agreed" });
  await step("PUT {evUrl}", { bytes: photo, type: "image/jpeg", expect: 201 });
  await step("POST /v1/evidence/{ev}/complete", { as: ravi, expect: 200 });
  await step("POST /v1/evidence/{ev}/complete", { as: ravi, expect: 200, note: "again" });
  await step("GET /v1/evidence/{ev}", { as: ravi, expect: 200 });
  await step("GET /v1/evidence/{ev}", { as: stranger, expect: 404 });
  await step("GET /v1/evidence/{ev}/content", { as: ops, expect: 200 });
  await step("GET /v1/evidence/{ev}/content", { as: asha, expect: 404, note: "the customer before delivery" });
  await step("GET /v1/admin/jobs/{job}/evidence", { as: ops, expect: 200 });
  await step("GET /v1/admin/jobs/{job}/evidence", { as: asha, expect: 403 });

  /* ---- A video in parts, and a small picture beside the photo ---- */
  const PART = 5 * 1024 * 1024, video = Buffer.concat([Buffer.from("\0\0\0\x18ftypisom", "latin1"), Buffer.alloc(PART + 2000, "v")]);
  const clip = { ...upload, fileName: "tap.mp4", contentType: "video/mp4", sizeBytes: video.length, sha256: sha(video), resumable: true };
  const bytesOf = (n) => ({ bytes: video.subarray((n - 1) * PART, n * PART), type: "application/octet-stream", expect: 201 });
  await step("POST /v1/evidence/uploads", { as: ravi, body: { ...clip, resumable: "yes" }, expect: 400, note: "in parts, asked wrongly" });
  await step("POST /v1/evidence/uploads", { as: ravi, body: { ...clip, sizeBytes: 300_000_000 }, expect: 400, note: "too large even in parts" });
  await step("POST /v1/evidence/uploads", { as: ravi, body: clip, expect: 201, save: { evClip: "evidenceId" }, note: "in parts" });
  await step("GET /v1/evidence/{evClip}/parts", { as: ravi, expect: 200, note: "none yet" });
  await step("GET /v1/evidence/{evClip}/parts", { as: stranger, expect: 404 });
  await step("GET /v1/evidence/{evClip}/parts", { as: asha, expect: 403 });
  await step("GET /v1/evidence/{ev}/parts", { as: ravi, expect: 409, note: "a photo sent in one piece" });
  await step("POST /v1/evidence/{evClip}/parts/3", { as: ravi, expect: 422, note: "no such part" });
  await step("POST /v1/evidence/{evClip}/parts/one", { as: ravi, expect: 422, note: "not a number" });
  await step("POST /v1/evidence/{ev}/parts/1", { as: ravi, expect: 409, note: "a photo sent in one piece" });
  await step("POST /v1/evidence/{evClip}/parts/2", { as: ravi, expect: 201, save: { part2: "uploadUrl" }, note: "the last part first" });
  await step("PUT {part2}", { ...bytesOf(2), note: "part 2" });
  await step("GET /v1/evidence/{evClip}/parts", { as: ravi, expect: 200, note: "one of two" });
  await step("POST /v1/evidence/{evClip}/complete", { as: ravi, expect: 409, note: "with a part missing" });
  await step("POST /v1/evidence/{evClip}/parts/1", { as: ravi, expect: 201, save: { part1: "uploadUrl" }, note: "part 1" });
  await step("PUT {part1}", { ...bytesOf(1), note: "part 1" });
  await step("POST /v1/evidence/{evClip}/complete", { as: ravi, expect: 200, note: "the joined video" });
  await step("GET /v1/evidence/{evClip}/parts", { as: ravi, expect: 200, note: "stored" });
  await step("POST /v1/evidence/{evClip}/parts/1", { as: ravi, expect: 409, note: "stored already" });
  await step("POST /v1/evidence/{evClip}/thumbnail", { as: ravi, body: { sizeBytes: 200, sha256: "a".repeat(64) }, expect: 422, note: "a video" });

  const small = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, "s")]), thumb = { sizeBytes: small.length, sha256: sha(small) };
  await step("POST /v1/evidence/{ev}/thumbnail/complete", { as: ravi, expect: 409, note: "never asked for" });
  await step("POST /v1/evidence/{ev}/thumbnail", { as: ops, body: thumb, expect: 403 });
  await step("POST /v1/evidence/{ev}/thumbnail", { as: stranger, body: thumb, expect: 404 });
  await step("POST /v1/evidence/{ev}/thumbnail", { as: ravi, body: { ...thumb, sizeBytes: 5 }, expect: 400, note: "too small" });
  await step("POST /v1/evidence/{ev}/thumbnail", { as: ravi, body: { ...thumb, sha256: "c".repeat(64) }, expect: 201, save: { badThumb: "uploadUrl" }, note: "another checksum" });
  await step("POST /v1/evidence/{ev}/thumbnail/complete", { as: ravi, expect: 409, note: "before it is there" });
  await step("PUT {badThumb}", { bytes: small, type: "image/jpeg", expect: 201, note: "a thumbnail with another checksum" });
  await step("POST /v1/evidence/{ev}/thumbnail/complete", { as: ravi, expect: 422, note: "another checksum" });
  await step("POST /v1/evidence/{ev}/thumbnail", { as: ravi, body: thumb, expect: 201, save: { thumbUrl: "uploadUrl" } });
  await step("PUT {thumbUrl}", { bytes: small, type: "image/jpeg", expect: 201, note: "a thumbnail" });
  await step("POST /v1/evidence/{ev}/thumbnail/complete", { as: ravi, expect: 200 });
  await step("POST /v1/evidence/{ev}/thumbnail/complete", { as: ravi, expect: 200, note: "again" });
  await step("POST /v1/evidence/{ev}/thumbnail", { as: ravi, body: thumb, expect: 409, note: "a second one" });
  await step("GET /v1/evidence/{ev}/content?variant=thumb", { as: ops, expect: 200, note: "the small one" });
  await step("GET /v1/evidence/{evClip}/content?variant=thumb", { as: ops, expect: 200, note: "no small one: the file" });
  const fake = Buffer.from("<html>not a photo, whatever it says</html>");
  await step("POST /v1/evidence/uploads", { as: ravi, body: { ...upload, fileName: "fake.jpg", sizeBytes: fake.length, sha256: sha(fake) }, expect: 201, save: { evFake: "evidenceId", fakeUrl: "uploadUrl" }, note: "a page called .jpg" });
  await step("PUT {fakeUrl}", { bytes: fake, type: "image/jpeg", expect: 201, note: "a page called .jpg" });
  await step("POST /v1/evidence/{evFake}/complete", { as: ravi, expect: 422, note: "a page called .jpg" });
  await step("POST /v1/evidence/uploads", { as: ravi, body: { ...upload, fileName: "wrong.jpg", sha256: "b".repeat(64) }, expect: 201, save: { evWrong: "evidenceId", wrongUrl: "uploadUrl" }, note: "another checksum" });
  await step("PUT {wrongUrl}", { bytes: photo, type: "image/jpeg", expect: 201, note: "another checksum" });
  await step("POST /v1/evidence/{evWrong}/complete", { as: ravi, expect: 422, note: "another checksum" });

  const results = { ...Object.fromEntries(items.map((id) => [id, blank])), [items[0]]: { ...blank, severity: "MEDIUM", observation: "Hairline crack above the window", photoEvidenceIds: ["{ev}"] } };
  const rooms = [{ id: "R1", room: "Bedroom", lengthM: "3.6", widthM: "3", heightM: "2.9" }];
  await step("PUT /v1/inspector/jobs/{job}/draft", { as: ravi, body: draft(results, { rooms }), expect: 200, note: "complete, with a room" });
  await step("GET /v1/inspector/jobs/{job}/draft", { as: ravi, expect: 200, note: "with a room" });
  await step("PUT /v1/inspector/jobs/{job}/draft", { as: ravi, body: draft({ ...results, [items[0]]: { ...results[items[0]], photoEvidenceIds: ["{ev}", "{evWrong}"] } }), expect: 200, note: "with a photo that was refused" });
  await step("POST /v1/inspector/jobs/{job}/submit", { as: ravi, expect: 422, note: "with a photo that was refused" });
  await step("PUT /v1/inspector/jobs/{job}/draft", { as: ravi, body: draft(results), expect: 200, note: "complete" });
  await step("GET /v1/inspector/jobs/{job}/draft", { as: ravi, expect: 200, note: "complete" });
  await step("POST /v1/inspector/jobs/{job}/submit", { as: ravi, expect: 200 });
  await step("PUT /v1/inspector/jobs/{job}/draft", { as: ravi, body: draft(results), expect: 409, note: "after sending it in" });

  /* ---- QA sends it back once, then writes the report ---- */
  await act({ type: "BEGIN_QA" }, { as: ops, expect: 403, note: "operations start the review" });
  await act({ type: "BEGIN_QA" }, { as: qa, expect: 200, note: "review started" });
  await act({ type: "RETURN_TO_INSPECTOR", reason: "x" }, { as: qa, expect: 409, note: "returned before changes are asked for" });
  await act({ type: "SET_QA", findingId: `F-${items[0]}`, decision: "CHANGES_REQUESTED", note: "Blurred photo" }, { as: qa, expect: 200, note: "changes asked for" });
  await act({ type: "RETURN_TO_INSPECTOR", reason: "Photograph the crack again" }, { as: qa, expect: 200, note: "returned" });
  await step("GET /v1/inspector/jobs", { as: ravi, expect: 200, note: "with a returned job" });
  await step("GET /v1/inspector/jobs/{job}/draft", { as: ravi, expect: 200, note: "returned" });
  await step("PUT /v1/inspector/jobs/{job}/draft", { as: ravi, body: draft(results), expect: 200, note: "returned" });
  await step("POST /v1/inspector/jobs/{job}/submit", { as: ravi, expect: 200, note: "the second time" });
  await act({ type: "BEGIN_QA" }, { as: qa, expect: 200, note: "second review" });
  await act({ type: "APPROVE" }, { as: qa, expect: 422, note: "without a report" });
  await act({ type: "SET_QA", findingId: `F-${items[0]}`, decision: "APPROVED", note: "" }, { as: qa, expect: 200, note: "a finding approved" });
  await act({ type: "SET_QA", findingId: "F-NOPE", decision: "APPROVED", note: "" }, { as: qa, note: "an unknown finding" });
  await step("GET /v1/admin/reports/{job}", { as: qa, expect: 404, note: "not started" });
  await step("POST /v1/admin/reports/{job}/ai-draft", { as: qa, expect: 404, note: "not started" });
  await step("POST /v1/admin/reports/{job}", { as: ops, expect: 403 });
  await step("POST /v1/admin/reports/{job}", { as: qa, expect: 201, save: { tag: "header:etag", started: "report" } });
  await step("POST /v1/admin/reports/{job}", { as: qa, note: "started a second time" });
  await step("POST /v1/admin/reports/{job}/ai-draft", { as: ops, expect: 403 });
  await step("POST /v1/admin/reports/{job}/ai-draft", { as: qa, expect: 200, note: "wording by AI" });
  await step("GET /v1/admin/reports/{job}", { as: qa, expect: 200, note: "the AI's wording is not in it" });
  await step("POST /v1/admin/evidence/{ev}/ai-check", { as: ops, expect: 403 });
  await step("POST /v1/admin/evidence/{ev}/ai-check", { as: qa, expect: 200, note: "a photo" });
  await step("POST /v1/admin/evidence/{evClip}/ai-check", { as: qa, expect: 422, note: "a video" });
  await step("POST /v1/admin/evidence/{evFake}/ai-check", { as: qa, expect: 404, note: "a refused file" });
  await step("GET /v1/admin/jobs/{job}/evidence", { as: qa, expect: 200, note: "with an AI note" });
  await step("GET /v1/admin/reports/{job}", { as: qa, expect: 200 });
  // Written from the draft each side started, as the report page does.
  const report = (more = {}) => (vars) => ({
    inspectedOn: "2027-04-05", decisionSignal: "Proceed with one check.", summary: "One minor crack observed.", nextSteps: "Ask a structural engineer to look at it.", basis: vars.started?.basis ?? "On-site inspection",
    systems: (vars.started?.systems ?? []).map((x) => ({ system: x.system, coverage: x.system === "Documents" ? "LIMITED" : "ASSESSED", note: x.system === "Documents" ? "Completion certificate not provided" : "" })),
    findings: (vars.started?.findings ?? []).map((f) => ({ ...f, location: "Living room", summary: "Hairline crack above the window", confidenceBasis: "Photo", recommendation: "Engineer review.", estimateMin: 2000, estimateMax: 5000, professionalReview: "REQUIRED" })), ...more,
  });
  await step("PUT /v1/admin/reports/{job}", { as: qa, body: report(), expect: 428, note: "without a version" });
  await step("PUT /v1/admin/reports/{job}", { as: qa, headers: { "if-match": "{tag}" }, body: report({ summary: "We guarantee the structure." }), note: "words we never use", save: { tag2: "header:etag" } });
  await step("PUT /v1/admin/reports/{job}", { as: qa, headers: { "if-match": '"77"' }, body: report(), expect: 412, note: "an old version" });
  await step("PUT /v1/admin/reports/{job}", { as: qa, headers: { "if-match": "{tag2}" }, body: report(), save: { tag3: "header:etag" }, note: "ready" });
  await step("GET /v1/admin/reports/{job}/versions/1", { as: qa, expect: 200 });
  await step("GET /v1/admin/reports/{job}/versions/99", { as: qa, expect: 404 });
  await step("GET /v1/admin/reports", { as: qa, expect: 200 });
  await act({ type: "APPROVE" }, { as: ops, expect: 403, note: "operations approve" });
  await act({ type: "APPROVE" }, { as: qa, expect: 200, note: "approved" });
  await step("PUT /v1/admin/reports/{job}", { as: qa, headers: { "if-match": "{tag3}" }, body: report(), expect: 409, note: "after approval" });

  /* ---- A mistake found after approval, before the customer has the report ---- */
  const mistake = { about: "SUMMARY", wrong: "The summary names one crack, there are two.", suggestion: "Say that two cracks were seen." };
  await step("GET /v1/admin/report-corrections", { as: qa, expect: 200, note: "none yet" });
  await step("GET /v1/admin/report-corrections", { as: asha, expect: 403 });
  await step("POST /v1/admin/reports/{job}/corrections", { as: ops, body: { about: "F-NOPE", wrong: "bad", suggestion: "" }, expect: 422, note: "incomplete" });
  await step("POST /v1/admin/reports/{job}/corrections", { as: ops, body: { about: "SUMMARY" }, expect: 400, note: "half a request" });
  await step("POST /v1/admin/reports/JOB-0/corrections", { as: ops, body: mistake, expect: 404 });
  await step("POST /v1/admin/reports/{job}/corrections", { as: ops, body: mistake, expect: 201, save: { rc: "id" } });
  await act({ type: "DELIVER" }, { as: ops, expect: 422, note: "with a mistake waiting" });
  await step("POST /v1/admin/reports/{job}/corrections/{rc}/decision", { as: ops, body: { decision: "ACCEPTED" }, expect: 403 });
  await step("POST /v1/admin/reports/{job}/corrections/RC-NOPE/decision", { as: qa, body: { decision: "ACCEPTED" }, expect: 404 });
  await step("POST /v1/admin/reports/{job}/corrections/{rc}/decision", { as: qa, body: { decision: "MAYBE" }, expect: 400 });
  await step("POST /v1/admin/reports/{job}/corrected", { as: qa, body: { note: "Nothing to publish yet." }, expect: 409, note: "nothing accepted" });
  await step("POST /v1/admin/reports/{job}/corrections/{rc}/decision", { as: qa, body: { decision: "ACCEPTED" }, expect: 200 });
  await step("POST /v1/admin/reports/{job}/corrections/{rc}/decision", { as: qa, body: { decision: "ACCEPTED" }, expect: 409, note: "a second time" });
  await step("GET /v1/admin/reports/{job}", { as: qa, expect: 200, save: { tag4: "header:etag" }, note: "being corrected" });
  await step("POST /v1/admin/reports/{job}/corrected", { as: qa, body: { note: "short" }, expect: 422, note: "nothing changed" });
  await step("PUT /v1/admin/reports/{job}", { as: qa, headers: { "if-match": "{tag4}" }, body: report({ summary: "Two minor cracks observed." }), expect: 200, note: "the corrected copy" });
  await step("POST /v1/admin/reports/{job}/corrected", { as: ops, body: { note: "Two cracks, not one." }, expect: 403 });
  await step("POST /v1/admin/reports/{job}/corrected", { as: qa, body: { note: "Two cracks, not one." }, expect: 200, note: "before delivery" });
  await step("GET /v1/properties/{pid}/report/corrections", { as: asha, expect: 409, note: "no report yet" });
  await step("GET /v1/properties/{pid}/decision", { as: asha, expect: 409, note: "no report yet" });
  await act({ type: "DELIVER" }, { as: ops, expect: 200, note: "delivered" });
  await step("GET /v1/admin/reports", { as: qa, expect: 200, note: "after delivery" });

  /* ---- The customer has the report ---- */
  await step("GET /v1/properties/{pid}/workspace", { as: asha, expect: 200 });
  await step("GET /v1/properties/{pid}/workspace", { as: other, expect: 404 });
  await step("GET /v1/properties/{pid}", { as: asha, expect: 200, note: "delivered" });
  await step("GET /v1/evidence/{ev}/content", { as: asha, expect: 200, note: "the customer after delivery" });
  await step("GET /v1/evidence/{ev}", { as: asha, note: "the customer after delivery" });
  await step("POST /v1/properties/{pid}/assistant", { as: asha, body: { question: "Is the roof waterproof?" }, note: "a free question" });
  await step("POST /v1/properties/{pid}/assistant", { as: other, body: { question: "Is the roof waterproof?" }, expect: 404 });
  await step("POST /v1/properties/{pid}/assistant", { as: asha, body: { question: "" }, note: "an empty question" });
  await step("POST /v1/properties/{pid}/assistant", { as: asha, body: { question: "Is the building safe?" }, expect: 200, note: "an answer nobody may give" });
  await step("GET /v1/admin/ai-usage", { as: admin, expect: 200 });

  /* ---- The buyer's own figures ---- */
  const none = { askingPrice: null, agreedPrice: null, areaSqft: null, stampDutyPercent: null, registrationInr: null, brokeragePercent: null, legalFeesInr: null, societyChargesInr: null, interiors: null, furniture: null, loan: null, insurancePerYearInr: null, maintenancePerMonthInr: null, comparables: [] };
  const sale = (price, areaSqft, date) => ({ price, areaSqft, date, source: " Registry extract " });
  const figures = { ...none, askingPrice: 7_800_000, areaSqft: 1050, stampDutyPercent: 7.5, registrationInr: 30_000, brokeragePercent: 1, legalFeesInr: 25_000, interiors: { min: 300_000, max: 450_000 }, loan: { amountInr: 6_000_000, annualRatePercent: 8.65, years: 20 }, maintenancePerMonthInr: 3_250, comparables: [sale(7_400_000, 1000, "2026-08-14"), sale(7_950_000, 1100, "2026-06-02"), sale(7_100_000, 980, "2026-10-21")] };
  await step("GET /v1/properties/{pid}/decision", { as: asha, expect: 200, note: "nothing entered" });
  await step("GET /v1/properties/{pid}/decision", { as: other, expect: 404 });
  await step("GET /v1/properties/{pid}/decision", { as: ops, expect: 403 });
  await step("PUT /v1/properties/{pid}/decision/inputs", { as: asha, body: { ...figures, askingPrice: 0, interiors: { min: 2, max: 1 }, comparables: [sale(1, null, "2099-01-01")] }, expect: 422, note: "wrong in every way" });
  await step("PUT /v1/properties/{pid}/decision/inputs", { as: asha, body: { ...figures, stampDutyPercent: 101, comparables: [sale(1, null, "2026-02-30")] }, expect: 400, note: "outside the limits", loose: true });
  await step("PUT /v1/properties/{pid}/decision/inputs", { as: other, body: figures, expect: 404 });
  await step("PUT /v1/properties/{pid}/decision/inputs", { as: asha, body: figures, expect: 200 });
  await step("PUT /v1/properties/{pid}/decision/inputs", { as: asha, body: { ...figures, agreedPrice: 7_450_000 }, expect: 200, note: "with an agreed price" });
  await step("GET /v1/properties/{pid}/decision", { as: asha, expect: 200, note: "with figures" });
  await step("GET /v1/properties/{pid}/workspace", { as: asha, expect: 200, note: "with the buyer's figures" });
  await step("GET /v1/properties/{pid}/workspace", { as: qa, expect: 200, note: "staff do not see the figures" });

  /* ---- The customer reports a mistake ---- */
  const wrongRoom = { about: "OTHER", wrong: " The crack is in the bedroom, not in the living room. ", suggestion: "Write bedroom instead of living room." };
  await step("GET /v1/properties/{pid}/report/corrections", { as: asha, expect: 200, note: "none of their own" });
  await step("GET /v1/properties/{pid}/report/corrections", { as: other, expect: 404 });
  await step("POST /v1/properties/{pid}/report/corrections", { as: other, body: wrongRoom, expect: 404 });
  await step("POST /v1/properties/{pid}/report/corrections", { as: asha, body: { ...wrongRoom, wrong: "no" }, expect: 422, note: "too short" });
  await step("POST /v1/properties/{pid}/report/corrections", { as: asha, body: wrongRoom, expect: 201, save: { rc2: "id" } });
  await step("POST /v1/properties/{pid}/report/corrections", { as: asha, body: { ...wrongRoom, about: "COSTS" }, expect: 201, save: { rc3: "id" }, note: "a second one" });
  await step("GET /v1/admin/report-corrections?state=waiting", { as: ops, expect: 200, note: "two waiting" });
  await step("POST /v1/admin/reports/{job}/corrections/{rc3}/decision", { as: qa, body: { decision: "REJECTED", note: "no" }, expect: 422, note: "without a reason" });
  await step("POST /v1/admin/reports/{job}/corrections/{rc3}/decision", { as: qa, body: { decision: "REJECTED", note: "The costs do not depend on the room." }, expect: 200, note: "rejected" });
  await step("POST /v1/admin/reports/{job}/corrections/{rc3}/decision", { as: qa, body: { decision: "ACCEPTED" }, expect: 409, note: "after rejecting it" });
  await step("POST /v1/admin/reports/{job}/corrections/{rc2}/decision", { as: qa, body: { decision: "ACCEPTED", note: "Seen on the photo." }, expect: 200, note: "accepted" });
  await step("GET /v1/admin/reports/{job}", { as: qa, expect: 200, save: { tag5: "header:etag" }, note: "being corrected again" });
  await step("PUT /v1/admin/reports/{job}", { as: qa, headers: { "if-match": "{tag5}" }, body: (vars) => { const r = report({ summary: "Two minor cracks observed." })(vars); return { ...r, findings: r.findings.map((f) => ({ ...f, location: "Bedroom" })) }; }, expect: 200, note: "the room corrected" });
  await step("GET /v1/properties/{pid}/workspace", { as: asha, expect: 200, note: "while it is being corrected" });
  await step("POST /v1/admin/reports/{job}/corrected", { as: qa, body: { note: " The crack is in the bedroom. " }, expect: 200, note: "after delivery" });
  await step("GET /v1/admin/reports/{job}", { as: qa, expect: 200, note: "corrected" });
  await step("GET /v1/properties/{pid}/report/corrections", { as: asha, expect: 200, note: "one corrected, one rejected" });
  await step("GET /v1/admin/report-corrections", { as: ops, expect: 200, note: "all three" });
  await step("GET /v1/properties/{pid}/workspace", { as: asha, expect: 200, note: "the corrected report" });
  await step("GET /v1/admin/ai-usage", { as: ops, expect: 403 });

  /* ---- Documents ---- */
  const deed = { type: "Sale deed", fileName: "deed.pdf", contentType: "application/pdf", sizeBytes: pdf.length, sha256: sha(pdf), documentDate: "2019-04-01" };
  await step("GET /v1/properties/{pid}/documents", { as: asha, expect: 200, note: "none yet" });
  await step("POST /v1/properties/{pid}/documents/uploads", { as: other, body: deed, expect: 404 });
  await step("POST /v1/properties/{pid}/documents/uploads", { as: asha, body: { ...deed, contentType: "text/html" }, expect: 400 });
  await step("POST /v1/properties/{pid}/documents/uploads", { as: asha, body: deed, expect: 201, save: { doc: "documentId", docUrl: "uploadUrl" } });
  await step("POST /v1/documents/{doc}/complete", { as: asha, expect: 409, note: "before the file is there" });
  await step("PUT {docUrl}", { bytes: pdf, type: "application/pdf", expect: 201, note: "a document" });
  await step("POST /v1/documents/{doc}/complete", { as: other, expect: 404 });
  await step("POST /v1/documents/{doc}/complete", { as: asha, expect: 200 });

  /* ---- The AI reads the document; a person decides ---- */
  await step("PUT /v1/admin/documents/{doc}/ai-review", { as: qa, body: { decision: "accept" }, expect: 422, note: "nothing to decide yet" });
  await step("POST /v1/admin/documents/{doc}/ai-review", { as: asha, expect: 403 });
  await step("POST /v1/admin/documents/DOC-NOPE/ai-review", { as: qa, expect: 404 });
  await step("POST /v1/admin/documents/{doc}/ai-review", { as: qa, expect: 201, save: { read: "fields" } });
  await step("GET /v1/properties/{pid}/documents", { as: asha, expect: 200, note: "the customer does not see a suggestion" });
  await step("PUT /v1/admin/documents/{doc}/ai-review", { as: qa, body: { decision: "perhaps" }, expect: 400 });
  await step("PUT /v1/admin/documents/{doc}/ai-review", { as: qa, body: { decision: "reject", note: "no" }, expect: 422, note: "rejected without a reason" });
  await step("PUT /v1/admin/documents/{doc}/ai-review", { as: qa, body: { decision: "reject", note: "Reads the wrong page" }, expect: 200, note: "rejected" });
  await step("POST /v1/admin/documents/{doc}/ai-review", { as: qa, expect: 201, note: "a second reading" });
  await step("PUT /v1/admin/documents/{doc}/ai-review", { as: qa, body: { decision: "accept", summary: "The title of this flat is clear and marketable." }, expect: 422, note: "a claim nobody may make" });
  await step("PUT /v1/admin/documents/{doc}/ai-review", { as: qa, body: (v) => ({ decision: "accept", summary: " The deed records the sale of the flat in 2019. ", fields: v.read.map((f) => ({ ...f, value: " Asha Shah " })), note: "Checked with page 1" }), expect: 200, note: "accepted with edits" });
  await step("PUT /v1/admin/documents/{doc}/ai-review", { as: qa, body: { decision: "accept" }, expect: 422, note: "decided already" });
  await step("GET /v1/properties/{pid}/documents", { as: asha, expect: 200, note: "with the accepted summary" });
  await step("GET /v1/properties/{pid}/workspace", { as: asha, expect: 200, note: "with the accepted summary" });
  await step("GET /v1/properties/{pid}/documents", { as: asha, expect: 200 });
  await step("GET /v1/documents/{doc}/content", { as: asha, expect: 200 });
  await step("GET /v1/documents/{doc}/content", { as: other, expect: 404 });
  await step("GET /v1/admin/documents?status=UPLOADED", { as: qa, expect: 200 });
  await step("GET /v1/admin/documents", { as: asha, expect: 403 });
  await step("PUT /v1/admin/documents/{doc}/status", { as: qa, body: { status: "PROFESSIONALLY_REVIEWED", note: "Chain verified to 2019" }, expect: 422, note: "without a reviewer" });
  await step("PUT /v1/admin/documents/{doc}/status", { as: qa, body: { status: "PROFESSIONALLY_REVIEWED", note: "Chain verified to 2019", reviewer: "Adv. R. Mehta" }, expect: 200 });
  await step("GET /v1/properties/{pid}/workspace", { as: asha, expect: 200, note: "with a reviewed document" });
  await step("GET /v1/admin/properties/{pid}", { as: ops, expect: 200, note: "with a job and a document" });

  /* ---- The report as a PDF, and the Passport ---- */
  await step("GET /v1/properties/PI-IND-2026-000184/report.pdf", { as: other, expect: 404, note: "the sample, which only a demo has" });
  await step("GET /v1/properties/{pid}/report.pdf", { as: asha, expect: 200 });
  await step("GET /v1/properties/{pid}/report.pdf", { as: qa, expect: 200, note: "staff" });
  await step("GET /v1/properties/{pid}/report.pdf", { as: other, expect: 404 });
  const repair = { date: "2026-03-10", kind: "Repair", title: " Balcony crack sealed ", provider: "Shree Civil Works", actualCost: 18500, warranty: "", documentIds: ["{doc}"] };
  await step("POST /v1/properties/{pid}/passport/entries", { as: asha, body: repair, expect: 201, save: { entry: "id" } });
  await step("POST /v1/properties/{pid}/passport/entries", { as: asha, body: { ...repair, date: "2026-04-02", kind: "Warranty", title: "Waterproofing", actualCost: null, warranty: "10 years, until April 2036", documentIds: [], provider: null }, expect: 201, save: { entry2: "id" }, note: "without a document" });
  await step("POST /v1/properties/{pid}/passport/entries", { as: asha, body: { ...repair, date: "2099-01-01", title: "x", actualCost: -5, documentIds: ["DOC-NOPE"] }, expect: 422, note: "wrong in every way" });
  await step("POST /v1/properties/{pid}/passport/entries", { as: asha, body: { ...repair, date: "1940-01-01", kind: "Warranty", warranty: " " }, expect: 422, note: "too early, a warranty without words" });
  await step("POST /v1/properties/{pid}/passport/entries", { as: asha, body: { ...repair, kind: "Party", date: "yesterday" }, expect: 400 });
  await step("POST /v1/properties/{pid}/passport/entries", { as: other, body: repair, expect: 404 });
  await step("POST /v1/properties/{pid}/passport/entries", { as: ops, body: repair, expect: 403 });
  await step("GET /v1/admin/passport/entries", { as: qa, expect: 200 });
  await step("GET /v1/admin/passport/entries", { as: ops, note: "operations" });
  await step("PUT /v1/admin/passport/entries/{entry}/verification", { as: qa, body: { level: "DOCUMENT_RECORDED", note: "ok" }, expect: 422, note: "without a reason" });
  await step("PUT /v1/admin/passport/entries/{entry}/verification", { as: qa, body: { level: "DOCUMENT_RECORDED", note: "Invoice matches the work and date" }, expect: 200 });
  await step("PUT /v1/admin/passport/entries/{entry2}/verification", { as: qa, body: { level: "DOCUMENT_RECORDED", note: "Nothing attached" }, expect: 422, note: "without a document" });
  await step("PUT /v1/admin/passport/entries/PE-NOPE/verification", { as: qa, body: { level: "OWNER_REPORTED", note: "Nothing here" }, expect: 404 });
  await step("GET /v1/properties/{pid}/workspace", { as: asha, expect: 200, note: "with the owner's entries" });
  await step("POST /v1/properties/{pid}/passport/entries/{entry2}/withdraw", { as: asha, expect: 200 });
  await step("POST /v1/properties/{pid}/passport/entries/{entry2}/withdraw", { as: asha, expect: 404, note: "a second time" });
  await step("PUT /v1/admin/passport/entries/{entry2}/verification", { as: qa, body: { level: "OWNER_REPORTED", note: "Too late to check" }, expect: 422, note: "a withdrawn one" });

  const wrong = { eventId: "{event}", text: "The visit was on the 6th of April, not on the 5th.", documentIds: ["{doc}"] };
  await step("GET /v1/properties/{pid}/workspace", { as: asha, expect: 200, save: { event: "records.passport.2.id" }, note: "the record to correct" });
  await step("POST /v1/properties/{pid}/passport/corrections", { as: asha, body: wrong, expect: 201, save: { fix: "id" } });
  await step("POST /v1/properties/{pid}/passport/corrections", { as: asha, body: wrong, expect: 422, note: "the same record again" });
  await step("POST /v1/properties/{pid}/passport/corrections", { as: asha, body: { eventId: "{entry}", text: "short", documentIds: ["DOC-NOPE"] }, expect: 422, note: "an unknown record, too short" });
  await step("POST /v1/properties/{otherPid}/passport/corrections", { as: other, body: wrong, expect: 409, note: "without a report" });
  await step("GET /v1/properties/{pid}/passport/corrections", { as: asha, expect: 200 });
  await step("GET /v1/properties/{pid}/passport/corrections", { as: other, expect: 404 });
  await step("GET /v1/admin/passport/corrections", { as: qa, expect: 200 });
  await step("GET /v1/admin/passport/corrections", { as: asha, expect: 403 });
  await step("POST /v1/properties/{pid}/passport/corrections/{fix}/withdraw", { as: asha, expect: 200 });
  await step("POST /v1/properties/{pid}/passport/corrections/{fix}/withdraw", { as: asha, expect: 409, note: "a second time" });
  await step("POST /v1/admin/passport/corrections/{fix}/decision", { as: qa, body: { decision: "ACCEPTED", note: "Visited on 6 April 2027." }, expect: 422, note: "a withdrawn one" });
  await step("POST /v1/properties/{pid}/passport/corrections", { as: asha, body: wrong, expect: 201, save: { fix2: "id" }, note: "again" });
  await step("POST /v1/admin/passport/corrections/{fix2}/decision", { as: qa, body: { decision: "DECLINED", note: "no" }, expect: 422, note: "without a reason" });
  await step("POST /v1/admin/passport/corrections/{fix2}/decision", { as: qa, body: { decision: "ACCEPTED", note: "Visited on 6 April 2027." }, expect: 200 });
  await step("GET /v1/properties/{pid}/workspace", { as: asha, expect: 200, note: "with a correction" });

  const link = { recipientName: "Meera Joshi", relationship: "Buyer", scope: "PASSPORT_AND_REPORT", includeDocuments: true, days: 7, consent: true };
  await step("POST /v1/properties/{pid}/passport/shares", { as: asha, body: link, expect: 201, save: { share: "share.id", link: "url" } });
  await step("POST /v1/properties/{pid}/passport/shares", { as: asha, body: { ...link, scope: "PASSPORT", includeDocuments: false, days: 90, relationship: "Lender" }, expect: 201, save: { share2: "share.id", link2: "url" }, note: "only the Passport" });
  await step("POST /v1/properties/{pid}/passport/shares", { as: asha, body: { ...link, recipientName: "9876543210", days: 8, consent: false }, expect: 422, note: "a phone number, no consent" });
  await step("POST /v1/properties/{pid}/passport/shares", { as: asha, body: { ...link, relationship: "Stranger" }, expect: 400 });
  await step("POST /v1/properties/{otherPid}/passport/shares", { as: other, body: link, expect: 409, note: "without a report" });
  await step("POST /v1/properties/{pid}/passport/shares", { as: other, body: link, expect: 404 });
  const shared = (name) => (vars) => `/v1${new URL(vars[name]).pathname}`;
  await step("GET /v1/shared/passport/{token}", { at: shared("link"), expect: 200 });
  await step("GET /v1/shared/passport/{token}", { at: shared("link2"), expect: 200, note: "only the Passport" });
  await step("GET /v1/shared/passport/nope", { expect: 404 });
  await step("GET /v1/properties/{pid}/passport/shares", { as: asha, expect: 200, note: "opened once each", anyOrder: true });
  await step("GET /v1/properties/{pid}/passport/shares", { as: other, expect: 404 });
  await step("POST /v1/properties/{pid}/passport/shares/{share}/revoke", { as: other, expect: 404 });
  await step("POST /v1/properties/{pid}/passport/shares/{share}/revoke", { as: asha, expect: 200 });
  await step("POST /v1/properties/{pid}/passport/shares/{share}/revoke", { as: asha, expect: 200, note: "a second time" });
  await step("GET /v1/shared/passport/{token}", { at: shared("link"), expect: 410, note: "withdrawn" });

  /* ---- Support and a dispute that ends in a refund ---- */
  await step("POST /v1/me/cases", { as: asha, body: { kind: "QUESTION", subject: "Report timing", text: "When will my report be ready please?" }, expect: 201, save: { ask: "id" } });
  await step("POST /v1/me/cases", { as: asha, body: { kind: "QUESTION", subject: "", text: "" }, expect: 409 });
  await step("POST /v1/admin/cases/{ask}/messages", { as: ops, body: { text: "Check the QA queue first", internal: true }, expect: 200, note: "an internal note" });
  await step("POST /v1/admin/cases/{ask}/messages", { as: ops, body: { text: "Tomorrow evening." }, expect: 200 });
  await step("POST /v1/me/cases/{ask}/messages", { as: asha, body: { text: "Thank you." }, expect: 200 });
  await step("POST /v1/me/cases/{ask}/messages", { as: other, body: { text: "Hello" }, expect: 404 });
  await step("GET /v1/me/cases/{ask}", { as: asha, expect: 200 });
  await step("GET /v1/me/cases/{ask}", { as: other, expect: 404 });
  await step("GET /v1/admin/cases/{ask}", { as: ops, expect: 200 });
  await step("PUT /v1/admin/cases/{ask}/status", { as: ops, body: { status: "RESOLVED" }, expect: 200 });
  await step("PUT /v1/admin/cases/{ask}/status", { as: ops, body: { status: "NOPE" }, expect: 400 });
  await step("POST /v1/me/cases", { as: asha, body: { kind: "DISPUTE", subject: "Crack finding is wrong", text: "There is no crack above the window, please check.", jobId: "{job}" }, expect: 201, save: { dispute: "id" } });
  await step("PUT /v1/admin/cases/{dispute}/stage", { as: ops, body: { stage: "PLATFORM_REVIEW" }, expect: 409, note: "a stage skipped" });
  for (const stage of ["EVIDENCE_COLLECTION", "PROVIDER_RESPONSE", "PLATFORM_REVIEW", "RESOLUTION"]) await step("PUT /v1/admin/cases/{dispute}/stage", { as: ops, body: { stage }, expect: 200, note: stage });
  await step("POST /v1/admin/cases/{dispute}/outcome", { as: qa, body: { kind: "REFUND", note: "Not supported by the photos." }, expect: 403 });
  await step("POST /v1/admin/cases/{dispute}/outcome", { as: ops, body: { kind: "REFUND", note: "Finding not supported by the photos; full refund." }, expect: 200 });
  await step("GET /v1/me/cases", { as: asha, expect: 200 });
  await step("GET /v1/admin/cases", { as: ops, expect: 200 });
  await step("GET /v1/admin/cases?kind=DISPUTE", { as: ops, expect: 200, note: "only disputes" });
  await step("GET /v1/admin/cases", { as: asha, expect: 403 });
  await step("GET /v1/ops/jobs/{job}", { as: ops, expect: 200, note: "refund to complete" });
  await step("POST /v1/admin/payments", { as: ops2, body: { ...pay, kind: "REFUND", reference: "UTR-REFUND-1" }, expect: 201, note: "the refund" });
  await step("GET /v1/ops/jobs/{job}", { as: ops, expect: 200, note: "refunded" });

  /* ---- The same customer's double, merged by staff ---- */
  await step("POST /v1/properties", { as: other, body: intake("Flat 7, Lotus Enclave, Palasia"), expect: 201, save: { lotusA: "id" }, note: "a home" });
  await step("POST /v1/properties", { as: other, body: intake("7 Lotus Enclave Palasia Indore"), expect: 201, save: { lotusB: "id" }, note: "its double" });
  await step("POST /v1/properties/{lotusB}/passport/entries", { as: other, body: { ...repair, documentIds: [] }, expect: 201, save: { lotusEntry: "id" }, note: "on the double" });
  await step("GET /v1/admin/properties/{lotusA}", { as: ops, expect: 200, note: "with a possible double" });
  await step("POST /v1/admin/properties/{lotusB}/merge", { as: ops, body: { into: "{pid}" }, expect: 422, note: "across customers" });
  await step("POST /v1/admin/properties/{lotusB}/merge", { as: ops, body: { into: "{lotusA}" }, expect: 200 });
  await step("GET /v1/me/properties", { as: other, expect: 200, note: "after the merge" });
  await step("GET /v1/properties/{lotusB}", { as: other, note: "the merged one" });

  /* ---- Cost library and page errors ---- */
  const rate = { title: " Socket replacement ", system: "Electrical", unit: "point", minPerUnit: 350, maxPerUnit: 900.5, cities: [" Indore "], assumptions: "Standard modular fitting and testing", exclusions: "Rewiring", confidence: "MEDIUM", source: "3 vendor quotes, Indore", active: true };
  await step("GET /v1/admin/cost-library", { as: qa, expect: 200, note: "empty" });
  await step("GET /v1/admin/cost-library", { as: ops, expect: 403 });
  await step("POST /v1/admin/cost-library", { as: qa, body: rate, expect: 403 });
  await step("POST /v1/admin/cost-library", { as: admin, body: { ...rate, minPerUnit: -1, unit: "acre", cities: ["x"] }, expect: 400, note: "outside the limits" });
  await step("POST /v1/admin/cost-library", { as: admin, body: { ...rate, minPerUnit: 900.5, assumptions: "short", design: "FLOOR" }, expect: 422, note: "not complete" });
  await step("POST /v1/admin/cost-library", { as: admin, body: rate, expect: 201, save: { cost: "id" } });
  await step("POST /v1/admin/cost-library", { as: admin, body: { ...rate, title: "Vitrified tiles", system: "Interior", unit: "sq ft", design: "FLOOR", cities: [] }, expect: 201, save: { cost2: "id" }, note: "also for designs" });
  await step("PUT /v1/admin/cost-library/{cost}", { as: admin, body: rate, expect: 428, note: "without a version" });
  await step("PUT /v1/admin/cost-library/{cost}", { as: admin, headers: { "if-match": '"9"' }, body: rate, expect: 412, note: "an old version" });
  await step("PUT /v1/admin/cost-library/COST-NOPE", { as: admin, headers: { "if-match": '"1"' }, body: rate, expect: 404 });
  await step("PUT /v1/admin/cost-library/{cost}", { as: admin, headers: { "if-match": '"1"' }, body: { ...rate, active: false, design: null }, expect: 200, note: "retired" });
  await step("GET /v1/admin/cost-library", { as: admin, expect: 200, note: "two rates" });
  const crash = { app: "figma", kind: "render", name: "TypeError", message: "x is undefined", digest: null, path: "/account" };
  await step("POST /v1/client-errors", { body: crash, expect: 202 });
  await step("POST /v1/client-errors", { body: { ...crash, path: "/account?token=1" }, expect: 204, note: "not a report" });

  /* ---- Checklists: written by one, approved by another ---- */
  await step("POST /v1/admin/checklists/RES-V0/new-version", { as: admin, expect: 201, save: { draftList: "items" } });
  await step("POST /v1/admin/checklists/RES-V0/new-version", { as: admin, note: "a second draft" });
  const item = { id: "WTR-01", category: "Plumbing", label: "Water tank", guidance: "Check the overhead tank for leaks and lid.", taxonomy: { defectCategory: "Leak", typicalSeverity: "MEDIUM", evidenceRequirement: "Photo of tank and base", recommendedAction: "Plumber review", escalationCriteria: "Active leak", professionalReview: false, reinspection: false } };
  await step("PUT /v1/admin/checklists/RES-V1", { as: admin, body: (vars) => ({ title: "Residential resale inspection", items: [...(vars.draftList ?? []), item], changeNote: "Added the water tank" }), expect: 200 });
  await step("PUT /v1/admin/checklists/RES-V0", { as: admin, body: { title: "Residential resale inspection", items: [item], changeNote: "x" }, note: "a published one" });
  await step("POST /v1/admin/checklists/RES-V1/approve", { as: lead, note: "before it was sent" });
  await step("POST /v1/admin/checklists/RES-V1/submit", { as: admin, expect: 200 });
  await step("POST /v1/admin/checklists/RES-V1/return", { as: lead, body: { reason: "Say how to check the lid" }, note: "sent back" });
  await step("POST /v1/admin/checklists/RES-V1/submit", { as: admin, note: "again" });
  await step("POST /v1/admin/checklists/RES-V1/approve", { as: { ...lead, id: "admin-1" }, note: "by its author" });
  await step("POST /v1/admin/checklists/RES-V1/approve", { as: lead, expect: 200 });
  await step("GET /v1/admin/checklists", { as: admin, expect: 200, note: "two versions" });

  /* ---- Settings, offers and prices ---- */
  const products = [{ name: DIGITAL, priceInr: 4900, description: "Documents and photos you send, reviewed.", available: true, siteVisit: false, cityPrices: [] }, { name: SITE_VISIT, priceInr: 8999, description: "A visit and a report.", available: true, siteVisit: true, cityPrices: [{ city: " Pune ", priceInr: 10999 }] }];
  const offers = [{ id: "LAUNCH", label: "Launch offer", code: null, kind: "PERCENT", value: 10, products: [SITE_VISIT], cities: [], validFrom: null, validTo: null, maxUses: null, active: true }, { id: "FRIEND", label: "Friends and family", code: " friend2000 ", kind: "FLAT", value: 2000, products: [], cities: [], validFrom: "2026-12-01", validTo: null, maxUses: 1, active: true }];
  const settings = { products, aiPrices: [{ provider: "anthropic", model: "test-model", inputPerMillionInr: 250, outputPerMillionInr: 1250 }], offers, cities: ["Indore", "Pune"], announcement: { text: "Now inspecting in Pune.", tone: "info", active: true, startsAt: null, endsAt: null } };
  await step("PUT /v1/admin/settings", { as: admin, body: settings, note: "without a version" });
  await step("PUT /v1/admin/settings", { as: admin, headers: { "if-match": "{settingsTag}" }, body: { ...settings, offers: [{ ...offers[0], value: 95 }] }, expect: 422, note: "an offer of 95 percent" });
  await step("PUT /v1/admin/settings", { as: admin, headers: { "if-match": "{settingsTag}" }, body: settings, expect: 200, save: { settingsTag2: "header:etag" } });
  await step("GET /v1/admin/settings", { as: admin, expect: 200, note: "changed" });
  await step("GET /v1/site", { expect: 200, note: "with a banner" });
  await step("GET /v1/products", { as: asha, expect: 200, note: "changed" });
  await step("POST /v1/properties", { as: price, body: intake("Flat 9, Price Lane, Pune", "Pune"), expect: 201, save: { pune: "id" }, note: "in Pune" });
  await step("POST /v1/properties", { as: price, body: intake("Flat 9, Price Lane, Nagpur", "Nagpur"), expect: 201, save: { nagpur: "id" }, note: "in Nagpur" });
  await step(`GET /v1/properties/{pune}/quote?product=${product}`, { as: price, expect: 200, note: "a city price with an offer" });
  await step(`GET /v1/properties/{pune}/quote?product=${product}&coupon=friend2000`, { as: price, expect: 200, note: "a coupon" });
  await step("POST /v1/properties/{pune}/inspection-requests", { as: price, body: { product: SITE_VISIT, coupon: "NOPE", acceptPolicies: true }, expect: 422, note: "a wrong coupon" });
  await step("POST /v1/properties/{pune}/inspection-requests", { as: price, body: { product: SITE_VISIT, coupon: "FRIEND2000", acceptPolicies: true }, expect: 201, save: { puneJob: "id" }, note: "with a coupon" });
  await step("GET /v1/ops/jobs/{puneJob}", { as: ops, expect: 200, note: "with a coupon" });
  await step(`GET /v1/properties/{nagpur}/quote?product=${product}`, { as: price, note: "a city we do not serve" });
  await step("POST /v1/properties/{nagpur}/inspection-requests", { as: price, body: { product: SITE_VISIT, acceptPolicies: true }, expect: 422, note: "a city we do not serve" });
  await step("PUT /v1/admin/settings", { as: admin, headers: { "if-match": "{settingsTag2}" }, body: { ...settings, features: { bookings: false, assistant: false, documentUploads: false } }, expect: 200, note: "switches off" });
  await step("POST /v1/properties/{nagpur}/inspection-requests", { as: price, body: { product: SITE_VISIT, acceptPolicies: true }, expect: 503, note: "bookings are off" });
  await step("POST /v1/properties/{pune}/assistant", { as: price, body: { question: "Is the roof fine?" }, note: "the assistant is off" });
  await step("POST /v1/properties/{pune}/documents/uploads", { as: price, body: deed, expect: 503, note: "uploads are off" });
  await step("POST /v1/ops/jobs/{puneJob}/actions", { as: ops, body: { type: "CANCEL", reason: "" }, note: "cancelled without a reason" });
  await step("POST /v1/ops/jobs/{puneJob}/actions", { as: ops, body: { type: "CANCEL", reason: "Customer withdrew" }, expect: 200, note: "cancelled" });

  /* ---- Privacy ---- */
  await step("POST /v1/me/consents", { as: priya, body: { purpose: "ai-training", granted: true }, expect: 201 });
  await step("POST /v1/me/consents", { as: priya, body: { purpose: "service", granted: false }, expect: 422, note: "the terms taken back" });
  await step("POST /v1/me/consents", { as: priya, body: { purpose: "nope", granted: true }, expect: 400 });
  await step("POST /v1/properties", { as: priya, body: intake("Flat 9, Privacy Towers, Palasia, Indore"), expect: 201, save: { ppid: "id" }, note: "for the privacy part" });
  await step("POST /v1/properties/{ppid}/passport/entries", { as: priya, body: { ...repair, documentIds: [] }, expect: 201, save: { pentry: "id" }, note: "for the privacy part" });
  await step("GET /v1/me/privacy", { as: priya, expect: 200 });
  /* ---- The phone apps ---- */
  await step("GET /v1/app-config?app=customer&platform=android&version=1.0.0", { expect: 200 });
  await step("GET /v1/app-config?app=inspector&platform=ios", { expect: 200, note: "without a version" });
  await step("GET /v1/app-config?app=design&platform=ios&version=1", { expect: 400 });
  const phone = { installationId: "install-0001", app: "customer", platform: "android", appVersion: "1.2.0", name: " Pixel 8 ", pushToken: null };
  await step("POST /v1/me/devices", { as: priya, body: { ...phone, app: "inspector", installationId: "x" }, expect: 422, note: "an app for staff" });
  await step("POST /v1/me/devices", { as: priya, body: { app: "customer" }, expect: 400, note: "half a phone" });
  await step("POST /v1/me/devices", { as: priya, body: phone, expect: 201, save: { phone: "id" } });
  await step("POST /v1/me/devices", { as: priya, body: { ...phone, appVersion: "1.3.0", pushToken: "ExponentPushToken[test]" }, expect: 200, note: "again, newer" });
  await step("POST /v1/me/devices", { as: ravi, body: { ...phone, app: "inspector", platform: "ios", name: "iPhone" }, expect: 201, note: "an inspector" });
  await step("GET /v1/me/devices", { as: priya, expect: 200 });
  await step("DELETE /v1/me/devices/{phone}", { as: asha, expect: 404 });
  await step("DELETE /v1/me/devices/{phone}", { as: priya, expect: 204 });
  await step("DELETE /v1/me/devices/{phone}", { as: priya, expect: 204, note: "again" });
  await step("POST /v1/me/devices", { as: priya, body: phone, expect: 410, note: "after removing it" });
  await step("GET /v1/me/devices", { as: priya, expect: 200, note: "removed" });

  await step("POST /v1/me/data-export", { as: priya, expect: 200, note: "one home" });
  await step("POST /v1/me/data-export", { as: asha, expect: 200, anyOrder: true, note: "a whole history" });
  await step("POST /v1/me/deletion-request", { as: priya, body: { reason: "Bought elsewhere" }, expect: 201, save: { del: "id" } });
  await step("POST /v1/me/deletion-request", { as: priya, body: {}, expect: 409, note: "a second one" });
  await step("POST /v1/me/deletion-request/cancel", { as: priya, expect: 200 });
  await step("POST /v1/me/deletion-request/cancel", { as: priya, note: "nothing to cancel" });
  await step("POST /v1/me/deletion-request", { as: priya, body: { reason: "Sure now" }, expect: 201, save: { del2: "id" }, note: "after a cancelled one" });
  await step("GET /v1/admin/privacy/requests", { as: security, expect: 200 });
  await step("GET /v1/admin/privacy/requests", { as: ops, expect: 403 });
  await step("GET /v1/admin/privacy/requests/{del2}", { as: security, expect: 200 });
  await step("GET /v1/admin/privacy/requests/{del2}", { as: ops, expect: 403 });
  await step("POST /v1/admin/privacy/requests/{del2}/complete", { as: security, expect: 200 });
  await step("POST /v1/admin/privacy/requests/{del2}/complete", { as: security, note: "a second time" });
  await step("GET /v1/me/properties", { as: priya, expect: 200, note: "after deletion" });
  await step("GET /v1/admin/properties/{ppid}", { as: ops, expect: 200, note: "of a deleted customer" });
  await step("GET /v1/admin/passport/entries", { as: qa, expect: 200, note: "after a deletion" });

  /* ---- Numbers, staff and the log at the end ---- */
  await new Promise((r) => setTimeout(r, 15_000)); // the monolith keeps these numbers for 15 seconds
  await step("GET /v1/admin/metrics", { as: ops, expect: 200, note: "at the end" });
  await step("GET /v1/admin/analytics?from=2020-01-01", { as: admin, expect: 200, anyOrder: true });
  await step("GET /v1/admin/analytics", { as: ravi, expect: 403 });
  await step("GET /v1/admin/integrations", { as: security, expect: 200 });
  await step("GET /v1/admin/integrations", { as: ops, note: "operations" });
  await step("GET /v1/admin/audit?entityId={job}", { as: security, expect: 200, note: "of one job" });
  await step("GET /v1/admin/audit?limit=5", { as: security, expect: 200, note: "the last five" });
  await step("GET /v1/admin/audit?limit=1000", { as: security, expect: 200, note: "the whole log" });
  await step("GET /v1/admin/audit", { as: asha, expect: 403 });
  await step("POST /v1/admin/audit/export", { as: security, body: { entityId: "{pid}" }, expect: 200 });
  await step("POST /v1/admin/audit/export", { as: ops, body: {}, expect: 403 });
  await step("GET /v1/admin/staff", { as: admin, note: "Keycloak not connected" });
  await step("GET /v1/admin/staff", { as: ops, expect: 403 });
  await step("POST /v1/admin/staff", { as: admin, body: { email: "new@example.test", firstName: "New", lastName: "Person", roles: ["qa"] }, note: "Keycloak not connected" });
  await step("POST /v1/admin/staff", { as: admin, body: {}, expect: 400, note: "empty" });
  await step("PUT /v1/admin/staff/abc/roles", { as: admin, body: { roles: ["qa"] }, note: "Keycloak not connected" });
  await step("PUT /v1/admin/staff/abc/enabled", { as: admin, body: { enabled: false }, note: "Keycloak not connected" });
  await step("POST /v1/admin/staff/abc/invite", { as: admin, note: "Keycloak not connected" });
}
