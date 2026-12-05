import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import "@/styles/ops.css";

export const metadata: Metadata = { title: "Operations — Property Intelligence" };

/** Internal operations console (SSOT 35, Phase 19). No sign-in yet: do not deploy publicly with real data. */
export default function OpsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="ops-root">
      <nav className="ops-nav" aria-label="Operations">
        <Link href="/ops" className="ops-brand">
          PI · OPS
        </Link>
        <Link href="/ops">Jobs</Link>
        <Link href="/inspector">Inspector app</Link>
        <span className="ops-nav-note">Internal · sample data · no sign-in yet</span>
      </nav>
      {children}
    </div>
  );
}
