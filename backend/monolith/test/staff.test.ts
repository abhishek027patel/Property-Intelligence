import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createApp, memoryStores } from "../src/app.ts";
import { createIntegrations } from "../src/platform/integrations.ts";
import { KeycloakStaffDirectory, MemoryStaffDirectory } from "../src/platform/staff-directory.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "../src/config.ts";

const config: Config = {
  port: 0,
  storage: "memory",
  databaseUrl: null,
  authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [],
  seedSampleData: false,
  llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-staff-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null },
  paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
};

async function serve(directory?: MemoryStaffDirectory) {
  const integrations = createIntegrations(config);
  const built = createApp(config, memoryStores(), { ...integrations, ...(directory ? { staff: directory } : {}) });
  const server = built.app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, role: string, actorId: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { "x-actor-id": actorId, "x-actor-role": role, "x-actor-name": actorId, "content-type": "application/json", "idempotency-key": randomUUID() },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> & { detail?: string } };
  };
  return { call, close: () => server.close() };
}

test("Admin · Staff: invite, change roles, disable, and nobody locks the platform out", async () => {
  const directory = new MemoryStaffDirectory([
    { id: "adm-1", email: "admin@example.test", firstName: "Admin", lastName: "One", roles: ["platform_admin"], enabled: true, invitePending: false, createdAt: null },
  ]);
  const { call, close } = await serve(directory);
  try {
    assert.equal((await call("GET", "/v1/admin/staff", "operations", "ops-1")).status, 403);
    const invite = await call("POST", "/v1/admin/staff", "platform_admin", "adm-1", { email: " Asha@Example.test ", firstName: "Asha", lastName: "K", roles: ["qa"] });
    assert.equal(invite.status, 201, JSON.stringify(invite.body));
    const asha = (invite.body.account as { id: string; email: string }).id;
    assert.equal((invite.body.account as { email: string }).email, "asha@example.test");
    assert.equal(invite.body.emailSent, false);
    const again = await call("POST", "/v1/admin/staff", "platform_admin", "adm-1", { email: "asha@example.test", firstName: "Asha", roles: ["admin"] });
    assert.deepEqual([again.status, again.body.detail], [422, "This email already has a staff account."]);

    assert.equal((await call("PUT", `/v1/admin/staff/${asha}/roles`, "platform_admin", "adm-1", { roles: ["qa", "operations"] })).status, 200);
    const self = await call("PUT", "/v1/admin/staff/adm-1/roles", "platform_admin", "adm-1", { roles: ["operations"] });
    assert.deepEqual([self.status, self.body.detail], [409, "You cannot remove your own platform admin role. Ask another platform admin."]);
    const selfOff = await call("PUT", "/v1/admin/staff/adm-1/enabled", "platform_admin", "adm-1", { enabled: false });
    assert.deepEqual([selfOff.status, selfOff.body.detail], [409, "You cannot disable your own account."]);
    assert.equal((await call("PUT", `/v1/admin/staff/${asha}/enabled`, "platform_admin", "adm-1", { enabled: false })).status, 200);

    const list = (await call("GET", "/v1/admin/staff", "platform_admin", "adm-1")).body as unknown as { id: string; roles: string[]; enabled: boolean }[];
    assert.deepEqual(list.map((a) => [a.id, a.roles, a.enabled]), [["adm-1", ["platform_admin"], true], [asha, ["operations", "qa"], false]]);
  } finally {
    close();
  }
});

test("Admin · Staff without Keycloak connected says how to connect it", async () => {
  const { call, close } = await serve();
  try {
    const res = await call("GET", "/v1/admin/staff", "platform_admin", "adm-1");
    assert.equal(res.status, 503);
    assert.match(String(res.body.detail), /STAFF_ADMIN_CLIENT_SECRET/);
  } finally {
    close();
  }
});

test("The Keycloak directory uses client credentials, lists by role and ends sessions when disabling", async () => {
  const calls: string[] = [];
  const fake: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url.replace("http://kc", "")}`);
    const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
    if (url.endsWith("/protocol/openid-connect/token")) {
      assert.match(String(init?.body), /grant_type=client_credentials/);
      return json({ access_token: "t", expires_in: 300 });
    }
    // Role members first: their URLs also contain "/users?max=".
    if (url.includes("/roles/qa/users")) return json([{ id: "u1" }]);
    if (url.includes("/roles/") && url.includes("/users")) return json([]);
    if (url.includes("/users?max=")) return json([{ id: "u1", username: "a@x.test", email: "a@x.test", enabled: true, requiredActions: ["CONFIGURE_TOTP"] }, { id: "sa", username: "service-account-pi-staff-admin", enabled: true }]);
    if (url.endsWith("/logout") || init?.method === "PUT") return new Response(null, { status: 204 });
    return json([]);
  };
  const directory = new KeycloakStaffDirectory({ baseUrl: "http://kc", realm: "pi-staff", clientId: "pi-staff-admin", clientSecret: "s" }, fake);
  const accounts = await directory.list();
  assert.deepEqual(accounts.map((a) => [a.id, a.roles, a.invitePending]), [["u1", ["qa"], true]]);
  await directory.setEnabled("u1", false);
  assert.ok(calls.includes("PUT /admin/realms/pi-staff/users/u1"));
  assert.ok(calls.includes("POST /admin/realms/pi-staff/users/u1/logout"));
  assert.equal(calls.filter((c) => c.endsWith("/token")).length, 1, "the token is reused");
});
