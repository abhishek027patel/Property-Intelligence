import { test } from "node:test";
import assert from "node:assert/strict";
import { needsRefresh, parseTokens, tokensFrom } from "../lib/session-core.ts";
import { apiError, joinUrl } from "../lib/api-core.ts";
import { sections } from "../lib/checklist-core.ts";
import { residentialChecklist } from "@pi/domain/sample-inspection";

test("tokens: expiry from the server, refreshed a minute early; rotated refresh tokens are kept", () => {
  const t = tokensFrom({ accessToken: "a1", refreshToken: "r1", expiresIn: 300, issuedAt: 1_000 }, 0);
  assert.equal(t.expiresAt, 1_000_000 + 300_000);
  assert.equal(needsRefresh(t, 1_000_000 + 200_000), false);
  assert.equal(needsRefresh(t, 1_000_000 + 250_000), true);
  const next = tokensFrom({ accessToken: "a2" }, 5_000, t);
  assert.equal(next.refreshToken, "r1", "no new refresh token: keep the old one");
  assert.equal(next.expiresAt, 5_000 + 300_000, "no lifetime given: Keycloak's 5 minutes");
});

test("stored tokens that are damaged count as signed out", () => {
  assert.equal(parseTokens(null), null);
  assert.equal(parseTokens("{not json"), null);
  assert.equal(parseTokens(JSON.stringify({ accessToken: 1 })), null);
  assert.deepEqual(parseTokens(JSON.stringify({ accessToken: "a", expiresAt: 5 })), { accessToken: "a", refreshToken: null, idToken: null, expiresAt: 5 });
});

test("API errors use the server's explanation, then a plain fallback", () => {
  const e = apiError(410, { type: "https://docs.property-intelligence.local/problems/device-removed", title: "This device was removed", detail: "Sign in again to use it." });
  assert.equal(e.code, "device-removed");
  assert.equal(e.message, "Sign in again to use it.");
  assert.match(apiError(404, null).message, /not assigned to you/);
  assert.match(apiError(503, "oops").message, /Try again/);
  assert.equal(joinUrl("http://api/", "/v1/me"), "http://api/v1/me");
});

test("the checklist is shown by system, in its own order", () => {
  const s = sections(residentialChecklist);
  assert.deepEqual(s.map((x) => x.category), ["Structure", "Electrical", "Plumbing", "Interior", "Exterior"]);
  assert.equal(s.reduce((n, x) => n + x.items.length, 0), residentialChecklist.length);
});
