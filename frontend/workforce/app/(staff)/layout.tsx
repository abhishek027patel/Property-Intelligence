import type { ReactNode } from "react";
import StaffNav from "@/components/shell/staff-nav";
import "@/styles/ops.css";

/** Staff area (SSOT 140): desktop-first operations, QA and admin screens. */
export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <div className="ops-root">
      <StaffNav />
      {children}
    </div>
  );
}
