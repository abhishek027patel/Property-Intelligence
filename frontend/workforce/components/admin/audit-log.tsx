"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatDateTime } from "@pi/domain/format";
import { useOpsJobs } from "@/lib/operations/ops-store";

type Row = { at: string; actor: string; action: string; jobId: string };

function csvCell(value: string): string {
  // Quote every cell and neutralise spreadsheet formulas.
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Audit log (SSOT 140.4, 140.6): every recorded action across jobs, newest first. Read-only. */
export default function AuditLog() {
  const { jobs, ready } = useOpsJobs();
  const [actor, setActor] = useState("");
  const [text, setText] = useState("");

  const rows = useMemo<Row[]>(
    () => jobs.flatMap((j) => j.audit.map((e) => ({ ...e, jobId: j.id }))).sort((a, b) => b.at.localeCompare(a.at)),
    [jobs],
  );
  const actors = useMemo(() => [...new Set(rows.map((r) => r.actor))].sort(), [rows]);
  const q = text.trim().toLowerCase();
  const shown = rows.filter((r) => (!actor || r.actor === actor) && (!q || `${r.jobId} ${r.action}`.toLowerCase().includes(q)));

  const exportCsv = () => {
    const lines = [["Time", "Job", "Actor", "Action"], ...shown.map((r) => [r.at, r.jobId, r.actor, r.action])].map((l) => l.map(csvCell).join(","));
    const url = URL.createObjectURL(new Blob([`${lines.join("\r\n")}\r\n`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "audit-log.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!ready) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;

  return (
    <main className="ops-page">
      <header className="ops-head">
        <div>
          <p className="ops-kicker">AUDIT LOG</p>
          <h1>Recorded actions</h1>
        </div>
        <div className="ops-head-actions">
          <span className="sample-tag">Sample data · this browser only</span>
          <button type="button" className="ops-button ops-button--ghost" onClick={exportCsv} disabled={shown.length === 0}>Export CSV ({shown.length})</button>
        </div>
      </header>
      <div className="ops-filters">
        <label className="ops-field"><span>Actor</span>
          <select className="ops-input" value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="">Everyone</option>
            {actors.map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <label className="ops-field"><span>Search job or action</span>
          <input className="ops-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="For example JOB-2041 or refund" />
        </label>
      </div>
      <table className="ops-table">
        <thead><tr><th>Time (IST)</th><th>Job</th><th>Actor</th><th>Action</th></tr></thead>
        <tbody>
          {shown.length === 0 && <tr><td colSpan={4} className="ops-muted">No entries match.</td></tr>}
          {shown.map((r, i) => (
            <tr key={`${r.jobId}-${r.at}-${i}`}>
              <td>{formatDateTime(r.at)}</td>
              <td><Link href={`/ops/jobs/${r.jobId}`} className="ops-card-id">{r.jobId}</Link></td>
              <td>{r.actor}</td>
              <td>{r.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ops-muted">Entries can’t be edited or deleted here. The backend audit store (SSOT 140.6) will add sign-in identity and access records.</p>
    </main>
  );
}
