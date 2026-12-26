import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, memoryStores } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { createIntegrations } from "../src/platform/integrations.ts";

const base: Config = {
  port: 0,
  storage: "memory",
  databaseUrl: null,
  authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [],
  seedSampleData: false,
  llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-limits-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null },
  paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
};

async function serve(trustedProxies: string) {
  const config: Config = { ...base, rateLimits: { enabled: true, trustedProxies } };
  const built = createApp(config, memoryStores(), createIntegrations(config));
  const server = built.app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

test("Coupon codes cannot be guessed: 10 tries per 10 minutes per account, then 429 with Retry-After", async () => {
  const { url, close } = await serve("loopback");
  try {
    const headers = { "x-actor-id": "cust-limit", "x-actor-role": "customer", "content-type": "application/json" };
    const created = await fetch(`${url}/v1/properties`, { method: "POST", headers: { ...headers, "idempotency-key": randomUUID() },
      body: JSON.stringify({ sourceMode: "address", source: "Flat 1, Limit Road, Indore", propertyType: "Apartment", intent: "Considering purchase", city: "Indore",
        consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } }) });
    assert.equal(created.status, 201);
    const id = ((await created.json()) as { id: string }).id;
    const quote = (coupon?: string) => fetch(`${url}/v1/properties/${id}/quote?product=${encodeURIComponent("Inspection + Report")}${coupon ? `&coupon=${coupon}` : ""}`, { headers });
    for (let i = 0; i < 10; i++) assert.equal((await quote(`TRY${i}X`)).status, 200);
    const refused = await quote("TRY10X");
    assert.equal(refused.status, 429);
    assert.ok(Number(refused.headers.get("retry-after")) > 0);
    assert.match(((await refused.json()) as { detail: string }).detail, /^Trying coupon codes: too many in a short time\. Try again in \d+ minutes\.$/);
    assert.equal((await quote()).status, 200, "quotes without a code still work");
    const other = { ...headers, "x-actor-id": "cust-other" };
    assert.equal((await fetch(`${url}/v1/properties/${id}/quote?product=x&coupon=A1B2`, { headers: other })).status, 404, "another account has its own limit (and cannot see the property)");
  } finally {
    close();
  }
});

test("Before sign-in the limit is per client address, believed only from trusted proxies", async () => {
  const site = (url: string, forwardedFor: string) => fetch(`${url}/v1/site`, { headers: { "x-forwarded-for": forwardedFor } });
  const trusted = await serve("loopback");
  try {
    for (let i = 0; i < 120; i++) assert.equal((await site(trusted.url, "203.0.113.9")).status, 200);
    assert.equal((await site(trusted.url, "203.0.113.9")).status, 429);
    assert.equal((await site(trusted.url, "198.51.100.4")).status, 200, "another client is not affected");
    assert.equal((await fetch(`${trusted.url}/healthz`)).status, 200, "health checks are never limited");
  } finally {
    trusted.close();
  }
  // Facing the internet directly: a client cannot dodge the limit by sending its own X-Forwarded-For.
  const direct = await serve("none");
  try {
    for (let i = 0; i < 120; i++) assert.equal((await site(direct.url, `192.0.2.${i}`)).status, 200);
    assert.equal((await site(direct.url, "192.0.2.250")).status, 429);
  } finally {
    direct.close();
  }
});
