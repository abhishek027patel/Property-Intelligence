/** Sign-in tokens kept on the phone (in the OS keychain / keystore via expo-secure-store). */
export type Tokens = {
  accessToken: string;
  refreshToken: string | null;
  idToken: string | null;
  /** Milliseconds since epoch. */
  expiresAt: number;
};

/** What the token endpoint returns, in expo-auth-session's shape (seconds). */
export type TokenFields = { accessToken: string; refreshToken?: string | null; idToken?: string | null; expiresIn?: number | null; issuedAt?: number | null };

/** Keycloak's default access-token life is 5 minutes; assume that when the server does not say. */
const DEFAULT_LIFETIME_S = 300;

export function tokensFrom(r: TokenFields, nowMs: number, previous?: Tokens | null): Tokens {
  const issued = r.issuedAt ? r.issuedAt * 1000 : nowMs;
  return {
    accessToken: r.accessToken,
    // Keycloak rotates refresh tokens; keep the old one only if the server did not send a new one.
    refreshToken: r.refreshToken ?? previous?.refreshToken ?? null,
    idToken: r.idToken ?? previous?.idToken ?? null,
    expiresAt: issued + (r.expiresIn ?? DEFAULT_LIFETIME_S) * 1000,
  };
}

/** Refresh a minute early, so a request never leaves with a token that expires on the way. */
export const needsRefresh = (t: Tokens, nowMs: number, skewMs = 60_000) => t.expiresAt - skewMs <= nowMs;

export function parseTokens(raw: string | null): Tokens | null {
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as Partial<Tokens>;
    return typeof t.accessToken === "string" && typeof t.expiresAt === "number"
      ? { accessToken: t.accessToken, refreshToken: t.refreshToken ?? null, idToken: t.idToken ?? null, expiresAt: t.expiresAt }
      : null;
  } catch {
    return null;
  }
}
