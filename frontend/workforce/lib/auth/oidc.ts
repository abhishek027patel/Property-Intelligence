"use client";

import { knownRoles, type Role } from "@pi/domain/access";
import { createOidcClient, type Session as BaseSession } from "@pi/web-auth/oidc";
import { OIDC_CLIENT_ID, OIDC_ISSUER } from "@/lib/config";

/** Staff sign-in with Keycloak realm pi-staff (ADR-004). Shared implementation in @pi/web-auth. */

export type Session = BaseSession & { roles: Role[] };

const client = createOidcClient({ issuer: OIDC_ISSUER, clientId: OIDC_CLIENT_ID, storageKey: "pi.workforce" });

let last: BaseSession | null = null;
let mapped: Session | null = null;

/** Stable snapshot (same object until the session changes), with only the staff roles this platform knows. */
export function currentSession(): Session | null {
  const s = client.currentSession();
  if (s !== last) {
    last = s;
    mapped = s ? { ...s, roles: knownRoles(s.realmRoles).filter((r) => r !== "customer") } : null;
  }
  return mapped;
}

export const subscribeSession = client.subscribe;
export const signIn = client.signIn;
export const completeSignIn = client.completeSignIn;
export const accessToken = client.accessToken;
export const signOut = client.signOut;
