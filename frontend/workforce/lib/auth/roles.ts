"use client";

import { useCallback, useSyncExternalStore } from "react";
import { can as rolesCan, isStaff, roleLabel, STAFF_ROLES, type Permission, type Role, type StaffRole } from "@pi/domain/access";
import { OIDC_ISSUER } from "@/lib/config";
import { currentSession, subscribeSession } from "@/lib/auth/oidc";

export { roleLabel, type Permission, type StaffRole };

/**
 * Who is using the staff app, and what they may do (SSOT 58, 140.3; roles and permissions in @pi/domain/access).
 *
 * - Keycloak configured (NEXT_PUBLIC_OIDC_ISSUER): roles come from the signed-in user's token.
 * - Not configured: DEVELOPMENT ONLY — the acting role is picked from a switcher in the top bar and sent to the
 *   API as X-Actor-* headers, which the API accepts only with AUTH_MODE=dev-header.
 * Either way this only shapes the screens; the API enforces the same permissions.
 */

export const SIGN_IN_ENABLED = OIDC_ISSUER !== null;

const KEY = "pi.workforce.role";
const listeners = new Set<() => void>();

function readDevRole(): StaffRole {
  try {
    const value = window.localStorage.getItem(KEY);
    return value && (STAFF_ROLES as readonly string[]).includes(value) ? (value as StaffRole) : "operations";
  } catch {
    return "operations";
  }
}

function subscribeDev(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Development acting user. Inspector maps to sample inspector INS-01 so "own jobs" works. */
export function devActor(role: StaffRole = readDevRole()): { role: StaffRole; id: string; name: string } {
  return { role, id: role === "inspector" ? "INS-01" : `dev-${role}`, name: `${roleLabel[role]} (sample user)` };
}

export type Staff = {
  mode: "sign-in" | "development";
  /** True while the sign-in is being checked with the server. */
  loading: boolean;
  signedIn: boolean;
  /** The account's id (the token's subject; the sample id in development). */
  id: string;
  name: string;
  roles: Role[];
  /** First role, for labels. */
  role: StaffRole;
  can: (p: Permission) => boolean;
  setRole: (r: StaffRole) => void;
};

export function useStaffRole(): Staff {
  const devRole = useSyncExternalStore(subscribeDev, readDevRole, () => "operations" as StaffRole);
  const session = useSyncExternalStore(subscribeSession, currentSession, () => undefined);
  const setRole = useCallback((next: StaffRole) => {
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      /* storage unavailable */
    }
    listeners.forEach((l) => l());
  }, []);

  if (SIGN_IN_ENABLED) {
    const roles = session?.roles ?? [];
    const primary = (roles.find((r) => isStaff([r])) ?? "inspector") as StaffRole;
    return { mode: "sign-in", loading: session === undefined, signedIn: Boolean(session), id: session?.subject ?? "", name: session?.name ?? "", roles, role: primary, can: (p) => rolesCan(roles, p), setRole };
  }
  return { mode: "development", loading: false, signedIn: true, id: devActor(devRole).id, name: devActor(devRole).name, roles: [devRole], role: devRole, can: (p) => rolesCan([devRole], p), setRole };
}
