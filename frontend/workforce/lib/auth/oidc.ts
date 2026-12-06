"use client";

import { knownRoles, type Role } from "@pi/domain/access";
import { OIDC_CLIENT_ID, OIDC_ISSUER } from "@/lib/config";

/**
 * Staff sign-in with Keycloak (ADR-004): OpenID Connect Authorization Code + PKCE, public client, no library.
 * Tokens live in sessionStorage (cleared when the tab closes) and are refreshed before they expire.
 * The API verifies every token; what the browser reads from the token is only used to shape the screens.
 */

export type Session = {
  accessToken: string;
  refreshToken: string | null;
  idToken: string | null;
  expiresAt: number; // ms
  subject: string;
  name: string;
  roles: Role[];
};

type Endpoints = { authorization_endpoint: string; token_endpoint: string; end_session_endpoint?: string };

const SESSION_KEY = "pi.workforce.session";
const PENDING_KEY = "pi.workforce.oidc.pending";
const listeners = new Set<() => void>();
let cached: Session | null | undefined;
let endpoints: Promise<Endpoints> | null = null;
let refreshing: Promise<Session | null> | null = null;

function discovery(): Promise<Endpoints> {
  if (!OIDC_ISSUER) return Promise.reject(new Error("Sign-in is not configured"));
  endpoints ??= fetch(`${OIDC_ISSUER}/.well-known/openid-configuration`).then(async (r) => {
    if (!r.ok) throw new Error(`Sign-in service unavailable (${r.status})`);
    return (await r.json()) as Endpoints;
  });
  return endpoints;
}

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  arr.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function random(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

function claims(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(json, (c) => c.charCodeAt(0)))) as Record<string, unknown>;
}

function toSession(t: { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number }, previous: Session | null): Session {
  const c = claims(t.access_token);
  const realm = (c.realm_access as { roles?: unknown } | undefined)?.roles;
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token ?? previous?.refreshToken ?? null,
    idToken: t.id_token ?? previous?.idToken ?? null,
    expiresAt: Date.now() + (t.expires_in ?? 300) * 1000,
    subject: String(c.sub ?? ""),
    name: String(c.name ?? c.preferred_username ?? c.sub ?? "Staff user"),
    roles: knownRoles(Array.isArray(realm) ? realm.filter((r): r is string => typeof r === "string") : []).filter((r) => r !== "customer"),
  };
}

function store(session: Session | null) {
  cached = session;
  try {
    if (session) window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable: session lasts until reload */
  }
  listeners.forEach((l) => l());
}

export function currentSession(): Session | null {
  if (cached !== undefined) return cached;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    cached = raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    cached = null;
  }
  return cached;
}

export function subscribeSession(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function signIn(returnTo = window.location.pathname + window.location.search): Promise<void> {
  const ep = await discovery();
  const verifier = random(48);
  const state = random(16);
  const nonce = random(16);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  window.sessionStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, state, nonce, returnTo: returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/" }));
  const url = new URL(ep.authorization_endpoint);
  url.search = new URLSearchParams({
    client_id: OIDC_CLIENT_ID,
    response_type: "code",
    scope: "openid profile email",
    redirect_uri: `${window.location.origin}/auth/callback`,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  window.location.assign(url.toString());
}

/** Finishes sign-in on /auth/callback. Returns the path to go back to. */
export async function completeSignIn(params: URLSearchParams): Promise<string> {
  const raw = window.sessionStorage.getItem(PENDING_KEY);
  window.sessionStorage.removeItem(PENDING_KEY);
  if (params.get("error")) throw new Error(params.get("error_description") ?? params.get("error") ?? "Sign-in failed");
  if (!raw) throw new Error("Sign-in was not started from this tab. Try again.");
  const pending = JSON.parse(raw) as { verifier: string; state: string; nonce: string; returnTo: string };
  if (params.get("state") !== pending.state) throw new Error("Sign-in response did not match. Try again.");
  const code = params.get("code");
  if (!code) throw new Error("Sign-in response had no code.");
  const ep = await discovery();
  const res = await fetch(ep.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", client_id: OIDC_CLIENT_ID, code, redirect_uri: `${window.location.origin}/auth/callback`, code_verifier: pending.verifier }),
  });
  if (!res.ok) throw new Error(`Sign-in failed (${res.status})`);
  const tokens = (await res.json()) as { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number };
  if (tokens.id_token && claims(tokens.id_token).nonce !== pending.nonce) throw new Error("Sign-in response did not match. Try again.");
  store(toSession(tokens, null));
  return pending.returnTo;
}

/** A valid access token, refreshing it if it expires within 30 seconds. Null = signed out. */
export async function accessToken(): Promise<string | null> {
  const s = currentSession();
  if (!s) return null;
  if (s.expiresAt - Date.now() > 30_000) return s.accessToken;
  if (!s.refreshToken) {
    store(null);
    return null;
  }
  refreshing ??= (async () => {
    try {
      const ep = await discovery();
      const res = await fetch(ep.token_endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "refresh_token", client_id: OIDC_CLIENT_ID, refresh_token: s.refreshToken ?? "" }),
      });
      if (!res.ok) {
        store(null);
        return null;
      }
      const next = toSession((await res.json()) as { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number }, s);
      store(next);
      return next;
    } finally {
      refreshing = null;
    }
  })();
  return (await refreshing)?.accessToken ?? null;
}

export async function signOut(): Promise<void> {
  const s = currentSession();
  store(null);
  try {
    const ep = await discovery();
    if (ep.end_session_endpoint) {
      const url = new URL(ep.end_session_endpoint);
      url.search = new URLSearchParams({ client_id: OIDC_CLIENT_ID, post_logout_redirect_uri: `${window.location.origin}/`, ...(s?.idToken ? { id_token_hint: s.idToken } : {}) }).toString();
      window.location.assign(url.toString());
    }
  } catch {
    window.location.assign("/");
  }
}
