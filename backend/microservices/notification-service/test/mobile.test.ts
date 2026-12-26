import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Pool } from "pg";
import { MemoryDevices, PgDevices, type DeviceStore } from "../src/device-store.ts";
import type { Device } from "../src/domain/mobile.ts";
import { Router } from "../src/http.ts";
import { mobileConfig, mobileRoutes } from "../src/mobile.ts";

const ALICE = { "x-actor-id": "alice", "x-actor-role": "customer" }, RAVI = { "x-actor-id": "ravi", "x-actor-role": "inspector" };
const PHONE = { installationId: "install-0001", app: "customer", platform: "android", appVersion: "1.2.0", name: " Pixel 8 ", pushToken: "ExponentPushToken[abc]" };
let server: Server, base = "";

before(async () => {
  const router = new Router("secret");
  mobileRoutes(router, new MemoryDevices(), mobileConfig({ MOBILE_CUSTOMER_MIN_VERSION: "1.1.0", MOBILE_CUSTOMER_LATEST_VERSION: "1.3.0", MOBILE_CUSTOMER_ANDROID_URL: "https://play.example/app" }));
  server = createServer(router.listener);
  await new Promise<void>((up) => server.listen(0, up));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const call = async (method: string, path: string, headers: Record<string, string> = {}, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { ...headers, "content-type": "application/json" }, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
};

test("the app learns before sign-in whether it must be updated", async () => {
  const at = (version: string) => call("GET", `/v1/app-config?app=customer&platform=android&version=${version}`);
  assert.deepEqual((await at("1.0.9")).body, { app: "customer", platform: "android", minimumVersion: "1.1.0", latestVersion: "1.3.0", update: "REQUIRED", updateUrl: "https://play.example/app" });
  assert.equal((await at("1.2.0")).body.update, "AVAILABLE");
  assert.equal((await at("1.3.0")).headers.get("cache-control"), "public, max-age=300");
  assert.deepEqual((await call("GET", "/v1/app-config?app=other&version=1")).body.errors.map((e: { field: string }) => e.field), ["app", "platform", "version"]);
  assert.throws(() => mobileConfig({ MOBILE_INSPECTOR_MIN_VERSION: "2.0.0", MOBILE_INSPECTOR_LATEST_VERSION: "1.0.0" }), /below/);
});

test("a phone checks in, is listed for its owner only, and signs out once it is removed", async () => {
  assert.equal((await call("POST", "/v1/me/devices", {}, PHONE)).status, 401);
  assert.equal((await call("POST", "/v1/me/devices", ALICE, "{")).body.type.endsWith("/invalid-json"), true);
  assert.equal((await call("POST", "/v1/me/devices", ALICE, { ...PHONE, pushToken: undefined })).status, 400);
  assert.equal((await call("POST", "/v1/me/devices", RAVI, PHONE)).status, 422);
  const [first, second] = await Promise.all([call("POST", "/v1/me/devices", ALICE, PHONE), call("POST", "/v1/me/devices", ALICE, PHONE)]);
  assert.deepEqual([first.status, second.status].sort(), [200, 201], "one phone, however often it asks");
  assert.equal(first.body.name, "Pixel 8");
  assert.equal(first.body.notifications, true);
  assert.doesNotMatch(JSON.stringify(first.body), /ExponentPushToken|alice/);
  const id = first.body.id;
  assert.equal((await call("GET", "/v1/me/devices", ALICE)).body.length, 1);
  assert.deepEqual((await call("GET", "/v1/me/devices", RAVI)).body, []);
  assert.equal((await call("DELETE", `/v1/me/devices/${id}`, RAVI)).status, 404);
  // Somebody else signs in on this phone: its messages are theirs from now on.
  const MIRA = { ...ALICE, "x-actor-id": "mira" };
  assert.equal((await call("POST", "/v1/me/devices", MIRA, PHONE)).body.notifications, true);
  assert.equal((await call("GET", "/v1/me/devices", ALICE)).body[0].notifications, false);
  const gone = await call("DELETE", `/v1/me/devices/${id}`, ALICE);
  assert.equal(gone.status, 204);
  assert.equal(JSON.parse(Buffer.from(gone.headers.get("x-audit-detail") ?? "", "base64url").toString()).action, "Device removed");
  assert.equal((await call("DELETE", `/v1/me/devices/${id}`, ALICE)).headers.get("x-audit-detail"), null);
  assert.equal((await call("POST", "/v1/me/devices", ALICE, PHONE)).status, 410);
});

test("account deletion erases the devices, and only another service may ask", async () => {
  await call("POST", "/v1/me/devices", { ...ALICE, "x-actor-id": "bina" }, PHONE);
  const at = "/internal/privacy/customers/bina", token = { "x-internal-token": "secret" };
  assert.equal((await call("GET", at)).status, 403);
  assert.equal((await call("GET", at, token)).body.devices.length, 1);
  assert.equal((await call("POST", `${at}/erase`, token, { requestId: "x" })).status, 400);
  assert.deepEqual((await call("POST", `${at}/erase`, token, { requestId: "DEL-ABCDEF12" })).body, { devicesErased: 1 });
  assert.deepEqual((await call("POST", `${at}/erase`, token, { requestId: "DEL-ABCDEF12" })).body, { devicesErased: 0 });
  assert.deepEqual((await call("GET", "/v1/me/devices", { "x-actor-id": "bina", "x-actor-role": "customer" })).body, []);
});

const url = process.env.DATABASE_URL;
test("the database keeps devices as the memory store does", { skip: url ? false : "DATABASE_URL not set" }, async () => {
  const pool = new Pool({ connectionString: url });
  const pg = new PgDevices(pool);
  await pg.prepare(1);
  await pg.prepare(1);
  await pool.query("delete from devices");
  for (const store of [new MemoryDevices(), pg] as DeviceStore[]) {
    const device = { id: "DEV-1", userId: "u", installationId: "install-0001", app: "customer", name: "Pixel" } as Device;
    assert.equal(await store.save(device, 0), true);
    assert.equal(await store.save(device, 0), false);
    assert.equal(await store.save({ ...device, id: "DEV-2" }, 0), false, "the same phone twice");
    assert.equal(await store.save({ ...device, name: "New" }, 1), true);
    assert.equal(await store.save({ ...device, name: "Late" }, 1), false);
    assert.equal((await store.find("u", "install-0001", "customer"))?.data.name, "New");
    assert.equal((await store.ofUser("u")).length, 1);
    assert.equal((await store.get("DEV-1"))?.version, 2);
  }
  await pool.end();
});
