"use client";

import { useSyncExternalStore } from "react";
import { createSessionClient, type Session } from "@pi/web-auth/session";
import { SIGN_IN_ENABLED } from "@/lib/config";

/**
 * Vendor sign-in with the partner realm (pi-partners, its own Keycloak, ADR-005) through this app's server (/bff,
 * the Partner BFF of SSOT 41): tokens stay in an HttpOnly cookie and never reach browser JavaScript.
 */
const client = createSessionClient({ enabled: SIGN_IN_ENABLED });

export type Who =
  | { mode: "development"; loading: false; signedIn: true; id: string; name: string }
  | { mode: "sign-in"; loading: boolean; signedIn: boolean; id: string; name: string };

/** Development identity: a stable sample vendor id, so registration and leads work against a dev-header API. */
export const DEV_VENDOR = { id: "dev-vendor-1", name: "Sample vendor (development)" };

const snapshot = (): Session | null | undefined => (client.loaded() ? client.currentSession() : undefined);

export function useWho(): Who {
  const session = useSyncExternalStore(client.subscribe, snapshot, () => undefined);
  if (!SIGN_IN_ENABLED) return { mode: "development", loading: false, signedIn: true, ...DEV_VENDOR };
  return { mode: "sign-in", loading: session === undefined, signedIn: !!session, id: session?.subject ?? "", name: session?.name ?? "" };
}

export const signIn = client.signIn;
export const signOut = client.signOut;
