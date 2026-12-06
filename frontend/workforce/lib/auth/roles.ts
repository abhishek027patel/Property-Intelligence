"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Staff roles and permissions (SSOT 58, 140.3). Permissions are per action, not per role.
 *
 * SIGN-IN PLACEHOLDER: until an identity provider is chosen (SSOT 141.7), the acting role is picked from a
 * switcher and kept in this browser. It hides screens the role should not use but is NOT security —
 * the backend must enforce permissions from the signed-in user's token.
 */

export type StaffRole = "operations" | "qa" | "inspector_lead" | "inspector" | "platform_admin" | "security_admin";

export type Permission =
  | "jobs.view"
  | "jobs.schedule"
  | "jobs.cancel"
  | "payments.record"
  | "refunds.complete"
  | "qa.review"
  | "reports.edit"
  | "reports.approve"
  | "reports.deliver"
  | "inspectors.view"
  | "audit.view"
  | "inspector_app.use";

export const roleLabel: Record<StaffRole, string> = {
  operations: "Operations",
  qa: "QA reviewer",
  inspector_lead: "Inspector lead",
  inspector: "Inspector",
  platform_admin: "Platform admin",
  security_admin: "Security admin",
};

const grants: Record<StaffRole, Permission[]> = {
  operations: ["jobs.view", "jobs.schedule", "jobs.cancel", "payments.record", "refunds.complete", "reports.deliver", "inspectors.view", "audit.view"],
  qa: ["jobs.view", "qa.review", "reports.edit", "reports.approve", "audit.view"],
  inspector_lead: ["jobs.view", "inspectors.view", "jobs.schedule", "inspector_app.use"],
  inspector: ["inspector_app.use"],
  platform_admin: ["jobs.view", "inspectors.view", "audit.view", "reports.edit"],
  security_admin: ["audit.view"],
};

export function can(role: StaffRole, permission: Permission): boolean {
  return grants[role].includes(permission);
}

const KEY = "pi.workforce.role";
const listeners = new Set<() => void>();

function read(): StaffRole {
  try {
    const value = window.localStorage.getItem(KEY);
    return value && value in roleLabel ? (value as StaffRole) : "operations";
  } catch {
    return "operations";
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useStaffRole() {
  const role = useSyncExternalStore(subscribe, read, () => "operations" as StaffRole);
  const setRole = useCallback((next: StaffRole) => {
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      /* storage unavailable */
    }
    listeners.forEach((l) => l());
  }, []);
  return { role, setRole, can: (p: Permission) => can(role, p) };
}

/** Name recorded in audit entries for actions taken in this browser. */
export function actorName(role: StaffRole): string {
  return `${roleLabel[role]} (sample user)`;
}
