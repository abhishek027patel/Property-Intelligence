"use client";

import { isStaff, knownRoles, type Role } from "@pi/domain/access";
import { createSessionClient, type Session as BaseSession } from "@pi/web-auth/session";
import { OIDC_ISSUER } from "@/lib/config";

/**
 * Staff sign-in with Keycloak realm pi-staff (ADR-004) through this app's server (/bff): tokens stay in an HttpOnly
 * cookie and never reach browser JavaScript. Shared implementation in @pi/web-auth.
 */

export type Session = BaseSession & { roles: Role[] };

const client = createSessionClient({ enabled: OIDC_ISSUER !== null });

let last: BaseSession | null = null;
let mapped: Session | null = null;

/** Stable snapshot: undefined while checking, null when signed out; only the staff roles this platform knows. */
export function currentSession(): Session | null | undefined {
  if (!client.loaded()) return undefined;
  const s = client.currentSession();
  if (s !== last) {
    last = s;
    mapped = s ? { ...s, roles: knownRoles(s.realmRoles).filter((r) => isStaff([r])) } : null;
  }
  return mapped;
}

export const subscribeSession = client.subscribe;
export const signIn = client.signIn;
export const signOut = client.signOut;
