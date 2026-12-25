"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReportCorrection } from "@pi/domain/report-corrections";
import { useStaffRole } from "@/lib/auth/roles";
import { api, usingApi } from "@/lib/api/client";
import { CorrectionCard } from "./correction-card";

const CHANGED = "pi:corrections-changed";
const EVERY_MS = 60_000;
/** After a decision elsewhere on the page. */
export const correctionsChanged = () => window.dispatchEvent(new Event(CHANGED));

/**
 * The message that pops up for QA (who decides) and the platform admin (who watches): the newest reported mistake that
 * nobody has decided on. It never takes the keyboard or covers the work: "Later" puts it away until the next visit.
 */
export default function CorrectionNotice() {
  const { can, signedIn, mode } = useStaffRole();
  const pathname = usePathname();
  const [open, setOpen] = useState<ReportCorrection[]>([]);
  const [later, setLater] = useState<readonly string[]>([]);
  const concerned = usingApi && (mode === "development" || signedIn) && (can("reports.approve") || (can("settings.manage") && can("jobs.view")));

  useEffect(() => {
    if (!concerned) return;
    let live = true;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      api<ReportCorrection[]>("/v1/admin/report-corrections?state=waiting").then(({ data }) => { if (live) setOpen(data.filter((c) => c.status === "OPEN")); }, () => undefined);
    };
    load();
    const timer = setInterval(load, EVERY_MS);
    document.addEventListener("visibilitychange", load);
    window.addEventListener(CHANGED, load);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener(CHANGED, load);
    };
  }, [concerned]);

  const next = concerned && pathname !== "/corrections" ? open.filter((c) => !later.includes(c.id) && !pathname.endsWith(`/${c.jobId}`)) : [];
  const [first] = next;
  return (
    <div className="ops-notice">
      <div role="status">{first && <h2>A mistake was reported in a report{next.length > 1 ? ` (1 of ${next.length})` : ""}</h2>}</div>
      {first && (
          <CorrectionCard key={first.id} c={first} onChanged={correctionsChanged}>
            <button type="button" className="ops-button ops-button--ghost" onClick={() => setLater([...later, first.id])}>Later</button>
            <Link href="/corrections">See all</Link>
          </CorrectionCard>
      )}
    </div>
  );
}
