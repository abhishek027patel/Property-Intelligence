"use client";

import { useSyncExternalStore } from "react";
import { createSessionClient, type Session } from "@pi/web-auth/session";
import { SIGN_IN_ENABLED, usingApi } from "@/lib/config";

/** One customer account for both applications (SSOT 137.1). Tokens stay in an HttpOnly cookie on this app's server. */
const client = createSessionClient({ enabled: SIGN_IN_ENABLED });

/** Development identity for an API running with AUTH_MODE=dev-header. */
export const DEV_CUSTOMER = { id: "dev-customer-1", name: "Sample customer (development)" };

export type Who = { loading: boolean; signedIn: boolean; name: string; canSignIn: boolean };
const snapshot = (): Session | null | undefined => (client.loaded() ? client.currentSession() : undefined);

export function useWho(): Who {
  const session = useSyncExternalStore(client.subscribe, snapshot, () => undefined);
  if (!SIGN_IN_ENABLED) return { loading: false, signedIn: true, name: usingApi ? DEV_CUSTOMER.name : "Sample mode", canSignIn: false };
  return { loading: session === undefined, signedIn: !!session, name: session?.name ?? "", canSignIn: true };
}

export const signIn = client.signIn;
export const signOut = client.signOut;
