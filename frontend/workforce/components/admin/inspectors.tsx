"use client";

import { useOpsJobs } from "@/lib/operations/ops-store";
import { useInspectors } from "@/lib/inspectors/inspectors-store";
import Link from "next/link";
import { usingApi } from "@/lib/api/client";
import { useStaffRole } from "@/lib/auth/roles";
import { TableScroll } from "@/components/shell/table-scroll";

/**
 * Inspectors (SSOT 140.4): workload and quality signals from QA decisions. Signals, not a rating:
 * small numbers are shown as counts, never turned into a score.
 */
export default function Inspectors() {
  const { jobs, ready } = useOpsJobs();
  const { inspectors, ready: inspReady, error } = useInspectors(jobs);
  const { can } = useStaffRole();
  if (error) return <main className="ops-page"><p className="ops-message ops-message--bad" role="alert">{error}</p></main>;
  if (!ready || !inspReady) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;
  const rows = inspectors.map((i) => ({ ...i, city: i.cities.join(", "), ...i.workload }));

  return (
    <main className="ops-page">
      <header className="ops-head">
        <div>
          <p className="ops-kicker">INSPECTORS</p>
          <h1>Workload and quality signals</h1>
        </div>
        <div className="ops-head-actions">
          {!usingApi && <span className="sample-tag">Sample inspectors</span>}
          {usingApi && can("inspectors.manage") && <Link className="ops-button ops-link-button" href="/inspectors/new">Add inspector</Link>}
        </div>
      </header>
      <TableScroll label="Inspectors"><table className="ops-table">
        <thead>
          <tr>
            <th>Inspector</th><th>Cities</th><th>Status</th><th>Upcoming</th><th>In progress</th><th>In QA</th><th>Completed</th>
            <th>Findings reviewed</th><th>Changes requested</th><th>Evidence per finding</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{usingApi ? <Link href={`/inspectors/${r.id}`}>{r.name}</Link> : r.name} <span className="ops-card-id">{r.id}</span></td>
              <td>{r.city}</td>
              <td>{r.active ? "Active" : "Inactive"}{r.unavailable.length > 0 ? ` · ${r.unavailable.length} absence${r.unavailable.length === 1 ? "" : "s"}` : ""}</td>
              <td>{r.upcoming}</td>
              <td>{r.inProgress}</td>
              <td>{r.inQa}</td>
              <td>{r.completed}</td>
              <td>{r.findingsReviewed} of {r.findingsTotal}</td>
              <td>{r.changesRequested}</td>
              <td>{r.evidencePerFinding ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
      <p className="ops-muted">
        Changes requested come from QA decisions on each finding. Open an inspector to edit cities, absences and capacity (inspector leads and platform admins). Scheduling refuses slots that break these.
      </p>
    </main>
  );
}
