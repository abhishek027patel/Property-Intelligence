import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server as HttpServer } from "node:http";
import { createApp, memoryStores } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { DESIGN_IMAGE_CONSENT } from "../src/domain/design-images.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import type { OpsJob } from "../src/domain/operations.ts";
import { ClamAvScanner, NoScanner, type MalwareScanner } from "../src/platform/malware.ts";

process.env.NODE_ENV = "test";
const dir = mkdtempSync(join(tmpdir(), "pi-uploads-"));
const config: Config = {
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header", oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null }, corsOrigins: [], seedSampleData: false,
  llm: { provider: null, apiKey: null, model: null, baseUrl: null }, objectStorage: { provider: "local", localDir: dir, publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null }, paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null }, customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } }, studio: { enabled: true },
};

/** Speaks clamd's INSTREAM: reads the pieces, then finds "EVIL", or does not answer for "SLOW". */
let clamd: Server;
function fakeClamd(socket: Socket) {
  let got = Buffer.alloc(0);
  socket.on("error", () => undefined);
  socket.on("data", (d) => {
    got = Buffer.concat([got, d]);
    if (got.subarray(0, 10).toString() !== "zINSTREAM\0") return;
    const file: Buffer[] = [];
    for (let at = 10; at + 4 <= got.length; ) {
      const n = got.readUInt32BE(at);
      if (n === 0) { const all = Buffer.concat(file); if (!all.includes("SLOW")) socket.end(all.includes("EVIL") ? "stream: Test.Evil-1 FOUND\0" : "stream: OK\0"); return; }
      if (at + 4 + n > got.length) return;
      file.push(got.subarray(at + 4, at + 4 + n)); at += 4 + n;
    }
  });
}
const servers: HttpServer[] = [], stores = memoryStores();
let base = "", unset = "", scanner: MalwareScanner;
async function start(s: MalwareScanner, with_ = stores) {
  const server = createApp(config, with_, { ...createIntegrations(config), scanner: s }).app.listen(0);
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}
before(async () => {
  clamd = createServer(fakeClamd).listen(0, "127.0.0.1");
  await new Promise((r) => clamd.once("listening", r));
  scanner = new ClamAvScanner({ host: "127.0.0.1", port: (clamd.address() as AddressInfo).port, timeoutMs: 400 });
  base = await start(scanner); unset = await start(new NoScanner("not-configured"));
});
after(() => { servers.forEach((s) => s.close()); clamd.close(); });

async function call(method: string, path: string, actor: string, body?: unknown, o: { at?: string; type?: string; role?: string } = {}) {
  const raw = body instanceof Uint8Array, res = await fetch((o.at ?? base) + path, { method, headers: { "content-type": o.type ?? "application/json", "x-actor-role": o.role ?? "customer", "x-actor-id": actor, "idempotency-key": randomUUID() }, body: body === undefined ? undefined : raw ? Buffer.from(body) : JSON.stringify(body) });
  const bytes = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, bytes, body: (res.headers.get("content-type") ?? "").includes("json") ? JSON.parse(bytes.toString()) : null };
}
const files = (sub: string) => (existsSync(join(dir, sub)) ? readdirSync(join(dir, sub), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length : 0);
/** The smallest JPEG shape there is, with a place and a mark inside its notes. */
const photo = (dots: string, note = "GPS 22.7N") => { const seg = (m: number, b: Buffer) => Buffer.concat([Buffer.from([0xff, m, (b.length + 2) >> 8, (b.length + 2) & 255]), b]); return Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe1, Buffer.from(`Exif\0\0${note}`)), seg(0xc0, Buffer.from([8, 0, 40, 0, 60, 1, 1, 0x11, 0])), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from(dots), Buffer.from([0xff, 0xd9])]); };
const query = (purpose = "ROOM", consent: string = DESIGN_IMAGE_CONSENT.version) => `?purpose=${purpose}&consent=${consent}`;
const design = async (owner: string) => `/v1/designs/${(await call("POST", "/v1/designs", owner, { title: "Test", template: "room" })).body.design.id}`;

test("the scanner: clean, found, and no answer is never clean", async () => {
  assert.deepEqual(await scanner.scan(Buffer.alloc(200_000, 1)), { clean: true });
  assert.deepEqual(await scanner.scan(Buffer.from("EVIL")), { clean: false, found: "Test.Evil-1" });
  await assert.rejects(scanner.scan(Buffer.from("SLOW")), /did not answer/);
  // Piece by piece, as a video is sent; an answer before the end does not leave the sender waiting.
  async function* video(last: string) { for (let i = 0; i < 40; i++) yield Buffer.alloc(300_000, 1); yield Buffer.from(last); }
  assert.deepEqual(await scanner.scan(video("end")), { clean: true });
  assert.deepEqual(await scanner.scan(video("EVIL")), { clean: false, found: "Test.Evil-1" });
  const full = createServer((s) => { s.on("error", () => undefined); s.once("data", () => s.end("INSTREAM size limit exceeded. ERROR\0")); }).listen(0, "127.0.0.1");
  await new Promise((r) => full.once("listening", r));
  await assert.rejects(new ClamAvScanner({ host: "127.0.0.1", port: (full.address() as AddressInfo).port, timeoutMs: 2000 }).scan(video("end")), /did not answer/, "over ClamAV's size limit is not clean");
  full.close();
  await assert.rejects(new ClamAvScanner({ host: "127.0.0.1", port: 1 }).scan(Buffer.from("x")), /did not answer/);
});

test("a photo is kept only after agreement, cleaned, and only for its owner", async () => {
  const at = await design("ph-1"), jpeg = { type: "image/jpeg" };
  const list = await call("GET", `${at}/images`, "ph-1");
  assert.deepEqual([list.body.available, list.body.images, list.body.consent.version], [true, [], DESIGN_IMAGE_CONSENT.version]);
  assert.equal((await call("POST", `${at}/images${query("ROOM", "older-words")}`, "ph-1", photo("a"), jpeg)).status, 422);
  assert.equal((await call("POST", `${at}/images${query()}`, "someone-else", photo("a"), jpeg)).status, 404);
  const added = await call("POST", `${at}/images${query()}`, "ph-1", photo("a"), jpeg);
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.deepEqual(Object.keys(added.body).sort(), ["bytes", "createdAt", "height", "id", "purpose", "width"]);
  const got = await call("GET", `${at}/images/${added.body.id}/content`, "ph-1");
  assert.deepEqual([got.status, got.headers.get("content-type"), got.headers.get("cache-control")], [200, "image/jpeg", "private, no-store"]);
  assert.ok(!got.bytes.includes("GPS") && got.bytes.length === added.body.bytes);
  assert.equal((await call("GET", `${at}/images/${added.body.id}/content`, "someone-else")).status, 404);
  assert.equal((await call("POST", `${at}/images${query()}`, "ph-1", photo("a", "another note"), jpeg)).status, 200, "the same photo is kept once");
  assert.equal((await call("GET", `${at}/images`, "ph-1")).body.images.length, 1);
  // Neither the photo's words nor its storage name reach events or the audit trail.
  assert.doesNotMatch(JSON.stringify([await stores.audit.query({ limit: 500 }), await stores.outbox.pending(500)]), /(?<!v1\/)designs\/DES|GPS|another note/);
});

test("a photo with a virus, one that is not a picture, or one too large is refused and leaves nothing behind", async () => {
  const at = await design("ph-2"), sub = at.replace("/v1/", ""), post = (b: Buffer, type = "image/jpeg", where = base) => call("POST", `${at}/images${query()}`, "ph-2", b, { type, at: where });
  assert.equal((await post(photo("EVIL"))).status, 422);
  assert.equal((await post(photo("a", "EVIL"))).status, 422, "the file is scanned as it came");
  assert.equal((await post(Buffer.from("<script>"))).status, 422);
  assert.equal((await post(photo("a"), "text/html")).status, 422);
  assert.equal((await post(Buffer.from(JSON.stringify([1, 2, 3])), "application/json")).status, 422, "a list is not a file");
  assert.equal((await post(Buffer.alloc(0))).status, 422);
  // Without an announced size, reading still stops at the limit.
  const endless = await fetch(`${base}${at}/images${query()}`, { method: "POST", headers: { "content-type": "image/jpeg", "x-actor-role": "customer", "x-actor-id": "ph-2", "idempotency-key": randomUUID() }, duplex: "half", body: new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(1_000_000)); } }) } as RequestInit).then((r) => r.status, (e: Error) => `connection closed: ${e.message}`);
  assert.ok(endless === 413 || String(endless).startsWith("connection closed"), String(endless));
  assert.equal((await post(photo("SLOW"))).status, 503);
  assert.equal((await post(Buffer.alloc(10_000_001, 1))).status, 413);
  assert.equal((await post(photo("a"), "image/jpeg", unset)).status, 503, "no scanner, no photos");
  assert.equal((await call("GET", `${at}/images`, "ph-2", undefined, { at: unset })).body.available, false);
  assert.equal(files(sub), 0);
  assert.equal((await stores.designImages.find({ ownerId: "ph-2" })).length, 0);
});

test("deleting a photo, a design or the account deletes the files", async () => {
  const at = await design("ph-3"), sub = at.replace("/v1/", ""), add = async (d: string) => (await call("POST", `${at}/images${query()}`, "ph-3", photo(d), { type: "image/jpeg" })).body.id as string;
  const first = await add("one"); await add("two");
  assert.equal(files(sub), 2);
  assert.equal((await call("DELETE", `${at}/images/${first}`, "ph-3")).status, 204);
  assert.equal((await call("GET", `${at}/images/${first}/content`, "ph-3")).status, 404);
  assert.equal(files(sub), 1);
  assert.equal((await call("DELETE", at, "ph-3")).status, 204);
  assert.equal(files(sub), 0);
  assert.ok((await stores.designImages.find({ ownerId: "ph-3" })).every((i) => i.data.state === "DELETED" && i.data.objectKey === "" && i.data.sha256 === ""));

  const other = await design("ph-4"), place = other.replace("/v1/", "");
  await call("POST", `${other}/images${query("STYLE")}`, "ph-4", photo("three"), { type: "image/jpeg" });
  const exported = await call("POST", "/v1/me/data-export", "ph-4", {});
  assert.equal(exported.body.designPhotos.length, 1);
  const rid = (await call("POST", "/v1/me/deletion-request", "ph-4", { reason: "" })).body.id;
  const staff = { role: "security_admin" }, plan = await call("GET", `/v1/admin/privacy/requests/${rid}`, "sec", undefined, staff);
  assert.match(JSON.stringify(plan.body), /and 1 photo\b/);
  assert.equal((await call("POST", `/v1/admin/privacy/requests/${rid}/complete`, "sec", undefined, staff)).status, 200);
  assert.equal(files(place), 0);
  assert.equal((await stores.designImages.find({ ownerId: "ph-4" })).length, 0);
});

test("documents: the real kind and the virus check decide, and a file cannot be swapped after it was checked", async () => {
  const property = (await call("POST", "/v1/properties", "doc-1", { sourceMode: "address", source: "Flat 1, Test Tower, Indore", propertyType: "Apartment", intent: "Considering purchase", city: "Indore", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } })).body;
  assert.ok(property.id, JSON.stringify(property));
  const send = async (bytes: Buffer) => {
    const slot = await call("POST", `/v1/properties/${property.id}/documents/uploads`, "doc-1", { type: "Sale deed", fileName: "deed.pdf", contentType: "application/pdf", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }), u = new URL(slot.body.uploadUrl);
    const put = (b: Buffer) => fetch(base + u.pathname + u.search, { method: "PUT", headers: { "content-type": "application/pdf" }, body: new Uint8Array(b) });
    assert.equal((await put(bytes)).status, 201);
    return { id: slot.body.documentId as string, put, complete: () => call("POST", `/v1/documents/${slot.body.documentId}/complete`, "doc-1") };
  };
  assert.equal((await (await send(Buffer.from("MZ a program named deed.pdf"))).complete()).status, 422);
  assert.equal((await (await send(Buffer.from("%PDF-1.4 EVIL"))).complete()).status, 422);
  assert.equal(files(`properties/${property.id}`), 0, "refused files are deleted");
  const slow = await send(Buffer.from("%PDF-1.4 SLOW"));
  assert.equal((await slow.complete()).status, 503);
  assert.equal(files(`properties/${property.id}`), 1, "waits, so it can be tried again");
  const good = await send(Buffer.from("%PDF-1.4 deed"));
  assert.equal((await good.complete()).status, 200);
  await good.put(Buffer.from("%PDF-1.4 fake"));
  assert.equal((await call("GET", `/v1/documents/${good.id}/content`, "doc-1")).bytes.toString(), "%PDF-1.4 deed");
});

test("a body over the limit says so, for ordinary requests too", async () => {
  assert.equal((await call("POST", "/v1/designs", "big", { title: "x".repeat(600_000) })).status, 413);
});

const JOB = "JOB-9001";
const evidence = async (file: Buffer, o: { type?: string; parts?: boolean; at?: string } = {}) => {
  if (!(await stores.opsJobs.get(JOB))) await stores.opsJobs.save(JOB, { id: JOB, inspectorId: "INS-03", status: "IN_PROGRESS" } as unknown as OpsJob, 0);
  const as = { role: "operations", ...(o.at ? { at: o.at } : {}) }, type = o.type ?? "image/jpeg";
  const slot = await call("POST", "/v1/evidence/uploads", "ops", { jobId: JOB, checklistItemId: "STR-01", fileName: "x", contentType: type, sizeBytes: file.length, sha256: createHash("sha256").update(file).digest("hex"), ...(o.parts ? { resumable: true } : {}) }, as);
  assert.equal(slot.status, 201, JSON.stringify(slot.body));
  const at = `/v1/evidence/${slot.body.evidenceId}`;
  const link = o.parts ? await call("POST", `${at}/parts/1`, "ops", undefined, as) : slot;
  const put = async (b: Buffer) => { const u = new URL(link.body.uploadUrl); return (await fetch(base + u.pathname + u.search, { method: "PUT", headers: { "content-type": o.parts ? link.body.contentType : type }, body: new Uint8Array(b) })).status; };
  assert.equal(await put(file), 201);
  return { at, put, done: () => call("POST", `${at}/complete`, "ops", undefined, as), get: (p = "") => call("GET", at + p, "ops", undefined, as) };
};
const video = (mark: string) => Buffer.concat([Buffer.from("\0\0\0\x18ftypisom\0\0\0\0", "latin1"), Buffer.alloc(1000, 2), Buffer.from(mark)]);

test("inspectors' files: a virus or a wrong kind is refused for good, and the file is deleted", async () => {
  const was = files("jobs");
  for (const parts of [false, true]) {
    const bad = await evidence(video("EVIL"), { type: "video/mp4", parts }), first = await bad.done();
    assert.equal(first.status, 422);
    assert.match(first.body.type, /file-refused/);
    assert.equal((await bad.done()).status, 422, "asking again gives the same answer");
    assert.equal((await bad.get()).body.status, "REFUSED");
    assert.equal((await bad.get("/content")).status, 404);
    if (parts) { const p = await bad.get("/parts"); assert.deepEqual([p.body.status, p.body.missing], ["REFUSED", []]); assert.match(p.body.refusal, /virus/); }
  }
  assert.equal((await (await evidence(Buffer.from("MZ a program"))).done()).status, 422);
  assert.equal((await (await evidence(video("ok"))).done()).status, 422, "a video is not a photo");
  assert.equal(files("jobs"), was, "nothing is left");
});

test("inspectors' files: accepted ones stay byte for byte, by their real kind, and cannot be replaced afterwards", async () => {
  const file = photo("dots"), ok = await evidence(file, { type: "image/heic" }), done = await ok.done();
  assert.deepEqual([done.status, done.body.contentType], [200, "image/jpeg"]);
  await ok.put(Buffer.alloc(file.length, 9)); // the link still works for some minutes
  assert.deepEqual((await ok.get("/content")).bytes, file, "the place and time are evidence, so they stay");
});

test("inspectors' files: when the check does not answer, the video waits and is not sent again", async () => {
  const file = video("SLOW"), v = await evidence(file, { type: "video/mp4", parts: true });
  const first = await v.done();
  assert.equal(first.status, 503);
  assert.equal((await v.get()).body.status, "UPLOAD_PENDING");
  assert.equal((await v.get("/content")).status, 404, "nobody opens an unchecked file");
  assert.deepEqual((await v.get("/parts")).body.missing, [], "nothing to send again");
  assert.equal((await v.done()).status, 503);
  const id = v.at.split("/").pop()!, row = (await stores.evidence.get(id))!;
  // As if the server had stopped between joining the parts and recording it.
  const rest = { ...row.data }; delete rest.joined;
  await stores.evidence.save(id, rest, row.version);
  const again = await call("POST", `${v.at}/complete`, "ops", undefined, { role: "operations", at: unset });
  assert.deepEqual([again.status, again.body.status], [200, "STORED"]);
  assert.deepEqual((await v.get("/content")).bytes, file);
});
