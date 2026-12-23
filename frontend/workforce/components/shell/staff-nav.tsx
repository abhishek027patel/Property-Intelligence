"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { roleLabel, useStaffRole, type Permission, type StaffRole } from "@/lib/auth/roles";
import { STAFF_ROLES } from "@pi/domain/access";
import { signOut } from "@/lib/auth/oidc";
import { usingApi } from "@/lib/api/client";

const links: { href: string; label: string; permission: Permission }[] = [
  { href: "/", label: "Dashboard", permission: "jobs.view" },
  { href: "/ops", label: "Jobs", permission: "jobs.view" },
  { href: "/schedule", label: "Schedule", permission: "jobs.view" },
  { href: "/reports", label: "Reports", permission: "jobs.view" },
  { href: "/customers", label: "Properties", permission: "customers.view" },
  { href: "/documents", label: "Documents", permission: "documents.review" },
  { href: "/support", label: "Support", permission: "support.handle" },
  { href: "/inspectors", label: "Inspectors", permission: "inspectors.view" },
  { href: "/vendors", label: "Vendors", permission: "vendors.view" },
  { href: "/vendor-work", label: "Vendor work", permission: "vendors.view" },
  { href: "/catalogue", label: "Furniture", permission: "catalog.manage" },
  { href: "/checklists", label: "Checklists", permission: "jobs.view" },
  { href: "/analytics", label: "Analytics", permission: "analytics.view" },
  { href: "/admin", label: "Admin", permission: "settings.manage" },
  { href: "/integrations", label: "Integrations", permission: "integrations.view" },
  { href: "/privacy", label: "Privacy requests", permission: "privacy.manage" },
  { href: "/audit", label: "Audit log", permission: "audit.view" },
  { href: "/inspector", label: "Inspector app", permission: "inspector_app.use" },
];

/** Workforce navigation. Hides links the acting role cannot use (UI only; the backend enforces access). */
export default function StaffNav() {
  const pathname = usePathname();
  const { role, setRole, can, mode, name, signedIn } = useStaffRole();

  return (
    <nav className="ops-nav" aria-label="Workforce">
      <Link href="/" className="ops-brand">
        PI · WORKFORCE
      </Link>
      {links
        .filter((l) => can(l.permission))
        .map((l) => {
          const active = l.href === "/" ? pathname === "/" : (pathname === l.href || pathname.startsWith(`${l.href}/`));
          return (
            <Link key={l.href} href={l.href} className={active ? "is-active" : ""} aria-current={active ? "page" : undefined}>
              {l.label}
            </Link>
          );
        })}
      {mode === "development" ? (
        <>
          <label className="ops-role">
            <span>Acting as</span>
            <select value={role} onChange={(e) => setRole(e.target.value as StaffRole)} aria-label="Acting role (development only)">
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {roleLabel[r]}
                </option>
              ))}
            </select>
          </label>
          <span className="ops-nav-note">{usingApi ? "Development sign-in · API connected" : "Sample data · sign-in not connected"}</span>
        </>
      ) : (
        signedIn && (
          <span className="ops-role">
            <span>{name}</span>
            <button type="button" className="ops-button ops-button--ghost ops-button--small" onClick={() => void signOut()}>
              Sign out
            </button>
          </span>
        )
      )}
    </nav>
  );
}
