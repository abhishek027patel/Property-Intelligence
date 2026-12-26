/**
 * Roles and per-action permissions (SSOT 58, 140.3). One list for the staff app and the backend.
 * Roles come from the identity provider (Keycloak realm roles, ADR-004). The frontend uses this to
 * hide what a role cannot do; the backend uses the same list to refuse it.
 */
import type { Action } from "./job-workflow.ts";

export const STAFF_ROLES = ["operations", "qa", "inspector_lead", "inspector", "platform_admin", "security_admin", "vendor_manager"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
/** Customers and vendors sign in through their own Keycloak (ADR-005) and only ever hold their own role. */
export type Role = StaffRole | "customer" | "vendor";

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
  | "inspectors.manage"
  | "audit.view"
  | "audit.export"
  | "inspector_app.use"
  | "support.handle"
  | "disputes.resolve"
  | "documents.review"
  | "customers.view"
  | "properties.merge"
  | "checklists.manage"
  | "checklists.approve"
  | "analytics.view"
  | "settings.manage"
  | "integrations.view"
  | "privacy.manage"
  /** Open what is kept of a deleted customer (accounts.ts). Every view is recorded with its reason. */
  | "privacy.archive"
  | "staff.manage"
  // Vendors (SSOT 37, A.22): see vendors, record checks and approvals, start quote requests for customers, settle project disputes.
  | "vendors.view"
  | "vendors.verify"
  | "quotes.manage"
  | "vendor_projects.resolve"
  // Product catalogue (studio-3d-plan phase 3): write entries; check, publish and retire them.
  | "catalog.manage"
  | "catalog.publish";

export const roleLabel: Record<Role, string> = {
  operations: "Operations",
  qa: "QA reviewer",
  inspector_lead: "Inspector lead",
  inspector: "Inspector",
  platform_admin: "Platform admin",
  security_admin: "Security admin",
  customer: "Customer",
  vendor_manager: "Vendor manager",
  vendor: "Vendor",
};

const grants: Record<Role, readonly Permission[]> = {
  operations: ["jobs.view", "jobs.schedule", "jobs.cancel", "payments.record", "refunds.complete", "reports.deliver", "inspectors.view", "audit.view", "support.handle", "disputes.resolve", "documents.review", "customers.view", "properties.merge", "analytics.view", "vendors.view", "quotes.manage"],
  qa: ["jobs.view", "qa.review", "reports.edit", "reports.approve", "audit.view", "documents.review", "support.handle", "checklists.approve"],
  // Checklist approval (SSOT 23 "engineer approval") is given to inspector leads and QA until a dedicated engineer role is decided.
  inspector_lead: ["jobs.view", "jobs.schedule", "inspectors.view", "inspectors.manage", "inspector_app.use", "checklists.approve"],
  inspector: ["inspector_app.use"],
  platform_admin: ["jobs.view", "reports.edit", "inspectors.view", "inspectors.manage", "audit.view", "customers.view", "checklists.manage", "analytics.view", "settings.manage", "integrations.view", "privacy.manage", "staff.manage", "vendors.view", "vendors.verify", "catalog.manage", "catalog.publish"],
  security_admin: ["audit.view", "audit.export", "integrations.view", "privacy.manage", "privacy.archive"],
  // A vendor manager checks and approves vendors and settles project disputes; they do not see inspection work.
  vendor_manager: ["vendors.view", "vendors.verify", "quotes.manage", "vendor_projects.resolve", "audit.view", "customers.view", "catalog.manage"],
  customer: [],
  vendor: [],
};

export function isRole(value: string): value is Role {
  return value in grants;
}

/** Keeps only roles this platform knows (identity providers add their own default roles). */
export function knownRoles(values: readonly string[]): Role[] {
  return [...new Set(values.filter(isRole))];
}

export function permissionsFor(roles: readonly Role[]): Permission[] {
  return [...new Set(roles.flatMap((r) => grants[r]))].sort();
}

export function can(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((r) => grants[r].includes(permission));
}

export function isStaff(roles: readonly Role[]): boolean {
  return roles.some((r) => (STAFF_ROLES as readonly string[]).includes(r));
}

/** Permission needed for each job workflow action. */
export const jobActionPermission: Record<Action["type"], Permission> = {
  MARK_PAID: "payments.record",
  SCHEDULE: "jobs.schedule",
  START: "inspector_app.use",
  SUBMIT: "inspector_app.use",
  BEGIN_QA: "qa.review",
  SET_QA: "qa.review",
  RETURN_TO_INSPECTOR: "qa.review",
  APPROVE: "reports.approve",
  DELIVER: "reports.deliver",
  CANCEL: "jobs.cancel",
  MARK_REFUNDED: "refunds.complete",
  START_REFUND: "disputes.resolve",
};
