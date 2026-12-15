"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { formatDateTime } from "@pi/domain/format";
import type { SaveMessage } from "./use-settings";

export const ADMIN_TABS = [
  { href: "/admin/site", label: "Site" },
  { href: "/admin/pricing", label: "Products & prices" },
  { href: "/admin/offers", label: "Offers & coupons" },
  { href: "/admin/costs", label: "Cost library" },
  { href: "/admin/ai", label: "AI & policies" },
  { href: "/admin/staff", label: "Staff" },
] as const;

/** The admin console's tabs, header, save button and messages (SSOT 140.4 Admin). Every save is audited. */
export default function AdminFrame(props: {
  title: string;
  intro: string;
  updatedAt: string | null;
  updatedBy: string | null;
  dirty: boolean;
  problems: string[];
  message: SaveMessage | null;
  onSave: () => void;
  children: ReactNode;
}) {
  const pathname = usePathname();
  return (
    <main className="ops-page">
      <nav className="ops-tabs" aria-label="Admin">
        {ADMIN_TABS.map((t) => (
          <Link key={t.href} href={t.href} className={pathname === t.href ? "is-active" : ""} aria-current={pathname === t.href ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
      <header className="ops-head">
        <div>
          <p className="ops-kicker">ADMIN</p>
          <h1>{props.title}</h1>
          <p className="ops-muted">{props.intro}</p>
          {props.updatedAt && <p className="ops-muted">Settings last changed {formatDateTime(props.updatedAt)} by {props.updatedBy}</p>}
        </div>
        <div className="ops-head-actions">
          {props.dirty && <span className="ops-pill ops-pill--warn">Unsaved changes</span>}
          <button type="button" className="ops-button" disabled={!props.dirty || props.problems.length > 0} onClick={props.onSave}>Save</button>
        </div>
      </header>
      {props.message && <p className={`ops-message ops-message--${props.message.tone}`} role="status">{props.message.text}</p>}
      {props.problems.length > 0 && (
        <ul className="ops-problems" aria-label="Fix before saving">
          {props.problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      {props.children}
    </main>
  );
}

export function Loading({ error }: { error: string | null }) {
  return <main className="ops-page">{error ? <p className="ops-message ops-message--bad" role="alert">{error}</p> : <p className="ops-muted">Loading…</p>}</main>;
}
