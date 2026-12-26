import { test } from "node:test";
import assert from "node:assert/strict";
import { KeycloakAdmin, KeycloakAdminError, keycloakRemover } from "../src/platform/keycloak-admin.ts";

const remover = (statusOfDelete: number, seen: string[] = []) => keycloakRemover(new KeycloakAdmin({ baseUrl: "http://kc", realm: "pi-customers", clientId: "pi-customer-admin", clientSecret: "x" }, "CUSTOMER_ADMIN_CLIENT_SECRET", (async (url: string, init: RequestInit) => {
  seen.push(`${init.method} ${url}`);
  return url.endsWith("/token") ? Response.json({ access_token: "t", expires_in: 300 }) : new Response(null, { status: statusOfDelete });
}) as typeof fetch));

test("a sign-in is deleted in its own realm; one that is already gone counts as deleted", async () => {
  const seen: string[] = [];
  await remover(204, seen).remove("a/b");
  assert.deepEqual(seen, ["POST http://kc/realms/pi-customers/protocol/openid-connect/token", "DELETE http://kc/admin/realms/pi-customers/users/a%2Fb"]);
  await remover(404).remove("gone");
  await assert.rejects(remover(403).remove("a"), (e: unknown) => e instanceof KeycloakAdminError && e.status === 403);
});
