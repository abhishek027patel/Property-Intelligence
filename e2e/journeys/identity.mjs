/**
 * A stand-in for the two Keycloaks (customers and staff): the same endpoints and rules the platform relies on, signed
 * tokens included, without passwords. Like ours it accepts each refresh token once; a second use ends the session, so
 * a site that sends the same one twice shows up here as somebody signed out. Test data only.
 */
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createServer } from "node:http";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "journeys", use: "sig", alg: "RS256" };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims) => {
  const body = `${b64({ alg: "RS256", kid: "journeys", typ: "JWT" })}.${b64(claims)}`;
  return `${body}.${sign("sha256", Buffer.from(body), privateKey).toString("base64url")}`;
};

/** realm -> people: { id, name, email, roles }. `tokenSeconds` is how long an access token lasts; `sites` may send people here. */
export async function startIdentity(port, realms, tokenSeconds, sites) {
  const base = `http://127.0.0.1:${port}`;
  const codes = new Map(), refreshTokens = new Map(), ended = new Set();
  const stats = { refreshes: 0, reused: 0 };
  function tokens(session) {
    const now = Math.floor(Date.now() / 1000), { person, realm, client, nonce, id } = session;
    const common = { iss: `${base}/realms/${realm}`, sub: person.id, iat: now, exp: now + tokenSeconds, name: person.name, email: person.email };
    const refresh = randomUUID();
    refreshTokens.set(refresh, { session, used: false });
    return {
      access_token: jwt({ ...common, aud: ["pi-api"], azp: client, sid: id, realm_access: { roles: person.roles } }), id_token: jwt({ ...common, aud: client, nonce }),
      refresh_token: refresh, expires_in: tokenSeconds, refresh_expires_in: 1800, token_type: "Bearer",
    };
  }
  /** Only to a registered site, as in Keycloak: the address comes from our list, never from the request. */
  const registered = (address) => sites.find((s) => address?.startsWith(`${s}/`));
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, base), [, , realm, ...rest] = url.pathname.split("/"), path = rest.join("/");
    const json = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const people = realms[realm];
    if (!people) return json(404, {});
    const at = `${base}/realms/${realm}`;
    if (path === ".well-known/openid-configuration") return json(200, { issuer: at, authorization_endpoint: `${at}/auth`, token_endpoint: `${at}/token`, jwks_uri: `${at}/certs`, revocation_endpoint: `${at}/revoke`, end_session_endpoint: `${at}/logout` });
    if (path === "certs") return json(200, { keys: [jwk] });
    if (path === "auth") {
      const q = url.searchParams, site = registered(q.get("redirect_uri")), who = people.find((p) => p.id === q.get("as"));
      if (!site || q.get("redirect_uri") !== `${site}/bff/callback`) return json(400, { error: "invalid_redirect_uri" });
      if (!who) {
        res.writeHead(200, { "content-type": "text/html" });
        return res.end(`<h1>Test sign-in (${realm})</h1>${people.map((p) => `<p><a href="?${q}&as=${p.id}">${p.name}</a></p>`).join("")}`);
      }
      const code = randomUUID();
      codes.set(code, { id: randomUUID(), person: who, realm, client: q.get("client_id"), nonce: q.get("nonce"), challenge: q.get("code_challenge"), redirect: q.get("redirect_uri") });
      res.writeHead(302, { location: `${site}/bff/callback?${new URLSearchParams({ code, state: q.get("state") })}` });
      return res.end();
    }
    if (path === "logout") { const site = registered(url.searchParams.get("post_logout_redirect_uri")); if (!site) return json(400, {}); res.writeHead(302, { location: `${site}/` }); return res.end(); }
    let body = "";
    for await (const part of req) body += part;
    const form = new URLSearchParams(body);
    if (path === "revoke") { const t = refreshTokens.get(form.get("token")); if (t) ended.add(t.session.id); return json(200, {}); }
    if (path === "token" && form.get("grant_type") === "authorization_code") {
      const session = codes.get(form.get("code"));
      codes.delete(form.get("code"));
      const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
      return session && challenge === session.challenge && form.get("redirect_uri") === session.redirect ? json(200, tokens(session)) : json(400, { error: "invalid_grant" });
    }
    if (path === "token") {
      const t = refreshTokens.get(form.get("refresh_token"));
      if (t?.used) { stats.reused++; ended.add(t.session.id); }
      if (!t || t.used || ended.has(t.session.id)) return json(400, { error: "invalid_grant" });
      t.used = true;
      stats.refreshes++;
      return json(200, tokens(t.session));
    }
    json(404, {});
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { stats, close: () => server.close() };
}
