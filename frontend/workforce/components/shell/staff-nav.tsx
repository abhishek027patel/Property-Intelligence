"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { roleLabel, useStaffRole, type Permission, type StaffRole } from "@/lib/auth/roles";
import { STAFF_ROLES } from "@pi/domain/access";
import { signOut } from "@/lib/auth/oidc";
import { usingApi } from "@/lib/api/client";

type NavLink = { href: string; label: string; permission: Permission };

const groups: { title: string; links: NavLink[] }[] = [
  {
    title: "Work",
    links: [
      { href: "/", label: "Dashboard", permission: "jobs.view" },
      { href: "/ops", label: "Jobs", permission: "jobs.view" },
      { href: "/schedule", label: "Schedule", permission: "jobs.view" },
      { href: "/reports", label: "Reports", permission: "jobs.view" },
      { href: "/corrections", label: "Report corrections", permission: "jobs.view" },
      { href: "/documents", label: "Documents", permission: "documents.review" },
      { href: "/inspector", label: "Inspector app", permission: "inspector_app.use" },
    ],
  },
  {
    title: "Customers",
    links: [
      { href: "/customers", label: "Properties", permission: "customers.view" },
      { href: "/support", label: "Support", permission: "support.handle" },
    ],
  },
  {
    title: "Partners",
    links: [
      { href: "/inspectors", label: "Inspectors", permission: "inspectors.view" },
      { href: "/vendors", label: "Vendors", permission: "vendors.view" },
      { href: "/vendor-work", label: "Vendor work", permission: "vendors.view" },
      { href: "/catalogue", label: "Furniture", permission: "catalog.manage" },
    ],
  },
  {
    title: "Manage",
    links: [
      { href: "/analytics", label: "Analytics", permission: "analytics.view" },
      { href: "/checklists", label: "Checklists", permission: "jobs.view" },
      { href: "/admin", label: "Admin", permission: "settings.manage" },
      { href: "/integrations", label: "Integrations", permission: "integrations.view" },
      { href: "/privacy", label: "Privacy requests", permission: "privacy.manage" },
      { href: "/audit", label: "Audit log", permission: "audit.view" },
    ],
  },
];

const isActive = (href: string, pathname: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

/**
 * Workforce navigation: a side bar on wide screens, a menu behind a button on narrow ones. Hides links the acting role
 * cannot use (UI only; the backend enforces access).
 */
export default function StaffNav() {
  const pathname = usePathname();
  const { role, setRole, can, mode, name, signedIn } = useStaffRole();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = openOn === pathname; // opening another page closes the menu
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpenOn(null);
      button.current?.focus();
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open]);

  const shown = groups.map((g) => ({ ...g, links: g.links.filter((l) => can(l.permission)) })).filter((g) => g.links.length > 0);
  const here = shown.flatMap((g) => g.links).find((l) => isActive(l.href, pathname));

  return (
    <nav className="ops-nav" aria-label="Workforce">
      <div className="ops-nav-bar">
        <Link href="/" className="ops-brand">
          PI · WORKFORCE
        </Link>
        {here && <span className="ops-nav-here" aria-hidden="true">{here.label}</span>}
        <button ref={button} type="button" className="ops-button ops-button--ghost ops-nav-toggle" aria-expanded={open} aria-controls="staff-menu" onClick={() => setOpenOn(open ? null : pathname)}>
          {open ? "Close" : "Menu"}
        </button>
      </div>
      <div id="staff-menu" className={open ? "ops-nav-menu is-open" : "ops-nav-menu"}>
        {shown.map((g) => (
          <section key={g.title} aria-labelledby={`nav-${g.title}`}>
            <h2 id={`nav-${g.title}`}>{g.title}</h2>
            <ul>
              {g.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className={l === here ? "is-active" : ""} aria-current={l === here ? "page" : undefined} onClick={() => setOpenOn(null)}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {mode === "development" ? (
          <div className="ops-nav-foot">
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
          </div>
        ) : (
          signedIn && (
            <div className="ops-nav-foot">
              <span className="ops-role">{name}</span>
              <button type="button" className="ops-button ops-button--ghost ops-button--small" onClick={() => void signOut()}>
                Sign out
              </button>
            </div>
          )
        )}
      </div>
    </nav>
  );
}
