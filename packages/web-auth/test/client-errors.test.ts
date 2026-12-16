import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanReport, clientErrorsRoute, scrub } from "../src/client-errors.ts";

test("scrub masks e-mail addresses and long digit runs", () => {
  assert.equal(scrub("Failed for a.b@example.com on +919876543210"), "Failed for [email] on +[number]");
  assert.equal(scrub("Step 12 of 40"), "Step 12 of 40");
});

test("cleanReport keeps the path only, clips text and rejects unknown apps", () => {
  const r = cleanReport({ app: "figma", kind: "render", name: "TypeError", message: "x".repeat(500), digest: "123abc", path: "/properties/PI-1?token=secret#x" });
  assert.ok(r);
  assert.equal(r.path, "/properties/PI-1");
  assert.equal(r.message.length, 300);
  assert.equal(cleanReport({ app: "other", kind: "render" }), null);
  assert.equal(cleanReport({ app: "v0", kind: "render", digest: "bad digest!" })?.digest, null);
});

test("the route forwards a clean report to the API and always answers 204", async () => {
  const sent: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push(`${url} ${init.body as string}`);
    return new Response(null, { status: 202 });
  }) as typeof fetch;
  try {
    const route = clientErrorsRoute(() => "http://api.local/");
    const res = await route(new Request("http://app.local/client-errors", { method: "POST", body: JSON.stringify({ app: "v0", kind: "global", name: "Error", message: "boom", path: "/" }) }));
    assert.equal(res.status, 204);
    assert.equal(sent.length, 1);
    assert.match(sent[0]!, /^http:\/\/api\.local\/v1\/client-errors /);
    const junk = await route(new Request("http://app.local/client-errors", { method: "POST", body: "not json" }));
    assert.equal(junk.status, 204);
    assert.equal(sent.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});
