/**
 * Backend-for-frontend sign-in (OAuth 2.0 for Browser-Based Apps, BFF pattern). Runs on each Next.js app's server at
 * /bff/*. Tokens never reach browser JavaScript: the browser calls the API through /bff/api/*, where the server attaches
 * the token. They are encrypted (AES-256-GCM) and kept either in the session store, where the HttpOnly, Secure,
 * SameSite=Lax cookie holds only a random id (`sessions`, ADR-007), or, without a store, in that cookie itself.
 *
 *   GET  /bff/login?returnTo=/path   → Keycloak (Authorization Code + PKCE S256, state, nonce)
 *   GET  /bff/callback               → exchanges the code server-side, sets the session cookie
 *   GET  /bff/session                → { enabled, signedIn, subject, name, email, realmRoles, expiresAt } (no tokens)
 *   POST /bff/logout                 → clears the cookie, revokes the refresh token, returns the Keycloak logout URL
 *   *    /bff/api/<path>             → proxied to API_URL/<path> with the access token (refreshed when near expiry)
 *
 * Cross-site request forgery: the cookie is SameSite=Lax, and every non-GET request needs the `x-pi-csrf` header
 * (a cross-site page cannot set it without a CORS preflight, which this handler never grants) and a same-origin Origin.
 * Web Crypto only, no dependencies (the store is a port, session-store.ts): runs on Node 22 (Next.js route handlers, runtime "nodejs").
 */

import type { SessionStore } from "./session-store.ts";

export type BffConfig = {
  /** Public issuer, e.g. https://auth.example.com/realms/pi-customers. Null = accounts off. */
  issuer: string | null;
  clientId: string;
  /** Optional: makes this a confidential client (the secret stays on the server). */
  clientSecret?: string | null;
  /** Optional Keycloak base URL reachable from this server (e.g. http://keycloak:8080) for discovery and tokens. */
  internalUrl?: string | null;
  /** API the proxy forwards to (can be an internal address). Null = accounts off. */
  apiUrl: string | null;
  /** At least 32 characters; encrypts the session. Required when accounts are on. */
  sessionSecret: string | null;
  /** Cookie name prefix, different per app so apps on one domain do not share sessions. */
  cookieName: string;
  /** Public origin of this app (https://app.example.com) when it runs behind a proxy; otherwise taken from the request. */
  appUrl?: string | null;
  /** Keeps the sessions on the server, shared by every copy of the app. Without it they are in the cookie. */
  sessions?: SessionStore | null;
};

type Endpoints = { authorization_endpoint: string; token_endpoint: string; end_session_endpoint?: string; revocation_endpoint?: string };
type Tokens = { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number; refresh_expires_in?: number };
type SessionData = { a: string; r: string | null; e: number; s: string; n: string; m: string | null; ro: string[]; x: number };
type Pending = { state: string; verifier: string; nonce: string; returnTo: string; x: number };

/** How long the answer to a refresh is shared: calls sent before the browser had the new cookie still carry the old one. */
const SHARE_MS = 30_000;
const KEYCLOAK_MS = 10_000;
/** How long one copy may hold a session's refresh, and how long the others wait for it. */
const LOCK_MS = KEYCLOAK_MS + 5_000;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const CHUNK = 3800;
const MAX_CHUNKS = 4;
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(text: string): Uint8Array {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "="));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
function random(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}
function claims(jwt: string): Record<string, unknown> {
  try {
    return JSON.parse(dec.decode(fromB64url(jwt.split(".")[1] ?? ""))) as Record<string, unknown>;
  } catch {
    return {};
  }
}
/** A place on this site only. Judged by the address a browser makes of it: browsers drop tabs and turn "\" into "/". */
function safePath(path: string | null): string {
  const here = "http://here.invalid";
  if (!path?.startsWith("/") || !URL.canParse(path, here)) return "/";
  const url = new URL(path, here);
  const clean = url.pathname + url.search + url.hash;
  return url.origin === here && !clean.startsWith("//") ? clean : "/";
}
function parseCookies(header: string | null): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const value = part.slice(i + 1).trim();
    try {
      map.set(part.slice(0, i).trim(), decodeURIComponent(value));
    } catch {
      map.set(part.slice(0, i).trim(), value); // another tool's cookie, such as "50%"
    }
  }
  return map;
}
function problem(status: number, title: string): Response {
  return new Response(JSON.stringify({ type: "about:blank", title, status }), { status, headers: { "content-type": "application/problem+json", "cache-control": "no-store" } });
}

export function createBffHandler(config: BffConfig): (request: Request) => Promise<Response> {
  const enabled = Boolean(config.issuer && config.apiUrl);
  if (enabled && (!config.sessionSecret || config.sessionSecret.length < 32)) {
    throw new Error("BFF_SESSION_SECRET must be set (at least 32 characters) when sign-in is on");
  }
  let keyPromise: Promise<CryptoKey> | null = null;
  let endpointsPromise: Promise<Endpoints> | null = null;

  const key = () =>
    (keyPromise ??= crypto.subtle.digest("SHA-256", enc.encode(config.sessionSecret ?? "")).then((raw) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])));

  /** `place` ties the text to where it is kept: moved to another key, it no longer opens. */
  async function seal(value: unknown, place = ""): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(place) }, await key(), enc.encode(JSON.stringify(value))));
    const out = new Uint8Array(iv.length + data.length);
    out.set(iv);
    out.set(data, iv.length);
    return b64url(out);
  }
  async function open<T>(sealed: string, place = ""): Promise<T | null> {
    try {
      const bytes = fromB64url(sealed);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: enc.encode(place) }, await key(), bytes.slice(12));
      return JSON.parse(dec.decode(plain)) as T;
    } catch {
      return null;
    }
  }

  function endpoints(): Promise<Endpoints> {
    if (!config.issuer) return Promise.reject(new Error("Sign-in is not configured"));
    const realm = config.issuer.replace(/\/$/, "").split("/").pop() ?? "";
    const url = config.internalUrl ? `${config.internalUrl.replace(/\/$/, "")}/realms/${realm}/.well-known/openid-configuration` : `${config.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
    endpointsPromise ??= fetch(url, { signal: AbortSignal.timeout(KEYCLOAK_MS) }).then(async (r) => {
      if (!r.ok) throw new Error(`OpenID discovery failed (${r.status})`);
      return (await r.json()) as Endpoints;
    });
    return endpointsPromise.catch((e: unknown) => {
      endpointsPromise = null;
      throw e;
    });
  }

  function origin(request: Request): string {
    if (config.appUrl) return config.appUrl.replace(/\/$/, "");
    const url = new URL(request.url);
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? url.protocol.replace(":", "");
    const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ?? request.headers.get("host") ?? url.host;
    return `${proto}://${host}`;
  }
  const isSecure = (request: Request) => origin(request).startsWith("https://");
  // __Host- cookies need Secure; on plain http (local development) fall back to an ordinary name.
  const name = (request: Request, suffix: string) => `${isSecure(request) ? "__Host-" : ""}${config.cookieName}${suffix}`;
  function cookie(request: Request, n: string, value: string, maxAge: number): string {
    return `${n}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isSecure(request) ? "; Secure" : ""}`;
  }

  async function readSession(request: Request): Promise<SessionData | null> {
    const jar = parseCookies(request.headers.get("cookie"));
    let sealed = "";
    for (let i = 0; i < MAX_CHUNKS; i++) {
      const part = jar.get(name(request, `.${i}`));
      if (part === undefined) break;
      sealed += part;
    }
    if (!sealed) return null;
    const s = await open<SessionData>(sealed);
    return s && s.x > Date.now() ? s : null;
  }
  async function sessionCookies(request: Request, s: SessionData | null): Promise<string[]> {
    const out: string[] = [];
    const sealed = s ? await seal(s) : "";
    const maxAge = s ? Math.max(60, Math.floor((s.x - Date.now()) / 1000)) : 0;
    const parts = sealed ? sealed.match(new RegExp(`.{1,${CHUNK}}`, "g")) ?? [] : [];
    if (parts.length > MAX_CHUNKS) throw new Error("Session too large for cookies");
    for (let i = 0; i < MAX_CHUNKS; i++) {
      out.push(i < parts.length ? cookie(request, name(request, `.${i}`), parts[i]!, maxAge) : cookie(request, name(request, `.${i}`), "", 0));
    }
    return out;
  }

  /** The store sees a hash of the id, so reading the store does not give anyone a usable cookie. */
  async function placeOf(id: string): Promise<string> {
    return `pi:session:${config.cookieName}:${b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(id))))}`;
  }
  const idOf = (request: Request) => parseCookies(request.headers.get("cookie")).get(name(request, ".id")) || null;
  const secondsLeft = (s: SessionData) => Math.max(60, Math.floor((s.x - Date.now()) / 1000));
  async function load(store: SessionStore, place: string): Promise<SessionData | null> {
    const sealed = await store.get(place), s = sealed ? await open<SessionData>(sealed, place) : null;
    return s && s.x > Date.now() ? s : null;
  }
  /** After a sign-in: always a new id, so an id planted in a browser before it is worth nothing. */
  async function startSession(request: Request, s: SessionData): Promise<string[]> {
    const store = config.sessions;
    if (!store) return sessionCookies(request, s);
    const id = random(), place = await placeOf(id), before = idOf(request);
    await store.set(place, await seal(s, place), s.x - Date.now());
    if (before) await store.delete(await placeOf(before)).catch(() => undefined);
    return [cookie(request, name(request, ".id"), id, secondsLeft(s)), ...(await sessionCookies(request, null))];
  }

  function fromTokens(t: Tokens, previous: SessionData | null): SessionData {
    const c = claims(t.access_token);
    const realm = c.realm_access as { roles?: unknown } | undefined;
    const now = Date.now();
    return {
      a: t.access_token,
      r: t.refresh_token ?? previous?.r ?? null,
      e: now + (t.expires_in ?? 300) * 1000,
      s: typeof c.sub === "string" ? c.sub : previous?.s ?? "",
      n: typeof c.name === "string" ? c.name : typeof c.preferred_username === "string" ? c.preferred_username : previous?.n ?? "",
      m: typeof c.email === "string" ? c.email : previous?.m ?? null,
      ro: Array.isArray(realm?.roles) ? realm.roles.filter((r): r is string => typeof r === "string") : previous?.ro ?? [],
      x: now + (t.refresh_expires_in && t.refresh_expires_in > 0 ? t.refresh_expires_in : 12 * 3600) * 1000,
    };
  }

  /** "refused": Keycloak said no for good (`invalid_grant`). "unavailable": it could not answer, so nothing is known. */
  async function tokenRequest(params: Record<string, string>): Promise<Tokens | "refused" | "unavailable"> {
    const body = new URLSearchParams({ client_id: config.clientId, ...params });
    if (config.clientSecret) body.set("client_secret", config.clientSecret);
    try {
      const res = await fetch((await endpoints()).token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(KEYCLOAK_MS) });
      if (res.ok) return (await res.json()) as Tokens;
      const { error } = (await res.json().catch(() => ({}))) as { error?: string };
      return error === "invalid_grant" ? "refused" : "unavailable";
    } catch {
      return "unavailable";
    }
  }

  /**
   * One refresh per refresh token. Keycloak accepts each token once, and a page sends several calls at the same time:
   * they all wait for the first refresh and share its answer. This is for sessions in the cookie, and in this server's
   * memory only: without a session store, one browser must stay on one copy of the app (session affinity).
   */
  type Refreshed = Tokens | "refused" | "unavailable";
  const refreshes = new Map<string, { answer: Promise<Refreshed>; until: number }>();
  function refresh(token: string): Promise<Refreshed> {
    const now = Date.now();
    for (const [t, r] of refreshes) if (r.until < now) refreshes.delete(t);
    const running = refreshes.get(token);
    if (running) return running.answer;
    const entry = { answer: tokenRequest({ grant_type: "refresh_token", refresh_token: token }), until: now + KEYCLOAK_MS + SHARE_MS };
    refreshes.set(token, entry);
    // An outage is asked about again by the next call.
    void entry.answer.then((r) => { if (r === "unavailable") refreshes.delete(token); });
    return entry.answer;
  }

  /**
   * The same promise with a store, for every copy of the app: one of them holds the lock and asks Keycloak, the others
   * wait for the session it writes. Calls in this copy share one wait.
   */
  const waits = new Map<string, Promise<SessionData | "refused" | "unavailable">>();
  async function renew(store: SessionStore, place: string, old: SessionData): Promise<SessionData | "refused" | "unavailable"> {
    const holder = random(16), lock = `${place}:refresh`, until = Date.now() + LOCK_MS;
    for (; Date.now() < until; await sleep(100)) {
      if (!(await store.lock(lock, holder, LOCK_MS))) {
        const s = await load(store, place);
        if (!s) return "refused";
        if (s.e !== old.e) return s;
        continue;
      }
      try {
        const s = await load(store, place);
        if (!s) return "refused";
        if (s.e !== old.e || !s.r) return s;
        const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: s.r });
        if (t === "unavailable") return t;
        if (t === "refused") { await store.delete(place); return t; }
        const next = fromTokens(t, s);
        if (await store.replace(place, await seal(next, place), next.x - Date.now())) return next;
        // Signed out while Keycloak was answering: end the new token too.
        await revoke(next.r);
        return "refused";
      } finally {
        await store.unlock(lock, holder).catch(() => undefined);
      }
    }
    return "unavailable";
  }
  async function storedSession(request: Request, store: SessionStore): Promise<{ session: SessionData | null; usable: boolean; setCookies: string[] }> {
    const id = idOf(request);
    if (!id) return { session: null, usable: false, setCookies: [] };
    const place = await placeOf(id), s = await load(store, place), ended = { session: null, usable: false, setCookies: [cookie(request, name(request, ".id"), "", 0)] };
    if (!s) return ended;
    if (s.e - Date.now() > 30_000) return { session: s, usable: true, setCookies: [] };
    if (!s.r) { await store.delete(place); return ended; }
    let wait = waits.get(place);
    if (!wait) {
      wait = renew(store, place, s).finally(() => waits.delete(place));
      waits.set(place, wait);
    }
    const next = await wait;
    if (next === "refused") return ended;
    if (next === "unavailable") return { session: s, usable: s.e > Date.now(), setCookies: [] };
    return { session: next, usable: true, setCookies: [cookie(request, name(request, ".id"), id, secondsLeft(next))] };
  }

  async function revoke(token: string | null | undefined): Promise<void> {
    const ep = await endpoints().catch(() => null);
    if (!token || !ep?.revocation_endpoint) return;
    const body = new URLSearchParams({ client_id: config.clientId, token, token_type_hint: "refresh_token" });
    if (config.clientSecret) body.set("client_secret", config.clientSecret);
    await fetch(ep.revocation_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(KEYCLOAK_MS) }).catch(() => undefined);
  }

  /** `usable` is false while Keycloak cannot be reached and the access token has run out: still signed in, no calls yet. */
  async function freshSession(request: Request): Promise<{ session: SessionData | null; usable: boolean; setCookies: string[] }> {
    if (config.sessions) return storedSession(request, config.sessions);
    const s = await readSession(request);
    if (!s) return { session: null, usable: false, setCookies: [] };
    if (s.e - Date.now() > 30_000) return { session: s, usable: true, setCookies: [] };
    if (!s.r) return { session: null, usable: false, setCookies: await sessionCookies(request, null) };
    const t = await refresh(s.r);
    if (t === "unavailable") return { session: s, usable: s.e > Date.now(), setCookies: [] };
    const next = t === "refused" ? null : fromTokens(t, s);
    return { session: next, usable: next !== null, setCookies: await sessionCookies(request, next) };
  }

  function withCookies(response: Response, cookies: string[]): Response {
    for (const c of cookies) response.headers.append("set-cookie", c);
    return response;
  }

  function csrfOk(request: Request): boolean {
    if (request.method === "GET" || request.method === "HEAD") return true;
    if (request.headers.get("x-pi-csrf") !== "1") return false;
    const o = request.headers.get("origin");
    return o === null || o === origin(request);
  }

  return async function handle(request: Request): Promise<Response> {
    try {
      return await answer(request);
    } catch (error) {
      if (!config.sessions) throw error;
      // The session store did not answer: nobody is signed out for that.
      console.error(JSON.stringify({ level: "error", msg: "bff", error: error instanceof Error ? error.message : String(error) }));
      return problem(503, "Sign-in cannot be checked right now. You are still signed in; try again in a moment.");
    }
  };

  async function answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/bff/, "");
    if (!csrfOk(request)) return problem(403, "Cross-site request refused");

    if (path === "/session") {
      if (!enabled) return Response.json({ enabled: false, signedIn: false }, { headers: { "cache-control": "no-store" } });
      const { session, setCookies } = await freshSession(request);
      const body = session
        ? { enabled: true, signedIn: true, subject: session.s, name: session.n, email: session.m, realmRoles: session.ro, expiresAt: session.x }
        : { enabled: true, signedIn: false };
      return withCookies(Response.json(body, { headers: { "cache-control": "no-store" } }), setCookies);
    }
    if (!enabled) return problem(503, "Sign-in is not configured");

    if (path === "/login" && request.method === "GET") {
      const ep = await endpoints().catch(() => null);
      if (!ep) return problem(503, "Sign-in is not reachable. Try again in a moment.");
      const verifier = random(48);
      const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(verifier))));
      const pending: Pending = { state: random(), verifier, nonce: random(), returnTo: safePath(url.searchParams.get("returnTo")), x: Date.now() + 10 * 60_000 };
      const auth = new URL(ep.authorization_endpoint);
      auth.search = new URLSearchParams({
        client_id: config.clientId,
        response_type: "code",
        scope: "openid profile email",
        redirect_uri: `${origin(request)}/bff/callback`,
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: pending.state,
        nonce: pending.nonce,
      }).toString();
      const res = new Response(null, { status: 302, headers: { location: auth.toString(), "cache-control": "no-store" } });
      return withCookies(res, [cookie(request, name(request, ".auth"), await seal(pending), 600)]);
    }

    if (path === "/callback" && request.method === "GET") {
      const pendingCookie = parseCookies(request.headers.get("cookie")).get(name(request, ".auth"));
      const pending = pendingCookie ? await open<Pending>(pendingCookie) : null;
      const clear = cookie(request, name(request, ".auth"), "", 0);
      const fail = (reason: string) => withCookies(new Response(null, { status: 302, headers: { location: `/?signin=failed&reason=${encodeURIComponent(reason)}` } }), [clear]);
      if (url.searchParams.get("error")) return fail(url.searchParams.get("error") ?? "error");
      if (!pending || pending.x < Date.now() || url.searchParams.get("state") !== pending.state) return fail("state");
      const t = await tokenRequest({ grant_type: "authorization_code", code: url.searchParams.get("code") ?? "", redirect_uri: `${origin(request)}/bff/callback`, code_verifier: pending.verifier });
      if (t === "refused") return fail("token");
      if (t === "unavailable") return fail("unavailable");
      // The ID token came straight from the token endpoint over TLS (OIDC Core 3.1.3.7); check it belongs to this login.
      if (t.id_token && claims(t.id_token).nonce !== pending.nonce) return fail("nonce");
      let cookies: string[];
      try {
        cookies = await startSession(request, fromTokens(t, null));
      } catch {
        return fail("unavailable");
      }
      const res = new Response(null, { status: 302, headers: { location: pending.returnTo, "cache-control": "no-store" } });
      return withCookies(res, [clear, ...cookies]);
    }

    if (path === "/logout" && request.method === "POST") {
      const store = config.sessions, id = store ? idOf(request) : null, place = id ? await placeOf(id) : null;
      // Deleted first, so no other call can use it; a store that is away must not keep anyone from signing out here.
      const s = store ? (place ? await load(store, place).catch(() => null) : null) : await readSession(request);
      if (store && place) await store.delete(place).catch((error: unknown) => console.error(JSON.stringify({ level: "error", msg: "session not deleted; it ends by itself", error: String(error) })));
      const ep = await endpoints().catch(() => null);
      // A refresh shared a moment ago may have replaced this token: end the newest one, and never hand it out again.
      const shared = s?.r ? await refreshes.get(s.r)?.answer : undefined;
      const token = typeof shared === "object" ? shared.refresh_token ?? s?.r : s?.r;
      if (s?.r) refreshes.set(s.r, { answer: Promise.resolve("refused"), until: Date.now() + SHARE_MS });
      await revoke(token);
      const redirect = ep?.end_session_endpoint
        ? `${ep.end_session_endpoint}?${new URLSearchParams({ client_id: config.clientId, post_logout_redirect_uri: `${origin(request)}/` })}`
        : "/";
      return withCookies(Response.json({ redirect }, { headers: { "cache-control": "no-store" } }), [...(store ? [cookie(request, name(request, ".id"), "", 0)] : []), ...(await sessionCookies(request, null))]);
    }

    if (path.startsWith("/api/")) {
      const { session, usable, setCookies } = await freshSession(request);
      if (!session) return withCookies(problem(401, "Your session has ended. Sign in again."), setCookies);
      if (!usable) return problem(503, "Sign-in cannot be checked right now. You are still signed in; try again in a moment.");
      const target = `${(config.apiUrl ?? "").replace(/\/$/, "")}${path.slice(4)}${url.search}`;
      const headers = new Headers({ authorization: `Bearer ${session.a}` });
      for (const h of ["accept", "content-type", "idempotency-key", "if-match", "x-correlation-id"]) {
        const v = request.headers.get(h);
        if (v) headers.set(h, v);
      }
      // The caller's address as the ingress reported it, so the API's per-address limits count people, not this server.
      // The API believes it only from trusted proxies (TRUSTED_PROXIES); per-account limits do not depend on it.
      const forwardedFor = request.headers.get("x-forwarded-for");
      if (forwardedFor) headers.set("x-forwarded-for", forwardedFor);
      let upstream: Response;
      try {
        upstream = await fetch(target, {
          method: request.method,
          headers,
          body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer(),
          redirect: "manual",
        });
      } catch {
        return withCookies(problem(502, "The service is not reachable"), setCookies);
      }
      const out = new Headers({ "cache-control": "no-store" });
      for (const h of ["content-type", "etag", "content-disposition", "x-correlation-id", "location", "retry-after", "x-next-cursor"]) {
        const v = upstream.headers.get(h);
        if (v) out.set(h, v);
      }
      // Answers are never kept, except files the API itself marks as unchanging (a published product's 3D model).
      const keep = upstream.headers.get("cache-control");
      if (upstream.ok && keep?.startsWith("private,") && keep.includes("immutable")) out.set("cache-control", keep);
      return withCookies(new Response(upstream.body, { status: upstream.status, headers: out }), setCookies);
    }

    return problem(404, "Not found");
  }
}
