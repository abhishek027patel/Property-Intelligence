import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { createApp, memoryStores, postgresStores, type Stores } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { defaultSettings } from "../src/domain/settings.ts";
import { DATABASE_AREAS, openDatabases, type DatabaseUrls } from "../src/platform/databases.ts";
import { createIntegrations } from "../src/platform/integrations.ts";

/** Bookings at the same moment (ISS-036): one per home, and a limited offer no more often than its limit. */

process.env.NODE_ENV = "test";
const databaseUrl = process.env.TEST_DATABASE_URL;

async function atTheSameMoment(stores: Stores) {
  const config = loadConfig();
  await stores.settings.save("platform", { ...defaultSettings(), offers: [{ id: "OF-1", label: "First buyer", code: "FIRST", kind: "AMOUNT", value: 1000, products: [], cities: [], validFrom: null, validTo: null, maxUses: 1, active: true }] }, 0);
  const server = createApp(config, stores, createIntegrations(config)).app.listen(0);
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    const post = async (who: string, path: string, body: object) => {
      const res = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json", "x-actor-role": "customer", "x-actor-id": who, "idempotency-key": randomUUID() }, body: JSON.stringify(body) });
      return { status: res.status, body: (await res.json()) as { id: string; priceInr: number; detail: string } };
    };
    const home = async (who: string) => (await post(who, "/properties", { sourceMode: "address", source: `Flat ${who}, Same Moment Towers`, propertyType: "Apartment", intent: "Considering purchase", city: "Indore", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } })).body.id;
    const book = (who: string, id: string, coupon?: string) => post(who, `/properties/${id}/inspection-requests`, { product: "Inspection + Report", acceptPolicies: true, ...(coupon ? { coupon } : {}) });

    for (let round = 0; round < 5; round++) {
      const who = `c-${round}`, id = await home(who);
      const answers = await Promise.all(Array.from({ length: 4 }, () => book(who, id)));
      assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409, 409, 409]);
      assert.match(answers.find((a) => a.status === 409)!.body.detail, /already in progress for this property \(JOB-/);
      assert.equal(await stores.opsJobs.count({ propertyId: id }), 1);
    }

    const buyers = await Promise.all(["d1", "d2", "d3", "d4"].map(async (who) => ({ who, id: await home(who) })));
    const answers = await Promise.all(buyers.map((b) => book(b.who, b.id, "FIRST")));
    assert.deepEqual(answers.map((a) => a.status).sort(), [201, 422, 422, 422], "one use means one");
    assert.match(answers.find((a) => a.status === 422)!.body.detail, /used up/);
    const lost = buyers[answers.findIndex((a) => a.status === 422)]!;
    assert.equal((await book(lost.who, lost.id)).status, 201, "and without the code the booking goes through");
  } finally {
    server.close();
  }
}

test("bookings at the same moment, in memory", async () => {
  const stores = memoryStores(), find = stores.opsJobs.find.bind(stores.opsJobs);
  // Slow enough that all of them look before the first one saves.
  stores.opsJobs.find = async (...args) => { const rows = await find(...args); await new Promise((r) => setTimeout(r, 20)); return rows; };
  await atTheSameMoment(stores);
});

test("bookings at the same moment, on PostgreSQL", { skip: databaseUrl ? false : "TEST_DATABASE_URL is not set" }, async () => {
  const admin = new pg.Pool({ connectionString: databaseUrl });
  await admin.query("drop database if exists bookings_test");
  await admin.query("create database bookings_test");
  await admin.end();
  const url = Object.assign(new URL(databaseUrl!), { pathname: "/bookings_test" }).toString();
  const databases = openDatabases(Object.fromEntries(DATABASE_AREAS.map((a) => [a, url])) as DatabaseUrls, { poolMax: 5 });
  try {
    await databases.migrate();
    await atTheSameMoment(postgresStores(databases));
  } finally {
    await databases.close();
  }
});
