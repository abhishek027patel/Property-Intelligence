import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, memoryStores } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { createIntegrations } from "../src/platform/integrations.ts";

process.env.NODE_ENV = "test";
const dir = mkdtempSync(join(tmpdir(), "pi-renders-")), TOKEN = "t".repeat(40);
const config = (render: { token: string | null; perDay: number }): Config => ({
  port: 0, storage: "memory", databaseUrl: null, authMode: "dev-header", oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null }, corsOrigins: [], seedSampleData: false,
  llm: { provider: null, apiKey: null, model: null, baseUrl: null }, objectStorage: { provider: "local", localDir: dir, publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null }, paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null }, customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } }, studio: { enabled: true, render },
});
const stores = memoryStores(), servers: Server[] = [];
let base = "", without = "";
async function start(render: { token: string | null; perDay: number }) {
  const c = config(render), server = createApp(c, stores, createIntegrations(c)).app.listen(0);
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}
before(async () => { base = await start({ token: TOKEN, perDay: 3 }); without = await start({ token: null, perDay: 3 }); });
after(() => servers.forEach((s) => s.close()));

async function call(method: string, path: string, who: string, body?: unknown, at = base) {
  const res = await fetch(at + path, { method, headers: { "content-type": "application/json", "x-actor-role": "customer", "x-actor-id": who, "idempotency-key": randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
  const bytes = Buffer.from(await res.arrayBuffer());
  return { status: res.status, bytes, body: (res.headers.get("content-type") ?? "").includes("json") ? JSON.parse(bytes.toString()) : null };
}
async function worker(method: string, path: string, body?: Uint8Array, token = TOKEN) {
  const res = await fetch(`${base}/v1/render-jobs/${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "image/jpeg" } : {}) }, body: body && Buffer.from(body) });
  const text = await res.text();
  return { status: res.status, body: text && text.startsWith("{") ? JSON.parse(text) : null };
}
const seg = (m: number, b: Buffer) => Buffer.concat([Buffer.from([0xff, m, (b.length + 2) >> 8, (b.length + 2) & 255]), b]);
const picture = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xc0, Buffer.from([8, 0, 40, 0, 60, 1, 1, 0x11, 0])), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from("dots"), Buffer.from([0xff, 0xd9])]);
const files = () => (existsSync(join(dir, "designs")) ? readdirSync(join(dir, "designs"), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length : 0);
const design = async (who: string) => `/v1/designs/${(await call("POST", "/v1/designs", who, { title: "Asha's flat", template: "2bhk" })).body.design.id}`;
const night = { version: 1, roomId: null, time: "NIGHT" };

test("asked, made and opened; the same view is never made twice", async () => {
  const at = await design("asha"), room = (await call("GET", at, "asha")).body.version.data.rooms[0].id;
  const asked = await call("POST", `${at}/renders`, "asha", { version: 1, roomId: room, time: "DAY", camera: { eye: [1, 1.5, 1], at: [2, 1.4, 2], fov: 56 } });
  assert.deepEqual([asked.status, asked.body.state], [201, "QUEUED"]);
  const twice = await call("POST", `${at}/renders`, "asha", { version: 1, roomId: room, time: "DAY", camera: { eye: [1.01, 1.5, 1], at: [2.01, 1.4, 2], fov: 56.2 } });
  assert.deepEqual([twice.status, twice.body.id], [200, asked.body.id]);

  const job = (await worker("POST", "claim")).body;
  assert.equal(job.id, asked.body.id);
  assert.doesNotMatch(JSON.stringify(job), /asha|flat|DES-|ownerId/i, "the worker is not told whose home it is");
  assert.equal(job.data.rooms[0].name, "");
  assert.equal((await worker("POST", "claim")).status, 204, "one job, one worker");
  assert.equal((await call("GET", `${at}/renders/${job.id}/content`, "asha")).status, 404, "not ready");
  assert.equal((await worker("PUT", `${job.id}/image?lease=${randomUUID()}`, picture)).status, 409, "someone else's job");
  assert.equal((await worker("PUT", `${job.id}/image?lease=${job.lease}`, Buffer.from("not a picture"))).status, 422);
  assert.equal((await worker("PUT", `${job.id}/image?lease=${job.lease}`, picture)).status, 204);

  const list = (await call("GET", `${at}/renders`, "asha")).body;
  assert.deepEqual([list.images[0].state, list.left, list.label], ["READY", 2, "Conceptual image"]);
  assert.deepEqual((await call("GET", `${at}/renders/${job.id}/content`, "asha")).bytes, picture);
  assert.equal((await call("GET", `${at}/renders/${job.id}/content`, "ravi")).status, 404);
  // A change and back again: the first image still fits.
  await call("POST", `${at}/versions`, "asha", { baseVersion: 1, patch: [{ op: "setNorth", side: "N" }] });
  await call("POST", `${at}/versions`, "asha", { baseVersion: 2, patch: [{ op: "setNorth", side: null }] });
  assert.equal((await call("POST", `${at}/renders`, "asha", { version: 3, roomId: room, time: "DAY", camera: { eye: [1, 1.5, 1], at: [2, 1.4, 2], fov: 56 } })).body.id, job.id);
  assert.equal((await call("POST", `${at}/renders`, "asha", { version: 2, roomId: room, time: "DAY", camera: { eye: [1, 1.5, 1], at: [2, 1.4, 2], fov: 56 } })).status, 201, "north moves the sun");
});

test("a failed image costs nothing, and the daily limit holds even for many at once", async () => {
  const at = await design("ravi");
  assert.equal((await call("POST", `${at}/renders`, "ravi", night)).status, 201);
  for (const again of [true, false]) {
    let job; do { job = (await worker("POST", "claim")).body; } while (job && job.view.time !== "NIGHT");
    assert.equal((await worker("POST", `${job.id}/failed?lease=${job.lease}`)).status, 204);
    assert.equal((await call("GET", `${at}/renders`, "ravi")).body.images[0].state, again ? "QUEUED" : "FAILED");
  }
  assert.equal((await call("GET", `${at}/renders`, "ravi")).body.left, 3);
  const eye = (x: number) => ({ version: 1, roomId: null, time: "DAY", camera: { eye: [x, 9, 9], at: [2, 0, 2], fov: 45 } });
  const all = await Promise.all([1, 2, 3, 4, 5, 6].map((x) => call("POST", `${at}/renders`, "ravi", eye(x))));
  assert.ok(all.filter((r) => r.status === 201).length <= 3);
  assert.ok(all.every((r) => r.status === 201 || r.status === 429));
  const full = await call("POST", `${at}/renders`, "ravi", eye(8));
  if (all.filter((r) => r.status === 201).length === 3) assert.match(full.body.type, /daily-limit/);
});

test("deleted while it is being made: the image does not outlive the design", async () => {
  const at = await design("meera"), was = files();
  await call("POST", `${at}/renders`, "meera", { version: 1, roomId: null, time: "EVENING" });
  let job; do { job = (await worker("POST", "claim")).body; } while (job.view.time !== "EVENING");
  assert.equal((await call("DELETE", at, "meera")).status, 204);
  assert.equal((await worker("PUT", `${job.id}/image?lease=${job.lease}`, picture)).status, 409);
  assert.equal(files(), was);
  assert.deepEqual([(await stores.designRenders.get(job.id))!.data.state, (await stores.designRenders.get(job.id))!.data.key], ["DELETED", ""]);
});

test("the owner can delete an image, and it is in the data export", async () => {
  const at = await design("dev"), was = files();
  const { body } = await call("POST", `${at}/renders`, "dev", { version: 1, roomId: null, roof: true, time: "DAY" });
  let job; do { job = (await worker("POST", "claim")).body; } while (job.id !== body.id);
  await worker("PUT", `${job.id}/image?lease=${job.lease}`, picture);
  assert.equal(files(), was + 1);
  assert.equal((await call("POST", "/v1/me/data-export", "dev")).body.designImagesMade[0].id, body.id);
  assert.equal((await call("DELETE", `${at}/renders/${body.id}`, "dev")).status, 204);
  assert.equal(files(), was);
  assert.equal((await call("GET", `${at}/renders`, "dev")).body.images.length, 0);
});

test("without a worker nothing is promised, and only the worker gets jobs", async () => {
  const at = await design("zoya");
  assert.equal((await call("GET", `${at}/renders`, "zoya", undefined, without)).body.available, false);
  assert.equal((await call("POST", `${at}/renders`, "zoya", night, without)).status, 503);
  assert.equal((await fetch(`${without}/v1/render-jobs/claim`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}` } })).status, 404);
  assert.equal((await worker("POST", "claim", undefined, "x".repeat(40))).status, 401);
  assert.equal((await call("POST", "/v1/render-jobs/claim", "zoya")).status, 401);
  assert.equal((await call("POST", `${at}/renders`, "zoya", { version: 9, roomId: null, time: "DAY" })).status, 404);
  assert.equal((await call("POST", `${at}/renders`, "zoya", { version: 1, roomId: "nope", time: "DAY" })).status, 422);
  assert.equal((await call("POST", `${at}/renders`, "ravi", night)).status, 404);
});
