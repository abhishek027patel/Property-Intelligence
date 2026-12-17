import * as AuthSession from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { config, sampleMode } from "./config";
import { KEYS, secure } from "./secure";
import { needsRefresh, parseTokens, tokensFrom, type Tokens } from "./session-core";

WebBrowser.maybeCompleteAuthSession();

export type AuthState = {
  status: "loading" | "signed-out" | "signed-in" | "sample";
  /** Why the person was signed out, when it was not their choice (expired, device removed). */
  notice: string | null;
  signIn: () => Promise<void>;
  signOut: (notice?: string) => Promise<void>;
  /** A valid access token, refreshed when needed; null when signed out. */
  accessToken: () => Promise<string | null>;
};

const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth outside AuthProvider");
  return value;
}

/** Sample mode: no sign-in, no network. */
function SampleAuth({ children }: { children: ReactNode }) {
  const value = useMemo<AuthState>(() => ({ status: "sample", notice: null, signIn: async () => {}, signOut: async () => {}, accessToken: async () => null }), []);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * Keycloak sign-in (ADR-004, SSOT 141.5 #1): Authorization Code + PKCE in the system browser, tokens in secure
 * storage, refresh with rotation, and the refresh token revoked on sign-out (a lost phone can be removed in Settings).
 */
function KeycloakAuth({ children }: { children: ReactNode }) {
  const issuer = config.issuer ?? "";
  const discovery = AuthSession.useAutoDiscovery(issuer);
  const redirectUri = AuthSession.makeRedirectUri({ scheme: config.scheme, path: "auth/callback" });
  const [request, , promptAsync] = AuthSession.useAuthRequest(
    { clientId: config.clientId, redirectUri, scopes: ["openid", "profile", "email", "offline_access"], usePKCE: true },
    discovery,
  );
  const [status, setStatus] = useState<AuthState["status"]>("loading");
  const [notice, setNotice] = useState<string | null>(null);
  const tokens = useRef<Tokens | null>(null);
  const refreshing = useRef<Promise<Tokens | null> | null>(null);

  useEffect(() => {
    void secure.get(KEYS.tokens).then((raw) => {
      tokens.current = parseTokens(raw);
      setStatus(tokens.current ? "signed-in" : "signed-out");
    });
  }, []);

  const store = useCallback(async (t: Tokens | null) => {
    tokens.current = t;
    if (t) await secure.set(KEYS.tokens, JSON.stringify(t));
    else await secure.remove(KEYS.tokens);
  }, []);

  const signOut = useCallback(
    async (why?: string) => {
      const refreshToken = tokens.current?.refreshToken;
      await store(null);
      setNotice(why ?? null);
      setStatus("signed-out");
      if (refreshToken && discovery) {
        // Best effort: the phone forgets its tokens either way.
        await AuthSession.revokeAsync({ token: refreshToken, clientId: config.clientId, tokenTypeHint: AuthSession.TokenTypeHint.RefreshToken }, discovery).catch(() => undefined);
      }
    },
    [discovery, store],
  );

  const signIn = useCallback(async () => {
    if (!request || !discovery) return;
    setNotice(null);
    const result = await promptAsync();
    if (result.type !== "success" || !request.codeVerifier) {
      if (result.type === "error") setNotice(result.error?.message ?? "Sign-in did not finish.");
      return;
    }
    try {
      const r = await AuthSession.exchangeCodeAsync(
        { clientId: config.clientId, code: result.params.code ?? "", redirectUri, extraParams: { code_verifier: request.codeVerifier } },
        discovery,
      );
      await store(tokensFrom(r, Date.now()));
      setStatus("signed-in");
    } catch {
      setNotice("Sign-in did not finish. Try again.");
    }
  }, [discovery, promptAsync, redirectUri, request, store]);

  const accessToken = useCallback(async () => {
    const current = tokens.current;
    if (!current) return null;
    if (!needsRefresh(current, Date.now())) return current.accessToken;
    if (!current.refreshToken || !discovery) {
      await signOut("Your sign-in has expired. Sign in again.");
      return null;
    }
    // One refresh at a time: rotated refresh tokens can only be used once.
    refreshing.current ??= AuthSession.refreshAsync({ clientId: config.clientId, refreshToken: current.refreshToken }, discovery)
      .then(async (r) => {
        const next = tokensFrom(r, Date.now(), current);
        await store(next);
        return next;
      })
      .catch(async () => {
        await signOut("Your sign-in has expired. Sign in again.");
        return null;
      })
      .finally(() => {
        refreshing.current = null;
      });
    return (await refreshing.current)?.accessToken ?? null;
  }, [discovery, signOut, store]);

  const value = useMemo<AuthState>(() => ({ status, notice, signIn, signOut, accessToken }), [status, notice, signIn, signOut, accessToken]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const AuthProvider = sampleMode ? SampleAuth : KeycloakAuth;
