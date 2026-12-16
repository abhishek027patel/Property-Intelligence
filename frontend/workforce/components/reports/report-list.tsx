"use client";

import Link from "next/link";
import { statusLabel } from "@pi/domain/operations";
import { formatDateTime } from "@pi/domain/format";
import { useOpsJobs } from "@/lib/operations/ops-store";
import { useReportSummaries } from "@/lib/reports/report-store";
import { TableScroll } from "@/components/shell/table-scroll";

/** Reports (SSOT 140.4): every job past inspection, with draft state and open checks. */
export default function ReportList() {
  const { jobs, ready, source } = useOpsJobs();
  const { summaries: all, reset } = useReportSummaries();
  if (!ready) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;
  const rows = jobs.filter((j) => ["SUBMITTED", "QA_REVIEW", "APPROVED", "DELIVERED"].includes(j.status) || all[j.id]);

  return (
    <main className="ops-page">
      <header className="ops-head">
        <div>
          <p className="ops-kicker">REPORTS</p>
          <h1>Report drafts</h1>
        </div>
        <div className="ops-head-actions">
          {source === "sample" && (
            <>
              <span className="sample-tag">Sample data · saved in this browser</span>
              <button type="button" className="ops-button ops-button--ghost" onClick={reset}>Reset sample reports</button>
            </>
          )}
        </div>
      </header>
      <TableScroll label="Report drafts"><table className="ops-table">
        <thead>
          <tr><th>Job</th><th>Property</th><th>Job status</th><th>Draft</th><th>Open checks</th><th>Last saved</th><th /></tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={7} className="ops-muted">No inspections have been submitted yet.</td></tr>}
          {rows.map((j) => {
            const r = all[j.id];
            const n = r ? r.openChecks : null;
            return (
              <tr key={j.id}>
                <td className="ops-card-id">{j.id}</td>
                <td>{j.propertyTitle} · {j.city}</td>
                <td>{statusLabel[j.status]}</td>
                <td>{r ? `Version ${r.version}` : "Not started"}</td>
                <td>{n === null ? "—" : n === 0 ? "Ready" : n}</td>
                <td>{r ? `${formatDateTime(r.updatedAt)} · ${r.updatedBy}` : "—"}</td>
                <td><Link href={`/reports/${j.id}`}>Open →</Link></td>
              </tr>
            );
          })}
        </tbody>
      </table></TableScroll>
    </main>
  );
}
