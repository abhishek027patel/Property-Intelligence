import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { fakeIssuer } from "./helpers/fake-issuer.ts";
import { OidcVerifier } from "../src/modules/identity/oidc.ts";

const ISSUER = "http://kc.test/realms/pi-staff";

test("a valid token is accepted and its claims returned", async () => {
  const kc = fakeIssuer(ISSUER);
  const v = new OidcVerifier({ issuer: ISSUER, audience: "pi-api", fetcher: kc.fetcher });
  const claims = await v.verify(kc.token({ realm_access: { roles: ["qa"] } }));
  assert.equal(claims.sub, "user-1");
  assert.deepEqual(claims.realm_access?.roles, ["qa"]);
  await v.verify(kc.token({}));
  assert.equal(kc.calls(), 2, "keys are cached");
});

test("wrong signature, issuer, audience, expiry and algorithm are rejected", async () => {
  const kc = fakeIssuer(ISSUER);
  const v = new OidcVerifier({ issuer: ISSUER, audience: "pi-api", fetcher: kc.fetcher });
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  await assert.rejects(v.verify(kc.token({}, other)), /Invalid signature/);
  await assert.rejects(v.verify(kc.token({ iss: "http://evil.test/realms/pi-staff" })), /Wrong issuer/);
  await assert.rejects(v.verify(kc.token({ aud: "account" })), /Wrong audience/);
  await assert.rejects(v.verify(kc.token({ exp: Math.floor(Date.now() / 1000) - 3600 })), /expired/);
  await assert.rejects(v.verify(kc.token({}, undefined, { alg: "none", kid: "k1" })), /not allowed/);
  await assert.rejects(v.verify(kc.token({}, undefined, { alg: "HS256", kid: "k1" })), /not allowed/);
  await assert.rejects(v.verify("not.a.token"), /Malformed/);
});

test("peekIssuer reads the issuer without trusting it", () => {
  const kc = fakeIssuer(ISSUER);
  assert.equal(OidcVerifier.peekIssuer(kc.token({})), ISSUER);
  assert.equal(OidcVerifier.peekIssuer("garbage"), null);
});

test("discovery can use an internal URL while the issuer stays public", async () => {
  const kc = fakeIssuer(ISSUER);
  const seen: string[] = [];
  const v = new OidcVerifier({
    issuer: ISSUER,
    audience: "pi-api",
    internalBaseUrl: "http://keycloak:8080",
    fetcher: async (url) => {
      seen.push(url);
      return kc.fetcher(url.replace("http://keycloak:8080", "http://kc.test"));
    },
  });
  await v.verify(kc.token({}));
  assert.equal(seen[0], "http://keycloak:8080/realms/pi-staff/.well-known/openid-configuration");
});
