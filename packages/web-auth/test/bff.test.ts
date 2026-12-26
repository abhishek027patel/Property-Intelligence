import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createBffHandler } from "../src/bff.ts";
import { redisSessions } from "../src/redis-sessions.ts";
import type { SessionStore } from "../src/session-store.ts";

// Fake Keycloak (discovery, token, revocation) and fake API, on local ports.
const seen = { tokenBodies: [] as URLSearchParams[], revoked: [] as string[], apiAuth: [] as string[] };
let tokenCount = 0;
let nonce = "";
const jwt = (payload: object) => `${Buffer.from('{"alg":"RS256"}').toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;

function listen(server: Server): Promise<string> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
}
const idp = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const base = `http://${req.headers.host}`;
  if (req.url?.endsWith("/.well-known/openid-configuration")) {
    res.end(JSON.stringify({ authorization_endpoint: `${base}/auth`, token_endpoint: `${base}/token`, end_session_endpoint: `${base}/logout`, revocation_endpoint: `${base}/revoke` }));
  } else if (req.url === "/token") {
    const params = new URLSearchParams(body);
    seen.tokenBodies.push(params);
    tokenCount++;
    res.setHeader("content-type", "application/json");
    // First token expires almost at once so the next API call must refresh it.
    res.end(JSON.stringify({
      access_token: jwt({ sub: "user-1", name: "Asha", email: "asha@example.test", realm_access: { roles: ["customer"] }, n: tokenCount }),
      refresh_token: `refresh-${tokenCount}`,
      id_token: jwt({ nonce }),
      expires_in: tokenCount === 1 ? 10 : 300,
      refresh_expires_in: 1800,
    }));
  } else if (req.url === "/revoke") {
    seen.revoked.push(new URLSearchParams(body).get("token") ?? "");
    res.end();
  } else {
    res.statusCode = 404;
    res.end();
  }
});
const apiServer = createServer((req, res) => {
  seen.apiAuth.push(req.headers.authorization ?? "");
  res.setHeader("content-type", "application/json");
  res.setHeader("etag", '"7"');
  res.end(JSON.stringify({ path: req.url, method: req.method, key: req.headers["idempotency-key"] ?? null }));
});
const idpUrl = await listen(idp);
const apiUrl = await listen(apiServer);
after(() => { idp.close(); apiServer.close(); });

const APP = "http://app.test";
const handle = createBffHandler({ issuer: `${idpUrl}/realms/pi-customers`, clientId: "pi-customer-web", apiUrl, sessionSecret: "x".repeat(40), cookieName: "pi_test" });
const jar = new Map<string, string>();
function remember(res: Response) {
  for (const c of res.headers.getSetCookie()) {
    const [pair, ...attrs] = c.split("; ");
    const [name, value] = pair!.split("=");
    if (attrs.some((a) => a === "Max-Age=0")) jar.delete(name!);
    else jar.set(name!, value!);
  }
}
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
async function call(path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const res = await handle(new Request(`${APP}${path}`, { ...init, headers: { cookie: cookieHeader(), ...(init.headers ?? {}) } }));
  remember(res);
  return res;
}

test("misconfiguration is refused: sign-in on without a session secret", () => {
  assert.throws(() => createBffHandler({ issuer: "https://kc/realms/x", clientId: "c", apiUrl: "https://api", sessionSecret: "short", cookieName: "x" }), /BFF_SESSION_SECRET/);
});

test("full flow: login → callback → session → proxy (refresh) → CSRF → logout", async () => {
  assert.deepEqual(await (await call("/bff/session")).json(), { enabled: true, signedIn: false });

  const login = await call("/bff/login?returnTo=/account/privacy");
  assert.equal(login.status, 302);
  const auth = new URL(login.headers.get("location")!);
  assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
  assert.equal(auth.searchParams.get("redirect_uri"), `${APP}/bff/callback`);
  const pendingCookie = login.headers.getSetCookie()[0]!;
  assert.match(pendingCookie, /HttpOnly/);
  assert.match(pendingCookie, /SameSite=Lax/);
  nonce = auth.searchParams.get("nonce")!;

  assert.equal((await call(`/bff/callback?code=abc&state=wrong`)).headers.get("location")?.startsWith("/?signin=failed"), true, "state must match");
  const again = await call("/bff/login?returnTo=//evil.example");
  nonce = new URL(again.headers.get("location")!).searchParams.get("nonce")!;
  const state = new URL(again.headers.get("location")!).searchParams.get("state")!;
  const cb = await call(`/bff/callback?code=abc&state=${state}`);
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.get("location"), "/", "external returnTo falls back to /");
  assert.ok(seen.tokenBodies.at(-1)?.get("code_verifier"), "PKCE verifier sent server-side");
  const sessionCookie = cb.headers.getSetCookie().find((c) => c.startsWith("pi_test.0="))!;
  assert.match(sessionCookie, /HttpOnly/);
  assert.ok(!sessionCookie.includes("refresh-"), "cookie is encrypted");

  const session = await (await call("/bff/session")).json();
  assert.equal(session.signedIn, true);
  assert.equal(session.name, "Asha");
  assert.deepEqual(session.realmRoles, ["customer"]);
  assert.equal(JSON.stringify(session).includes("refresh-"), false, "no tokens reach the browser");

  const get = await call("/bff/api/v1/me/properties?x=1");
  assert.equal(get.status, 200);
  assert.deepEqual(await get.json(), { path: "/v1/me/properties?x=1", method: "GET", key: null });
  assert.equal(get.headers.get("etag"), '"7"');
  assert.equal(seen.tokenBodies.at(-1)?.get("grant_type"), "refresh_token", "near-expiry token refreshed first");
  assert.match(seen.apiAuth.at(-1)!, /^Bearer /);

  assert.equal((await call("/bff/api/v1/me/cases", { method: "POST", body: "{}", headers: { "content-type": "application/json" } })).status, 403, "write without CSRF header");
  assert.equal((await call("/bff/api/v1/me/cases", { method: "POST", body: "{}", headers: { "x-pi-csrf": "1", origin: "https://evil.example" } })).status, 403, "cross-origin write");
  const post = await call("/bff/api/v1/me/cases", { method: "POST", body: "{}", headers: { "x-pi-csrf": "1", origin: APP, "idempotency-key": "k-1", "content-type": "application/json" } });
  assert.deepEqual(await post.json(), { path: "/v1/me/cases", method: "POST", key: "k-1" });

  const out = await call("/bff/logout", { method: "POST", headers: { "x-pi-csrf": "1" } });
  assert.match((await out.json()).redirect, /\/logout\?client_id=pi-customer-web/);
  assert.ok(seen.revoked.at(-1)?.startsWith("refresh-"), "refresh token revoked");
  assert.equal((await (await call("/bff/session")).json()).signedIn, false);
  assert.equal((await call("/bff/api/v1/me/properties")).status, 401);
});

test("accounts off: session says so, everything else is unavailable", async () => {
  const off = createBffHandler({ issuer: null, clientId: "c", apiUrl: null, sessionSecret: null, cookieName: "x" });
  assert.deepEqual(await (await off(new Request(`${APP}/bff/session`))).json(), { enabled: false, signedIn: false });
  assert.equal((await off(new Request(`${APP}/bff/login`))).status, 503);
});

test("after signing in, people stay on this site", async () => {
  const landing = async (returnTo: string) => {
    const at = createBffHandler({ issuer: `${idpUrl}/realms/pi-customers`, clientId: "c", apiUrl, sessionSecret: "x".repeat(40), cookieName: "pi_test" });
    const login = await at(new Request(`${APP}/bff/login?returnTo=${encodeURIComponent(returnTo)}`));
    const asked = new URL(login.headers.get("location")!).searchParams;
    nonce = asked.get("nonce")!;
    const back = await at(new Request(`${APP}/bff/callback?code=c&state=${asked.get("state")}`, { headers: { cookie: login.headers.getSetCookie()[0]!.split(";")[0]! } }));
    return new URL(back.headers.get("location")!, APP).href;
  };
  assert.equal(await landing("/account?tab=2#top"), `${APP}/account?tab=2#top`);
  for (const bad of ["//evil.example", "/\\evil.example", "/\t/evil.example", "\t//evil.example", "/\n/evil.example", "/.//evil.example", "https://evil.example", "/\t\\evil.example", ""]) assert.equal(new URL(await landing(bad)).origin, APP, JSON.stringify(bad));
});

test("another tool's damaged cookie does not break sign-in", async () => {
  const res = await handle(new Request(`${APP}/bff/session`, { headers: { cookie: "ab_test=50%; x=%E0%A4%A" } }));
  assert.equal(res.status, 200);
});

/** A Keycloak that, like our realms, accepts each refresh token once. `down`: it answers 503. */
async function strictApp(copyLifetime = 1, sessions: SessionStore | null = null) {
  let valid = "", n = 0, refreshes = 0, down = false, slow = 20;
  const kc = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const at = `http://${req.headers.host}`;
    res.setHeader("content-type", "application/json");
    if (req.url?.endsWith("openid-configuration")) return void res.end(JSON.stringify({ authorization_endpoint: `${at}/auth`, token_endpoint: `${at}/token`, revocation_endpoint: `${at}/revoke` }));
    if (req.url === "/revoke") { if (new URLSearchParams(body).get("token") === valid) valid = "revoked"; return void res.end(); }
    if (down) { res.statusCode = 503; return void res.end("starting"); }
    const p = new URLSearchParams(body);
    if (p.get("grant_type") === "refresh_token") {
      refreshes++;
      await new Promise((r) => setTimeout(r, slow));
      if (p.get("refresh_token") !== valid) { res.statusCode = 400; return void res.end('{"error":"invalid_grant"}'); }
    }
    valid = `refresh-token-${++n}`;
    res.end(JSON.stringify({ access_token: jwt({ sub: "u", name: "U" }), refresh_token: valid, expires_in: n === 1 ? copyLifetime : 300, refresh_expires_in: 1800 }));
  });
  const issuer = `${await listen(kc)}/realms/pi-staff`;
  const copy = () => createBffHandler({ issuer, clientId: "c", apiUrl, sessionSecret: "x".repeat(40), cookieName: "pi_customer", sessions });
  const h = copy();
  after(() => { kc.close(); });
  const jar = new Map<string, string>();
  const go = async (path: string, headers: Record<string, string> = {}, method = "GET", cookies = [...jar].map(([k, v]) => `${k}=${v}`).join("; ")) => h(new Request(`${APP}${path}`, { method, headers: { cookie: cookies, ...headers } }));
  const keep = (res: Response) => { for (const c of res.headers.getSetCookie()) { const [k, v] = c.split("; ")[0]!.split("=") as [string, string]; if (c.includes("Max-Age=0")) jar.delete(k); else jar.set(k, v); } return res; };
  const login = keep(await go("/bff/login"));
  keep(await go(`/bff/callback?code=x&state=${new URL(login.headers.get("location")!).searchParams.get("state")}`));
  const again = async () => { const l = keep(await go("/bff/login")); return keep(await go(`/bff/callback?code=x&state=${new URL(l.headers.get("location")!).searchParams.get("state")}`)); };
  return { go, keep, jar, copy, again, valid: () => valid, setSlow: (ms: number) => { slow = ms; }, cookies: () => [...jar].map(([k, v]) => `${k}=${v}`).join("; "), refreshes: () => refreshes, setDown: (d: boolean) => { down = d; } };
}

test("calls sent together after the token ran out share one refresh, and nobody is signed out", async () => {
  const app = await strictApp();
  const old = app.cookies();
  const answers = await Promise.all(["jobs", "reports", "inspectors", "metrics"].map((p) => app.go(`/bff/api/v1/${p}`)));
  assert.deepEqual(answers.map((r) => r.status), [200, 200, 200, 200]);
  assert.equal(app.refreshes(), 1);
  answers.forEach(app.keep);
  assert.equal((await app.go("/bff/api/v1/late", {}, "GET", old)).status, 200, "a call that left with the old cookie still works");
  assert.equal(app.refreshes(), 1);
  assert.equal((await (await app.go("/bff/session")).json()).signedIn, true);
});

test("signing out ends the shared session too", async () => {
  const app = await strictApp();
  const old = app.cookies();
  await app.go("/bff/api/v1/jobs"); // refreshed, but the browser never stored the new cookie
  assert.equal((await app.go("/bff/logout", { "x-pi-csrf": "1" }, "POST")).status, 200);
  assert.equal((await app.go("/bff/api/v1/jobs", {}, "GET", old)).status, 401);
});

test("a sign-in server that is restarting does not sign anyone out", async () => {
  const app = await strictApp(0);
  app.setDown(true);
  const during = app.keep(await app.go("/bff/api/v1/jobs"));
  assert.equal(during.status, 503);
  assert.ok(app.jar.size > 0, "the session is kept");
  assert.equal((await (await app.go("/bff/session")).json()).signedIn, true);
  app.setDown(false);
  assert.equal(app.keep(await app.go("/bff/api/v1/jobs")).status, 200);
});

/** The same promises as Redis, in memory; `away` makes every call fail. */
class MemorySessions implements SessionStore {
  kept = new Map<string, { value: string; until: number }>();
  away = false;
  private live(key: string) {
    if (this.away) throw new Error("connection refused");
    const k = this.kept.get(key);
    return k && k.until > Date.now() ? k : null;
  }
  async get(key: string) { return this.live(key)?.value ?? null; }
  async set(key: string, value: string, ttlMs: number) { this.live(key); this.kept.set(key, { value, until: Date.now() + ttlMs }); }
  async replace(key: string, value: string, ttlMs: number) { if (!this.live(key)) return false; await this.set(key, value, ttlMs); return true; }
  async delete(key: string) { this.live(key); this.kept.delete(key); }
  async lock(key: string, holder: string, ttlMs: number) { if (this.live(key)) return false; await this.set(key, holder, ttlMs); return true; }
  async unlock(key: string, holder: string) { if (this.live(key)?.value === holder) this.kept.delete(key); }
}
const through = (h: (r: Request) => Promise<Response>, cookie: string, path = "/bff/api/v1/jobs", method = "GET") => h(new Request(`${APP}${path}`, { method, headers: { cookie, "x-pi-csrf": "1" } }));

const REDIS = process.env.TEST_REDIS_URL;
const stores: [string, () => SessionStore & { close?: () => Promise<void> }][] = [["memory", () => new MemorySessions()], ...(REDIS ? [["Redis", () => redisSessions(REDIS)] as [string, () => SessionStore & { close(): Promise<void> }]] : [])];
for (const [kind, make] of stores) {
  test(`sessions kept on the server (${kind}): the cookie is only an id, copies share one refresh, signing out ends it everywhere`, async () => {
    const store = make();
    try {
      const app = await strictApp(1, store);
      assert.deepEqual([...app.jar.keys()], ["pi_customer.id"]);
      assert.match(app.jar.get("pi_customer.id")!, /^[A-Za-z0-9_-]{43}$/);
      const copies = [app.copy(), app.copy(), app.copy()], cookie = app.cookies();
      const answers = await Promise.all(copies.flatMap((c) => [through(c, cookie), through(c, cookie)]));
      assert.deepEqual(answers.map((r) => r.status), [200, 200, 200, 200, 200, 200]);
      assert.equal(app.refreshes(), 1, "one refresh for all copies");
      assert.equal(app.cookies(), cookie, "the browser keeps its id");
      assert.equal((await through(copies[1]!, cookie, "/bff/logout", "POST")).status, 200);
      assert.equal(app.valid(), "revoked");
      assert.equal((await through(copies[2]!, cookie)).status, 401, "signed out in every copy, whatever cookie comes back");
    } finally {
      await store.close?.();
    }
  });
}

test("sessions kept on the server: what is stored is encrypted, tied to its place and not the browser's id", async () => {
  const store = new MemorySessions(), app = await strictApp(300, store), [[place, kept]] = [...store.kept] as [[string, { value: string; until: number }]];
  assert.match(place, /^pi:session:pi_customer:/);
  assert.ok(!place.includes(app.jar.get("pi_customer.id")!) && !kept.value.includes("refresh-token-1"));
  const was = app.cookies();
  await app.again();
  assert.equal((await through(app.copy(), was)).status, 401, "a new sign-in replaces the one before");
  const [now] = [...store.kept.keys()];
  store.kept.set(now!, { value: kept.value, until: Date.now() + 60_000 });
  assert.equal((await app.go("/bff/api/v1/jobs")).status, 401, "another session's text does not open here");
});

test("sessions kept on the server: signing out during a refresh does not bring the session back", async () => {
  const store = new MemorySessions(), app = await strictApp(1, store), cookie = app.cookies();
  app.setSlow(150);
  const call = through(app.copy(), cookie);
  await new Promise((r) => setTimeout(r, 60));
  await through(app.copy(), cookie, "/bff/logout", "POST");
  assert.equal((await call).status, 401);
  assert.equal(app.valid(), "revoked", "the new token is ended too");
  assert.equal([...store.kept.keys()].filter((k) => !k.endsWith(":refresh")).length, 0);
});

test("a session store that is away signs nobody out, and nobody in", async () => {
  const store = new MemorySessions(), app = await strictApp(300, store);
  const quiet = console.error;
  console.error = () => {};
  try {
    store.away = true;
    const during = app.keep(await app.go("/bff/api/v1/jobs"));
    assert.equal(during.status, 503);
    assert.equal(app.jar.size, 1, "the cookie is kept");
    assert.equal((await app.go("/bff/session")).status, 503);
    const other = app.cookies();
    assert.match((await app.again()).headers.get("location")!, /reason=unavailable/);
    store.away = false;
    assert.equal((await through(app.copy(), other)).status, 200);
  } finally {
    console.error = quiet;
  }
});

test("a sign-in server that is restarting: with sessions on the server too", async () => {
  const app = await strictApp(0, new MemorySessions());
  app.setDown(true);
  assert.equal(app.keep(await app.go("/bff/api/v1/jobs")).status, 503);
  assert.equal((await (await app.go("/bff/session")).json()).signedIn, true);
  app.setDown(false);
  assert.equal(app.keep(await app.go("/bff/api/v1/jobs")).status, 200);
});

test("each website has its own login to Redis: another one cannot read, change or lock a session", { skip: !process.env.TEST_REDIS_OTHER_URL }, async () => {
  const mine = redisSessions(REDIS!), other = redisSessions(process.env.TEST_REDIS_OTHER_URL!), key = `pi:session:pi_customer:${crypto.randomUUID()}`;
  try {
    await mine.set(key, "sealed", 60_000);
    for (const attempt of [() => other.get(key), () => other.set(key, "x", 60_000), () => other.delete(key), () => other.lock(`${key}:refresh`, "x", 1000), () => other.unlock(key, "sealed")]) await assert.rejects(attempt, /NOPERM/);
    assert.equal(await mine.get(key), "sealed");
    await mine.delete(key);
  } finally {
    await Promise.all([mine.close(), other.close()]);
  }
});
