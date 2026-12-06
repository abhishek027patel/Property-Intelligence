"use client";

import type { ReactNode } from "react";
import { roleLabel, useStaffRole, type Permission } from "@/lib/auth/roles";

/** Shows a clear message instead of the page when the acting role lacks the permission. */
export default function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { role, can, mode } = useStaffRole();
  if (can(permission)) return <>{children}</>;
  return (
    <main className="ops-page">
      <h1>Not available for {roleLabel[role]}</h1>
      <p className="ops-muted">{mode === "development" ? "Switch the acting role in the top bar (development only)." : "Ask a platform admin if you need this access."}</p>
    </main>
  );
}
