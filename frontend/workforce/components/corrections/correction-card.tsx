"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { isWaiting, reportCorrectionLabel, type ReportCorrection } from "@pi/domain/report-corrections";
import { formatDateTime } from "@pi/domain/format";
import { useStaffRole } from "@/lib/auth/roles";
import { forgetReport } from "@/lib/reports/report-store";
import { act } from "@/lib/api/use-api";

const tone = { OPEN: "warn", ACCEPTED: "warn", REJECTED: "muted", PUBLISHED: "ok" } as const;

/** One reported mistake: what is wrong, what is suggested, and QA's Accept or Reject. Others see where it stands. */
export function CorrectionCard({ c, onChanged, children }: { c: ReportCorrection; onChanged: () => void; children?: ReactNode }) {
  const { can } = useStaffRole();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useId();
  const decide = can("reports.approve") && isWaiting(c);

  const send = async (decision: "ACCEPTED" | "REJECTED") => {
    setBusy(true);
    setError(null);
    const result = await act(`/v1/admin/reports/${encodeURIComponent(c.jobId)}/corrections/${encodeURIComponent(c.id)}/decision`, "POST", { decision, note });
    setBusy(false);
    if (!result.ok) return setError(result.message);
    setRejecting(false);
    forgetReport(c.jobId);
    onChanged();
  };

  return (
    <article className="ops-correction" aria-label={`Correction ${c.id}`}>
      <header>
        <span className={`ops-pill ops-pill--${tone[c.status]}`}>{reportCorrectionLabel[c.status]}</span>
        <Link href={`/ops/jobs/${c.jobId}`}>{c.jobId} · {c.propertyTitle}</Link>
      </header>
      <p className="ops-muted">{c.aboutLabel} · from {c.from === "CUSTOMER" ? `the customer (${c.byName})` : c.byName} · {formatDateTime(c.at)}</p>
      <dl>
        <div><dt>What is wrong</dt><dd>{c.wrong || "Deleted at the customer’s request"}</dd></div>
        <div><dt>Suggestion</dt><dd>{c.suggestion || "Deleted at the customer’s request"}</dd></div>
        {c.decidedAt && <div><dt>{c.status === "REJECTED" ? "Rejected" : "Accepted"}</dt><dd>{c.decidedBy} · {formatDateTime(c.decidedAt)}{c.note ? `: ${c.note}` : ""}</dd></div>}
        {c.publishedAt && <div><dt>Corrected report</dt><dd>{formatDateTime(c.publishedAt)}</dd></div>}
      </dl>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      {decide && rejecting && (
        <form onSubmit={(e) => { e.preventDefault(); void send("REJECTED"); }}>
          <label className="ops-field" htmlFor={field}><span>Why is it rejected? {c.from === "CUSTOMER" ? "The customer sees this." : "Whoever reported it sees this."}</span></label>
          <textarea id={field} className="ops-input" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} required minLength={10} />
          <div className="ops-actions">
            <button type="submit" className="ops-button ops-button--danger" disabled={busy}>Reject it</button>
            <button type="button" className="ops-button ops-button--ghost" onClick={() => setRejecting(false)}>Back</button>
          </div>
        </form>
      )}
      <div className="ops-actions">
        {decide && !rejecting && c.status === "OPEN" && <button type="button" className="ops-button" disabled={busy} onClick={() => void send("ACCEPTED")}>Accept</button>}
        {decide && !rejecting && <button type="button" className="ops-button ops-button--ghost" disabled={busy} onClick={() => setRejecting(true)}>Reject</button>}
        {can("reports.edit") && c.status === "ACCEPTED" && <Link className="ops-button ops-link-button" href={`/reports/${c.jobId}`}>Correct the report</Link>}
        {children}
      </div>
      {!can("reports.approve") && c.status === "OPEN" && <p className="ops-muted">QA decides on this.</p>}
    </article>
  );
}
