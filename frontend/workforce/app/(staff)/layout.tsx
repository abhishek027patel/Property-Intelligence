import type { ReactNode } from "react";
import StaffNav from "@/components/shell/staff-nav";
import CorrectionNotice from "@/components/corrections/correction-notice";
import SignInGate from "@/components/shell/sign-in-gate";
import "@/styles/ops.css";

/** Staff area (SSOT 140): desktop-first operations, QA and admin screens. */
export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <div className="ops-root">
      <StaffNav />
      <SignInGate>{children}</SignInGate>
      <CorrectionNotice />
    </div>
  );
}
