/**
 * Staff accounts (SSOT 140.4 Admin "users, invitations, roles"; ADR-004). Accounts live in the identity provider
 * (Keycloak realm pi-staff); these rules decide what an admin may change, so nobody can lock the platform out of its
 * own admin console. MFA and password rules are the identity provider's (an authenticator app at first sign-in).
 */
import { STAFF_ROLES, type StaffRole } from "./access.ts";

export type StaffAccount = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: StaffRole[];
  enabled: boolean;
  /** Has not finished first sign-in (password and authenticator app still to set). */
  invitePending: boolean;
  createdAt: string | null;
};

export type Invite = { email: string; firstName: string; lastName: string; roles: string[] };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function staffRoles(values: readonly string[]): StaffRole[] {
  return STAFF_ROLES.filter((r) => values.includes(r));
}

export function inviteProblems(invite: Invite, existing: StaffAccount[]): string[] {
  const problems: string[] = [];
  const email = invite.email.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) problems.push("Enter a valid email address.");
  else if (existing.some((a) => a.email.toLowerCase() === email)) problems.push("This email already has a staff account.");
  if (!invite.firstName.trim() || invite.firstName.trim().length > 60) problems.push("Enter a first name (up to 60 characters).");
  if (invite.lastName.trim().length > 60) problems.push("The last name can have up to 60 characters.");
  if (staffRoles(invite.roles).length === 0) problems.push("Choose at least one role.");
  if (invite.roles.some((r) => !(STAFF_ROLES as readonly string[]).includes(r))) problems.push("Unknown role.");
  return problems;
}

const activeAdmins = (accounts: StaffAccount[]) => accounts.filter((a) => a.enabled && a.roles.includes("platform_admin"));

/** Why this change of roles is refused, or null. `actorId` is the admin making it. */
export function roleChangeProblem(accounts: StaffAccount[], actorId: string, targetId: string, roles: string[]): string | null {
  const target = accounts.find((a) => a.id === targetId);
  if (!target) return "There is no such staff account.";
  if (roles.some((r) => !(STAFF_ROLES as readonly string[]).includes(r))) return "Unknown role.";
  if (staffRoles(roles).length === 0) return "Keep at least one role, or disable the account instead.";
  const losesAdmin = target.roles.includes("platform_admin") && !roles.includes("platform_admin");
  if (losesAdmin && targetId === actorId) return "You cannot remove your own platform admin role. Ask another platform admin.";
  if (losesAdmin && target.enabled && activeAdmins(accounts).length <= 1) return "Keep at least one active platform admin.";
  return null;
}

/** Why enabling or disabling this account is refused, or null. */
export function enabledChangeProblem(accounts: StaffAccount[], actorId: string, targetId: string, enabled: boolean): string | null {
  const target = accounts.find((a) => a.id === targetId);
  if (!target) return "There is no such staff account.";
  if (!enabled && targetId === actorId) return "You cannot disable your own account.";
  if (!enabled && target.roles.includes("platform_admin") && target.enabled && activeAdmins(accounts).length <= 1) return "Keep at least one active platform admin.";
  return null;
}
