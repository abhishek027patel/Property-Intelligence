/**
 * Browser side of the BFF sign-in (see bff.ts). Holds no tokens: it only knows who is signed in, from /bff/session.
 * Sign-in and sign-out go through the app's own server; API calls go through /bff/api with the HttpOnly cookie.
 */

export type Session = {
  subject: string;
  name: string;
  email: string | null;
  /** Realm roles exactly as in the token; each app keeps only the roles it knows. */
  realmRoles: string[];
  /** When the sign-in ends unless renewed (ms). */
  expiresAt: number;
};

export type SessionClient = {
  enabled: boolean;
  currentSession(): Session | null;
  /** True once /bff/session has answered at least once. */
  loaded(): boolean;
  subscribe(listener: () => void): () => void;
  refresh(): Promise<Session | null>;
  signIn(returnTo?: string): Promise<void>;
  signOut(): Promise<void>;
};

/** Header every non-GET call to /bff must send (cross-site request forgery check). */
export const CSRF_HEADERS: Record<string, string> = { "x-pi-csrf": "1" };

function safePath(path: string): string {
  return path.startsWith("/") && !path.startsWith("//") ? path : "/";
}

export function createSessionClient(config: { enabled: boolean; basePath?: string }): SessionClient {
  const base = config.basePath ?? "/bff";
  const listeners = new Set<() => void>();
  let session: Session | null = null;
  let done = false;
  let inflight: Promise<Session | null> | null = null;

  const notify = () => listeners.forEach((l) => l());

  async function refresh(): Promise<Session | null> {
    if (!config.enabled || typeof window === "undefined") return null;
    inflight ??= fetch(`${base}/session`, { credentials: "same-origin", cache: "no-store" })
      .then(async (r) => {
        // Not an answer about the session: what was known stays.
        if (!r.ok) throw new Error(`session ${r.status}`);
        const body = (await r.json()) as Partial<Session> & { signedIn?: boolean };
        const next: Session | null = body.signedIn
          ? { subject: body.subject ?? "", name: body.name ?? "", email: body.email ?? null, realmRoles: body.realmRoles ?? [], expiresAt: body.expiresAt ?? 0 }
          : null;
        const first = !done;
        const changed = JSON.stringify(next) !== JSON.stringify(session);
        if (changed) session = next;
        done = true;
        if (changed || first) notify();
        return session;
      })
      .catch(() => {
        done = true;
        return session;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  return {
    enabled: config.enabled,
    currentSession: () => session,
    loaded: () => done,
    subscribe(listener) {
      listeners.add(listener);
      if (!done && !inflight) void refresh();
      return () => listeners.delete(listener);
    },
    refresh,
    async signIn(returnTo = typeof window === "undefined" ? "/" : window.location.pathname + window.location.search) {
      window.location.assign(`${base}/login?returnTo=${encodeURIComponent(safePath(returnTo))}`);
    },
    async signOut() {
      const res = await fetch(`${base}/logout`, { method: "POST", credentials: "same-origin", headers: CSRF_HEADERS }).catch(() => null);
      const body = res?.ok ? ((await res.json()) as { redirect?: string }) : {};
      session = null;
      notify();
      window.location.assign(body.redirect ?? "/");
    },
  };
}
