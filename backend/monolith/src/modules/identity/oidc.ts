import { createPublicKey, verify as verifySignature, type JsonWebKeyInput, type KeyObject } from "node:crypto";

/**
 * OpenID Connect access-token verification (ADR-004: Keycloak). Uses only node:crypto — no JWT library.
 * Checks signature (RS256 / PS256 / ES256 from the issuer's JWKS), issuer, audience, expiry and not-before.
 */

export type TokenClaims = {
  iss: string;
  sub: string;
  aud?: string | string[];
  azp?: string;
  exp: number;
  nbf?: number;
  iat?: number;
  name?: string;
  preferred_username?: string;
  email?: string;
  realm_access?: { roles?: string[] };
  [claim: string]: unknown;
};

export class TokenError extends Error {}

type Jwk = JsonWebKeyInput["key"] & { kid?: string; use?: string; alg?: string };
type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const ALGORITHMS: Record<string, { hash: string; options: Partial<{ padding: number; saltLength: number; dsaEncoding: "ieee-p1363" }> }> = {
  RS256: { hash: "sha256", options: {} },
  PS256: { hash: "sha256", options: { padding: 6 /* RSA_PKCS1_PSS_PADDING */, saltLength: 32 } },
  ES256: { hash: "sha256", options: { dsaEncoding: "ieee-p1363" } },
};

function b64url(part: string): Buffer {
  return Buffer.from(part, "base64url");
}

function decodeJson<T>(part: string, what: string): T {
  try {
    return JSON.parse(b64url(part).toString("utf8")) as T;
  } catch {
    throw new TokenError(`Malformed token ${what}`);
  }
}

/** The sign-in service could not be asked, so the token is neither good nor bad (503, never a sign-out). */
export class IdentityUnavailable extends Error {}

/** With known keys, how long to wait after a failed refresh, and how old those keys may get. */
const RETRY_MS = 30_000;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;
/** A sign-in service that accepts the connection and never answers must not hold requests. */
export const fetchKeys: typeof fetch = (url) => fetch(url, { signal: AbortSignal.timeout(5_000) });

/** Fetches and caches one issuer's signing keys. Refreshes on an unknown key id, at most once a minute. */
export class JwksCache {
  private keys = new Map<string, KeyObject>();
  private fetchedAt = 0;
  private jwksUri: string | null = null;
  private refreshing: Promise<void> | null = null;
  private retryAt = 0;
  private readonly issuer: string;
  private readonly fetcher: Fetcher;
  private readonly ttlMs: number;

  private readonly discoveryBase: string;

  /** `internalBaseUrl` reaches the same issuer from inside the cluster (e.g. http://keycloak:8080) when its public URL does not resolve there. */
  constructor(issuer: string, fetcher: Fetcher = fetchKeys, ttlMs = 10 * 60 * 1000, internalBaseUrl: string | null = null) {
    this.issuer = issuer.replace(/\/$/, "");
    this.fetcher = fetcher;
    this.ttlMs = ttlMs;
    this.discoveryBase = internalBaseUrl ? this.issuer.replace(new URL(this.issuer).origin, internalBaseUrl.replace(/\/$/, "")) : this.issuer;
  }

  /**
   * Known keys keep working when the sign-in service does not answer (a restart, a network fault), for at most a day:
   * keys change rarely, and a key withdrawn on purpose stops working at the first refresh that succeeds.
   */
  async key(kid: string | undefined): Promise<KeyObject> {
    const now = Date.now();
    const age = now - this.fetchedAt;
    const known = this.find(kid);
    const wanted = age > this.ttlMs || (kid !== undefined && !known && age > 60_000);
    if (wanted && (!known || now >= this.retryAt)) {
      try {
        await (this.refreshing ??= this.refresh().finally(() => { this.refreshing = null; }));
      } catch (error) {
        this.retryAt = Date.now() + RETRY_MS;
        if (known && age < MAX_STALE_MS) return known;
        throw new IdentityUnavailable(error instanceof Error ? error.message : "Keys could not be fetched");
      }
    }
    const found = this.find(kid);
    if (!found) throw new TokenError("Signing key not found");
    return found;
  }

  private find(kid: string | undefined): KeyObject | undefined {
    return kid ? this.keys.get(kid) : this.keys.size === 1 ? [...this.keys.values()][0] : undefined;
  }

  private async refresh(): Promise<void> {
    if (!this.jwksUri) {
      const res = await this.fetcher(`${this.discoveryBase}/.well-known/openid-configuration`);
      if (!res.ok) throw new TokenError(`Issuer discovery failed (${res.status})`);
      const doc = (await res.json()) as { jwks_uri?: string; issuer?: string };
      if (doc.issuer?.replace(/\/$/, "") !== this.issuer || !doc.jwks_uri) throw new TokenError("Issuer discovery document does not match");
      this.jwksUri = doc.jwks_uri;
    }
    const res = await this.fetcher(this.jwksUri);
    if (!res.ok) throw new TokenError(`Key download failed (${res.status})`);
    const { keys = [] } = (await res.json()) as { keys?: Jwk[] };
    const next = new Map<string, KeyObject>();
    keys.forEach((jwk, i) => {
      if (jwk.use && jwk.use !== "sig") return;
      try {
        next.set(jwk.kid ?? `key-${i}`, createPublicKey({ key: jwk, format: "jwk" }));
      } catch {
        /* skip keys node cannot use */
      }
    });
    this.keys = next;
    this.fetchedAt = Date.now();
  }
}

export class OidcVerifier {
  readonly issuer: string;
  private readonly audience: string;
  private readonly jwks: JwksCache;
  private readonly clockSkewS: number;

  constructor(options: { issuer: string; audience: string; fetcher?: Fetcher; clockSkewS?: number; internalBaseUrl?: string | null }) {
    this.issuer = options.issuer.replace(/\/$/, "");
    this.audience = options.audience;
    this.jwks = new JwksCache(this.issuer, options.fetcher, undefined, options.internalBaseUrl ?? null);
    this.clockSkewS = options.clockSkewS ?? 30;
  }

  /** Issuer of a token without trusting it — used only to pick which verifier to run. */
  static peekIssuer(token: string): string | null {
    const payload = token.split(".")[1];
    if (!payload) return null;
    try {
      const iss = (JSON.parse(b64url(payload).toString("utf8")) as { iss?: unknown }).iss;
      return typeof iss === "string" ? iss.replace(/\/$/, "") : null;
    } catch {
      return null;
    }
  }

  async verify(token: string, nowS = Math.floor(Date.now() / 1000)): Promise<TokenClaims> {
    const parts = token.split(".");
    if (parts.length !== 3) throw new TokenError("Malformed token");
    const [h, p, s] = parts as [string, string, string];
    const header = decodeJson<{ alg?: string; kid?: string; typ?: string }>(h, "header");
    const alg = header.alg ? ALGORITHMS[header.alg] : undefined;
    if (!alg) throw new TokenError(`Algorithm not allowed: ${header.alg ?? "none"}`);
    const key = await this.jwks.key(header.kid);
    const ok = verifySignature(alg.hash, Buffer.from(`${h}.${p}`), { key, ...alg.options }, b64url(s));
    if (!ok) throw new TokenError("Invalid signature");

    const claims = decodeJson<TokenClaims>(p, "payload");
    if (claims.iss?.replace(/\/$/, "") !== this.issuer) throw new TokenError("Wrong issuer");
    const audiences = Array.isArray(claims.aud) ? claims.aud : claims.aud ? [claims.aud] : [];
    if (!audiences.includes(this.audience)) throw new TokenError("Wrong audience");
    if (typeof claims.exp !== "number" || claims.exp + this.clockSkewS < nowS) throw new TokenError("Token expired");
    if (typeof claims.nbf === "number" && claims.nbf - this.clockSkewS > nowS) throw new TokenError("Token not yet valid");
    if (typeof claims.sub !== "string" || claims.sub === "") throw new TokenError("Token has no subject");
    return claims;
  }
}
