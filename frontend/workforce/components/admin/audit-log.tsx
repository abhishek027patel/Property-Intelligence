"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatDateTime } from "@pi/domain/format";
import { useOpsJobs } from "@/lib/operations/ops-store";
import { exportAuditCsv, useAuditLog, type AuditRow } from "@/lib/audit/audit-store";
import { usingApi } from "@/lib/api/client";
import { useStaffRole } from "@/lib/auth/roles";
import { TableScroll } from "@/components/shell/table-scroll";

function csvCell(value: string): string {
  // Quote every cell and neutralise spreadsheet formulas.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function change(r: AuditRow): string {
  if (!r.before && !r.after) return "";
  const show = (v: unknown) => (v && typeof v === "object" ? Object.entries(v as Record<string, unknown>).filter(([, x]) => typeof x !== "object").map(([k, x]) => `${k}: ${String(x)}`).join(", ") : "");
  const b = show(r.before);
  const a = show(r.after);
  return b && a ? `${b} → ${a}` : a || b;
}

/** Audit log (SSOT 140.4, 140.6): recorded actions, newest first. Read-only. API exports are themselves audited. */
export default function AuditLog() {
  const { jobs, ready } = useOpsJobs();
  const { can } = useStaffRole();
  const [actor, setActor] = useState("");
  const [text, setText] = useState("");
  const [exportError, setExportError] = useState<string | null>(null);
  const { rows, ready: auditReady, error } = useAuditLog(jobs, { text });

  const actors = useMemo(() => [...new Set(rows.map((r) => r.actorName))].sort(), [rows]);
  const shown = rows.filter((r) => !actor || r.actorName === actor);
  const canExport = usingApi ? can("audit.export") : true;

  const exportCsv = async () => {
    setExportError(null);
    if (usingApi) {
      try {
        download(await exportAuditCsv(text), "audit-log.csv");
      } catch (e) {
        setExportError(e instanceof Error ? e.message : "Export failed");
      }
      return;
    }
    const lines = [["Time", "Job", "Actor", "Action"], ...shown.map((r) => [r.at, r.entityId, r.actorName, r.action])].map((l) => l.map(csvCell).join(","));
    download(new Blob([`${lines.join("\r\n")}\r\n`], { type: "text/csv;charset=utf-8" }), "audit-log.csv");
  };

  if (!ready || !auditReady) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;

  return (
    <main className="ops-page">
      <header className="ops-head">
        <div>
          <p className="ops-kicker">AUDIT LOG</p>
          <h1>Recorded actions</h1>
        </div>
        <div className="ops-head-actions">
          {!usingApi && <span className="sample-tag">Sample data · this browser only</span>}
          {canExport && (
            <button type="button" className="ops-button ops-button--ghost" onClick={() => void exportCsv()} disabled={shown.length === 0}>
              Export CSV{usingApi ? "" : ` (${shown.length})`}
            </button>
          )}
        </div>
      </header>
      {(error || exportError) && <p className="ops-message ops-message--bad" role="alert">{error ?? exportError}</p>}
      <div className="ops-filters">
        <label className="ops-field"><span>Actor</span>
          <select className="ops-input" value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="">Everyone</option>
            {actors.map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <label className="ops-field"><span>Search</span>
          <input className="ops-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="For example JOB-2041 or refund" />
        </label>
      </div>
      <TableScroll label="Recorded actions"><table className="ops-table">
        <thead><tr><th>Time (IST)</th><th>Record</th><th>Actor</th><th>Action</th><th>Change</th></tr></thead>
        <tbody>
          {shown.length === 0 && <tr><td colSpan={5} className="ops-muted">No entries match.</td></tr>}
          {shown.map((r) => (
            <tr key={r.id}>
              <td>{formatDateTime(r.at)}</td>
              <td>
                {r.entityType === "job" || r.entityType === "report" ? (
                  <Link href={r.entityType === "report" ? `/reports/${r.entityId}` : `/ops/jobs/${r.entityId}`} className="ops-card-id">{r.entityId}</Link>
                ) : (
                  <span className="ops-card-id">{r.entityType} · {r.entityId}</span>
                )}
              </td>
              <td>{r.actorName}</td>
              <td>{r.action}</td>
              <td className="ops-change">{change(r)}</td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
      <p className="ops-muted">
        {usingApi
          ? "Every change made through the API is recorded with who, when and what changed. Entries cannot be edited or deleted. Exports are recorded too."
          : "Entries can’t be edited or deleted here. With the API connected, this shows the platform audit log with before/after values."}
      </p>
    </main>
  );
}
