import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";

/** A fake Keycloak realm: signs tokens and serves discovery + JWKS. */
export function fakeIssuer(issuer: string) {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...(publicKey.export({ format: "jwk" }) as object), kid: "k1", use: "sig", alg: "RS256" };
  let calls = 0;
  const fetcher = async (url: string) => {
    calls += 1;
    const body = url.endsWith("/.well-known/openid-configuration") ? { issuer, jwks_uri: `${issuer}/protocol/openid-connect/certs` } : { keys: [jwk] };
    return { ok: true, status: 200, json: async () => body };
  };
  const token = (claims: Record<string, unknown>, key: KeyObject = privateKey, header: Record<string, unknown> = { alg: "RS256", kid: "k1", typ: "JWT" }) => {
    const now = Math.floor(Date.now() / 1000);
    const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const body = `${enc(header)}.${enc({ iss: issuer, aud: ["pi-api"], sub: "user-1", exp: now + 300, iat: now, ...claims })}`;
    return `${body}.${sign("sha256", Buffer.from(body), key).toString("base64url")}`;
  };
  return { fetcher, token, calls: () => calls };
}
