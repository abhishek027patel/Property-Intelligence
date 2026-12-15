import { test } from "node:test";
import assert from "node:assert/strict";
import { FixedWindowCounter, RATE_LIMIT_RULES, rulesFor } from "../src/rate-limits.ts";

test("requests fall under the right rules", () => {
  const names = (method: string, path: string, query: Record<string, unknown> = {}, per: "user" | "ip" = "user") => rulesFor(method, path, query, per).map((r) => r.name);
  assert.deepEqual(names("GET", "/v1/properties/P1/quote", { product: "x" }), ["quotes"]);
  assert.deepEqual(names("GET", "/v1/properties/P1/quote", { coupon: "SAVE10" }), ["coupon-checks", "quotes"]);
  assert.deepEqual(names("GET", "/v1/properties/P1/quote", { coupon: " " }), ["quotes"]);
  assert.deepEqual(names("POST", "/v1/properties/P1/assistant"), ["assistant-burst", "assistant-daily"]);
  assert.deepEqual(names("POST", "/v1/admin/staff"), ["staff-invites"]);
  assert.deepEqual(names("POST", "/v1/admin/staff/u1/invite"), ["staff-invites"]);
  assert.deepEqual(names("PUT", "/v1/admin/staff/u1/roles"), []);
  assert.deepEqual(names("GET", "/v1/site", {}, "ip"), ["site"]);
  assert.deepEqual(names("POST", "/v1/properties/P1/quote/x"), []);
});

test("every rule is well formed and its path is anchored and simple", () => {
  for (const r of RATE_LIMIT_RULES) {
    assert.ok(r.path.startsWith("^") && r.path.endsWith("$"), r.name);
    assert.ok(!/[+*]\)[+*]/.test(r.path), `${r.name}: no nested repetition`);
    assert.ok(r.limit > 0 && r.windowSeconds > 0, r.name);
  }
});

test("a fixed window counts, refuses with the wait, and starts again", () => {
  const c = new FixedWindowCounter();
  const limit = { limit: 2, windowSeconds: 60 };
  assert.equal(c.hit("u1", limit, 0), 0);
  assert.equal(c.hit("u1", limit, 1_000), 0);
  assert.equal(c.hit("u1", limit, 2_000), 58);
  assert.equal(c.hit("u2", limit, 2_000), 0, "others are not affected");
  assert.equal(c.hit("u1", limit, 60_000), 0, "a new window");
});
