import * as AuthSession from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { kit } from "./config";
import { KEYS, secure } from "./secure";
import { tokensFrom } from "./session-core";
import { accessToken, endSession, loadTokens, onSignedOut, storeTokens } from "./tokens";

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
 * The session itself lives in tokens.ts, shared with the background upload task.
 */
function KeycloakAuth({ children }: { children: ReactNode }) {
  const { issuer, scheme, clientId } = kit();
  const discovery = AuthSession.useAutoDiscovery(issuer ?? "");
  const redirectUri = AuthSession.makeRedirectUri({ scheme, path: "auth/callback" });
  // After this phone was removed from an account, the browser may not sign in by itself: the password is asked for.
  const [fresh, setFresh] = useState(false);
  const [request, , promptAsync] = AuthSession.useAuthRequest(
    { clientId, redirectUri, scopes: ["openid", "profile", "email", "offline_access"], usePKCE: true, ...(fresh ? { prompt: AuthSession.Prompt.Login } : {}) },
    discovery,
  );
  const [status, setStatus] = useState<AuthState["status"]>("loading");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([loadTokens(), secure.get(KEYS.fresh)]).then(([t, f]) => {
      setFresh(f !== null);
      setStatus(t ? "signed-in" : "signed-out");
    });
    return onSignedOut((why) => {
      void secure.get(KEYS.fresh).then((f) => setFresh(f !== null));
      setNotice(why);
      setStatus("signed-out");
    });
  }, []);

  const signOut = useCallback((why?: string) => endSession(why ?? null), []);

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
        { clientId, code: result.params.code ?? "", redirectUri, extraParams: { code_verifier: request.codeVerifier } },
        discovery,
      );
      await storeTokens(tokensFrom(r, Date.now()));
      await secure.remove(KEYS.fresh);
      setFresh(false);
      setStatus("signed-in");
    } catch {
      setNotice("Sign-in did not finish. Try again.");
    }
  }, [clientId, discovery, promptAsync, redirectUri, request]);

  const value = useMemo<AuthState>(() => ({ status, notice, signIn, signOut, accessToken }), [status, notice, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Sign-in for the configured app; in sample mode there is none. */
export function AuthProvider({ children }: { children: ReactNode }) {
  return kit().sampleMode ? <SampleAuth>{children}</SampleAuth> : <KeycloakAuth>{children}</KeycloakAuth>;
}
