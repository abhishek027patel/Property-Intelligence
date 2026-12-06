"use client";

import { useOpsJobs } from "@/lib/operations/ops-store";
import { sampleInspectors } from "@/lib/sample/sample-operations";

/**
 * Inspectors (SSOT 140.4): workload and quality signals from QA decisions. Signals, not a rating:
 * small numbers are shown as counts, never turned into a score.
 */
export default function Inspectors() {
  const { jobs, ready } = useOpsJobs();
  if (!ready) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;

  const rows = sampleInspectors.map((i) => {
    const mine = jobs.filter((j) => j.inspectorId === i.id);
    const reviews = mine.flatMap((j) => j.qa);
    return {
      ...i,
      upcoming: mine.filter((j) => j.status === "SCHEDULED").length,
      inProgress: mine.filter((j) => j.status === "IN_PROGRESS").length,
      inQa: mine.filter((j) => j.status === "SUBMITTED" || j.status === "QA_REVIEW").length,
      done: mine.filter((j) => j.status === "APPROVED" || j.status === "DELIVERED").length,
      reviewed: reviews.filter((q) => q.decision !== "PENDING").length,
      changes: reviews.filter((q) => q.decision === "CHANGES_REQUESTED").length,
      evidence: reviews.reduce((n, q) => n + q.evidenceCount, 0),
      findings: reviews.length,
    };
  });

  return (
    <main className="ops-page">
      <header className="ops-head">
        <div>
          <p className="ops-kicker">INSPECTORS</p>
          <h1>Workload and quality signals</h1>
        </div>
        <span className="sample-tag">Sample inspectors</span>
      </header>
      <table className="ops-table">
        <thead>
          <tr>
            <th>Inspector</th><th>City</th><th>Upcoming</th><th>In progress</th><th>In QA</th><th>Completed</th>
            <th>Findings reviewed</th><th>Changes requested</th><th>Evidence per finding</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name} <span className="ops-card-id">{r.id}</span></td>
              <td>{r.city}</td>
              <td>{r.upcoming}</td>
              <td>{r.inProgress}</td>
              <td>{r.inQa}</td>
              <td>{r.done}</td>
              <td>{r.reviewed} of {r.findings}</td>
              <td>{r.changes}</td>
              <td>{r.findings ? (r.evidence / r.findings).toFixed(1) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ops-muted">
        Changes requested come from QA decisions on each finding. Credentials, availability and onboarding need the Inspectors module in the backend (SSOT 140.8).
      </p>
    </main>
  );
}
