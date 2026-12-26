import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, memoryStores, seedSampleData } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import { UPLOAD_PART_BYTES } from "../src/domain/mobile.ts";

process.env.NODE_ENV = "test";

const config: Config = {
  port: 0,
  storage: "memory",
  databaseUrl: null,
  authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: ["http://localhost:3002"],
  seedSampleData: true,
  llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-objects-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null },
  paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
  mobile: {
    inspector: { minimumVersion: "1.2.0", latestVersion: "1.4.0", androidUrl: "https://play.example/inspector", iosUrl: null },
    customer: { minimumVersion: "0.0.0", latestVersion: "0.0.0", androidUrl: null, iosUrl: null },
  },
};
let server: Server;
let base = "";
const stores = memoryStores();
const integrations = createIntegrations(config);
before(async () => {
  await seedSampleData(stores);
  server = createApp(config, stores, integrations).app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
});

async function call(method: string, path: string, role: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": `test-${role}`, "idempotency-key": randomUUID(), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

test("app versions: before sign-in, below the minimum must update, the store link per platform", async () => {
  const required = await fetch(`${base}/v1/app-config?app=inspector&platform=android&version=1.1.9`);
  assert.equal(required.status, 200);
  assert.match(required.headers.get("cache-control") ?? "", /max-age=300/);
  const body = (await required.json()) as { update: string; updateUrl: string | null };
  assert.equal(body.update, "REQUIRED");
  assert.equal(body.updateUrl, "https://play.example/inspector");
  const update = async (q: string) => ((await (await fetch(`${base}/v1/app-config?${q}`)).json()) as { update: string | null }).update;
  assert.equal(await update("app=inspector&platform=ios&version=1.3.0"), "AVAILABLE");
  assert.equal(await update("app=inspector&platform=android"), null);
  assert.equal((await fetch(`${base}/v1/app-config?app=other&platform=android`)).status, 400);
});

test("devices: check in, list without tokens, remove; a removed device must sign in again", async () => {
  const device = { installationId: "inst-0001-aaaa", app: "inspector", platform: "android", appVersion: "1.4.0", name: "Pixel 8", pushToken: "ExponentPushToken[secret-token-1]" };
  const me = { "x-actor-id": "INS-03" };
  const first = await call("POST", "/v1/me/devices", "inspector", device, me);
  assert.equal(first.status, 201);
  assert.equal(first.body.notifications, true);
  assert.equal(JSON.stringify(first.body).includes("secret-token-1"), false, "tokens are never returned");
  const again = await call("POST", "/v1/me/devices", "inspector", { ...device, appVersion: "1.4.1", pushToken: null }, me);
  assert.equal(again.status, 200, "the same installation is updated, not added");
  assert.equal(again.body.id, first.body.id);
  assert.equal(again.body.notifications, false);
  assert.equal((await call("POST", "/v1/me/devices", "customer", { ...device, installationId: "inst-0002-bbbb" })).status, 422, "the inspector app is for staff");
  assert.equal((await call("POST", "/v1/me/devices", "inspector", { ...device, appVersion: "1.4" }, me)).status, 422);

  const list = await call("GET", "/v1/me/devices", "inspector", undefined, me);
  assert.deepEqual(list.body.map((d: { id: string }) => d.id), [first.body.id]);
  assert.equal((await call("GET", "/v1/me/devices", "inspector", undefined, { "x-actor-id": "INS-01" })).body.length, 0, "only your own devices");
  assert.equal((await call("DELETE", `/v1/me/devices/${first.body.id}`, "inspector", undefined, { "x-actor-id": "INS-01" })).status, 404);

  // Somebody else signs in on this phone: its messages are theirs from now on, not both's.
  await call("POST", "/v1/me/devices", "inspector", device, me);
  assert.equal((await call("POST", "/v1/me/devices", "inspector", device, { "x-actor-id": "INS-02" })).body.notifications, true);
  assert.equal((await call("GET", "/v1/me/devices", "inspector", undefined, me)).body[0].notifications, false);

  assert.equal((await call("DELETE", `/v1/me/devices/${first.body.id}`, "inspector", undefined, me)).status, 204);
  const removed = await call("POST", "/v1/me/devices", "inspector", device, me);
  assert.equal(removed.status, 410);
  assert.equal(removed.body.code ?? removed.body.type?.split("/").pop(), "device-removed");
  assert.equal((await call("GET", "/v1/me/devices", "inspector", undefined, me)).body[0].status, "REMOVED");
});

test("customers' devices are in their data export", async () => {
  const who = { "x-actor-id": "cust-mobile-1" };
  await call("POST", "/v1/me/devices", "customer", { installationId: "inst-cust-0001", app: "customer", platform: "ios", appVersion: "1.0.0", name: "iPhone", pushToken: "apns-token-123456" }, who);
  const exported = await call("POST", "/v1/me/data-export", "customer", undefined, who);
  assert.equal(exported.status, 200);
  assert.equal(exported.body.devices.length, 1);
  assert.equal(JSON.stringify(exported.body).includes("apns-token-123456"), false);
});

test("resumable evidence upload: parts, resume after a break, join, integrity check", async () => {
  const bytes = Buffer.concat([Buffer.alloc(UPLOAD_PART_BYTES, 1), Buffer.from("the last part")]);
  bytes.write("ftypisom", 4, "latin1"); // an MP4 by its first bytes
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const declared = { jobId: "JOB-2042", checklistItemId: "STR-01", fileName: "walkthrough.mp4", contentType: "video/mp4", sizeBytes: bytes.length, sha256 };
  assert.equal((await call("POST", "/v1/evidence/uploads", "operations", { ...declared, sizeBytes: 30 * 1024 * 1024 })).status, 422, "over 25 MB needs a resumable upload");
  const slot = await call("POST", "/v1/evidence/uploads", "operations", { ...declared, resumable: true });
  assert.equal(slot.status, 201);
  assert.equal(slot.body.uploadUrl, null);
  assert.deepEqual(slot.body.parts, { partSize: UPLOAD_PART_BYTES, partCount: 2 });
  const id = slot.body.evidenceId as string;

  const put = async (n: number, body: Buffer) => {
    const link = await call("POST", `/v1/evidence/${id}/parts/${n}`, "operations");
    assert.equal(link.status, 201);
    const url = new URL(link.body.uploadUrl);
    return fetch(`${base}${url.pathname}${url.search}`, { method: "PUT", headers: { "content-type": link.body.contentType }, body });
  };
  assert.equal((await call("POST", `/v1/evidence/${id}/parts/3`, "operations")).status, 422, "no part 3");
  const p2 = await put(2, bytes.subarray(UPLOAD_PART_BYTES));
  assert.equal(p2.status, 201);

  // The connection broke: the app asks what is missing and sends only that.
  const status = await call("GET", `/v1/evidence/${id}/parts`, "operations");
  assert.deepEqual(status.body.missing, [1]);
  const early = await call("POST", `/v1/evidence/${id}/complete`, "operations");
  assert.equal(early.status, 409);
  assert.match(early.body.detail, /part\(s\) 1/);
  assert.equal((await put(1, bytes.subarray(0, UPLOAD_PART_BYTES))).status, 201);

  const done = await call("POST", `/v1/evidence/${id}/complete`, "operations");
  assert.equal(done.status, 200);
  assert.equal(done.body.status, "STORED");
  const file = await fetch(`${base}/v1/evidence/${id}/content`, { headers: { "x-actor-role": "operations" } });
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
  assert.deepEqual((await call("GET", `/v1/evidence/${id}/parts`, "operations")).body.missing, []);
  assert.equal((await call("POST", `/v1/evidence/${id}/parts/1`, "operations")).status, 409, "already stored");
});
