/**
 * OpenID Connect sign-in for browser apps (ADR-004: Keycloak): Authorization Code + PKCE, public client, no library.
 * Tokens live in sessionStorage (cleared when the tab closes) and are refreshed before they expire.
 * Claims read here only shape the screens; the API verifies every token.
 */

export type Session = {
  accessToken: string;
  refreshToken: string | null;
  idToken: string | null;
  expiresAt: number; // ms
  subject: string;
  name: string;
  email: string | null;
  /** Realm roles exactly as in the token; each app keeps only the roles it knows. */
  realmRoles: string[];
};

type Endpoints = { authorization_endpoint: string; token_endpoint: string; end_session_endpoint?: string };
type Tokens = { access_token: string; refresh_token?: string; id_token?: string; expires_in?: number };

export type OidcClient = {
  enabled: boolean;
  currentSession(): Session | null;
  subscribe(listener: () => void): () => void;
  signIn(returnTo?: string): Promise<void>;
  completeSignIn(params: URLSearchParams): Promise<string>;
  accessToken(): Promise<string | null>;
  signOut(): Promise<void>;
};

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  arr.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function random(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function tokenClaims(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(json, (c) => c.charCodeAt(0)))) as Record<string, unknown>;
}

function safePath(path: string): string {
  return path.startsWith("/") && !path.startsWith("//") ? path : "/";
}

export function createOidcClient(config: { issuer: string | null; clientId: string; storageKey: string; callbackPath?: string }): OidcClient {
  const SESSION_KEY = `${config.storageKey}.session`;
  const PENDING_KEY = `${config.storageKey}.pending`;
  const callbackPath = config.callbackPath ?? "/auth/callback";
  const listeners = new Set<() => void>();
  let cached: Session | null | undefined;
  let endpoints: Promise<Endpoints> | null = null;
  let refreshing: Promise<Session | null> | null = null;

  const redirectUri = () => `${window.location.origin}${callbackPath}`;

  function discovery(): Promise<Endpoints> {
    if (!config.issuer) return Promise.reject(new Error("Sign-in is not configured"));
    const issuer = config.issuer.replace(/\/$/, "");
    endpoints ??= fetch(`${issuer}/.well-known/openid-configuration`).then(async (r) => {
      if (!r.ok) throw new Error(`Sign-in service unavailable (${r.status})`);
      return (await r.json()) as Endpoints;
    });
    endpoints.catch(() => {
      endpoints = null;
    });
    return endpoints;
  }

  function toSession(t: Tokens, previous: Session | null): Session {
    const c = tokenClaims(t.access_token);
    const realm = (c.realm_access as { roles?: unknown } | undefined)?.roles;
    return {
      accessToken: t.access_token,
      refreshToken: t.refresh_token ?? previous?.refreshToken ?? null,
      idToken: t.id_token ?? previous?.idToken ?? null,
      expiresAt: Date.now() + (t.expires_in ?? 300) * 1000,
      subject: String(c.sub ?? ""),
      name: String(c.name ?? c.preferred_username ?? c.email ?? "Signed-in user"),
      email: typeof c.email === "string" ? c.email : null,
      realmRoles: Array.isArray(realm) ? realm.filter((r): r is string => typeof r === "string") : [],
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

  function currentSession(): Session | null {
    if (cached !== undefined) return cached;
    try {
      const raw = window.sessionStorage.getItem(SESSION_KEY);
      cached = raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      cached = null;
    }
    return cached;
  }

  async function tokenRequest(params: Record<string, string>): Promise<Response> {
    const ep = await discovery();
    return fetch(ep.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: config.clientId, ...params }) });
  }

  return {
    enabled: config.issuer !== null,
    currentSession,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async signIn(returnTo = window.location.pathname + window.location.search) {
      const ep = await discovery();
      const verifier = random(48);
      const state = random(16);
      const nonce = random(16);
      const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
      window.sessionStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, state, nonce, returnTo: safePath(returnTo) }));
      const url = new URL(ep.authorization_endpoint);
      url.search = new URLSearchParams({
        client_id: config.clientId,
        response_type: "code",
        scope: "openid profile email",
        redirect_uri: redirectUri(),
        state,
        nonce,
        code_challenge: challenge,
        code_challenge_method: "S256",
      }).toString();
      window.location.assign(url.toString());
    },

    async completeSignIn(params) {
      const raw = window.sessionStorage.getItem(PENDING_KEY);
      window.sessionStorage.removeItem(PENDING_KEY);
      if (params.get("error")) throw new Error(params.get("error_description") ?? params.get("error") ?? "Sign-in failed");
      if (!raw) throw new Error("Sign-in was not started from this tab. Try again.");
      const pending = JSON.parse(raw) as { verifier: string; state: string; nonce: string; returnTo: string };
      if (params.get("state") !== pending.state) throw new Error("Sign-in response did not match. Try again.");
      const code = params.get("code");
      if (!code) throw new Error("Sign-in response had no code.");
      const res = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(), code_verifier: pending.verifier });
      if (!res.ok) throw new Error(`Sign-in failed (${res.status})`);
      const tokens = (await res.json()) as Tokens;
      if (tokens.id_token && tokenClaims(tokens.id_token).nonce !== pending.nonce) throw new Error("Sign-in response did not match. Try again.");
      store(toSession(tokens, null));
      return pending.returnTo;
    },

    async accessToken() {
      const s = currentSession();
      if (!s) return null;
      if (s.expiresAt - Date.now() > 30_000) return s.accessToken;
      if (!s.refreshToken) {
        store(null);
        return null;
      }
      refreshing ??= (async () => {
        try {
          const res = await tokenRequest({ grant_type: "refresh_token", refresh_token: s.refreshToken ?? "" });
          if (!res.ok) {
            store(null);
            return null;
          }
          const next = toSession((await res.json()) as Tokens, s);
          store(next);
          return next;
        } catch {
          return null;
        } finally {
          refreshing = null;
        }
      })();
      return (await refreshing)?.accessToken ?? null;
    },

    async signOut() {
      const s = currentSession();
      store(null);
      try {
        const ep = await discovery();
        if (ep.end_session_endpoint) {
          const url = new URL(ep.end_session_endpoint);
          url.search = new URLSearchParams({ client_id: config.clientId, post_logout_redirect_uri: `${window.location.origin}/`, ...(s?.idToken ? { id_token_hint: s.idToken } : {}) }).toString();
          window.location.assign(url.toString());
          return;
        }
      } catch {
        /* fall through */
      }
      window.location.assign("/");
    },
  };
}
