import * as AuthSession from "expo-auth-session";
import { randomUUID } from "expo-crypto";
import { joinUrl } from "./api-core";
import { kit } from "./config";
import { checkInBody } from "./device";
import { KEYS, secure } from "./secure";
import { needsRefresh, parseTokens, tokensFrom, type Tokens } from "./session-core";

/**
 * The signed-in session, outside React, so the screens and the background upload task share one copy: one refresh
 * at a time (Keycloak rotates refresh tokens, each can be used once) and one place that signs out.
 */
let discovery: AuthSession.DiscoveryDocument | null = null;
let current: Tokens | null | undefined;
let refreshing: Promise<Tokens | null> | null = null;
const signedOutListeners = new Set<(why: string | null) => void>();

export async function getDiscovery(): Promise<AuthSession.DiscoveryDocument | null> {
  const issuer = kit().issuer;
  if (discovery || !issuer) return discovery;
  try {
    discovery = await AuthSession.fetchDiscoveryAsync(issuer);
  } catch {
    discovery = null;
  }
  return discovery;
}

export async function loadTokens(): Promise<Tokens | null> {
  if (current === undefined) current = parseTokens(await secure.get(KEYS.tokens));
  return current;
}

export async function storeTokens(t: Tokens | null): Promise<void> {
  current = t;
  if (t) await secure.set(KEYS.tokens, JSON.stringify(t));
  else await secure.remove(KEYS.tokens);
}

/**
 * Forget the session on this phone and revoke the refresh token (best effort). Everyone listening is told why. When the
 * person chose it, the server first forgets where to send this phone's messages, so the next one does not get them.
 */
export async function endSession(why: string | null): Promise<void> {
  const tokens = await loadTokens(), refreshToken = tokens?.refreshToken, { apiUrl } = kit();
  if (why === null && tokens && apiUrl) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 3000);
    await fetch(joinUrl(apiUrl, "/v1/me/devices"), {
      method: "POST", signal: stop.signal, body: JSON.stringify(await checkInBody()),
      headers: { authorization: `Bearer ${tokens.accessToken}`, "content-type": "application/json", "idempotency-key": randomUUID() },
    }).catch(() => undefined);
    clearTimeout(timer);
  }
  await storeTokens(null);
  for (const fn of signedOutListeners) fn(why);
  const d = await getDiscovery();
  if (refreshToken && d) {
    await AuthSession.revokeAsync({ token: refreshToken, clientId: kit().clientId, tokenTypeHint: AuthSession.TokenTypeHint.RefreshToken }, d).catch(() => undefined);
  }
}

export function onSignedOut(fn: (why: string | null) => void): () => void {
  signedOutListeners.add(fn);
  return () => signedOutListeners.delete(fn);
}

/** A valid access token, refreshed a minute before expiry; null (and signed out) when that is no longer possible. */
export async function accessToken(): Promise<string | null> {
  const t = await loadTokens();
  if (!t) return null;
  if (!needsRefresh(t, Date.now())) return t.accessToken;
  const d = await getDiscovery();
  if (!t.refreshToken || !d) {
    if (!d) return null; // offline: keep the session, try again later
    await endSession("Your sign-in has expired. Sign in again.");
    return null;
  }
  refreshing ??= AuthSession.refreshAsync({ clientId: kit().clientId, refreshToken: t.refreshToken }, d)
    .then(async (r) => {
      const next = tokensFrom(r, Date.now(), t);
      await storeTokens(next);
      return next;
    })
    .catch(async (e: unknown) => {
      // A network failure keeps the session; a refused refresh token ends it.
      if (e instanceof Error && /network|fetch|timed out/i.test(e.message)) return null;
      await endSession("Your sign-in has expired. Sign in again.");
      return null;
    })
    .finally(() => {
      refreshing = null;
    });
  return (await refreshing)?.accessToken ?? null;
}
