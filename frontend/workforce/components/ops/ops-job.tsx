"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { OpsJob, QaDecision } from "@pi/domain/operations";
import { paymentLabel, statusLabel } from "@pi/domain/operations";
import { useOpsJobs } from "@/lib/operations/ops-store";
import { availableActions, qaComplete, type Action, type Result } from "@pi/domain/job-workflow";
import { formatInr } from "@pi/domain/trust";
import { formatDateTime } from "@pi/domain/format";
import { actorName, useStaffRole, type Permission } from "@/lib/auth/roles";
import { customerReportUrl } from "@/lib/config";
import { useReport } from "@/lib/reports/report-store";
import { reportProblems } from "@pi/domain/report";
import { sampleInspectors } from "@/lib/sample/sample-operations";

const decisionText: Record<QaDecision, string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  CHANGES_REQUESTED: "Changes requested",
};

/** One job: actions allowed by the workflow, QA review, notes and audit trail. */
export default function OpsJobView({ jobId }: { jobId: string }) {
  const { jobs, dispatch, updateNotes, ready } = useOpsJobs();
  const { role, can } = useStaffRole();
  const { report } = useReport(jobId);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const job = jobs.find((j) => j.id === jobId);

  if (!ready) return <main className="ops-page"><p className="ops-muted">Loading job…</p></main>;
  if (!job) {
    return (
      <main className="ops-page">
        <h1>Job not found</h1>
        <Link href="/ops">← All jobs</Link>
      </main>
    );
  }

  const run = (action: Action, okText: string, actor?: string): boolean => {
    const result: Result = dispatch(job.id, action, actor ?? actorName(role));
    setMessage(result.ok ? { tone: "ok", text: okText } : { tone: "bad", text: result.reason });
    return result.ok;
  };
  // Which permission each workflow action needs (UI gating; the backend enforces the same rules).
  const needs: Record<Action["type"], Permission> = {
    MARK_PAID: "payments.record",
    MARK_REFUNDED: "refunds.complete",
    SCHEDULE: "jobs.schedule",
    START: "jobs.schedule",
    SUBMIT: "jobs.schedule",
    BEGIN_QA: "qa.review",
    SET_QA: "qa.review",
    APPROVE: "reports.approve",
    RETURN_TO_INSPECTOR: "qa.review",
    DELIVER: "reports.deliver",
    CANCEL: "jobs.cancel",
  };
  const actions = availableActions(job).filter((a) => can(needs[a]));
  const reportIssues = report ? reportProblems(report) : ["No report draft yet"];

  return (
    <main className="ops-page">
      <Link href="/ops" className="ops-back">
        ← All jobs
      </Link>
      <header className="ops-head">
        <div>
          <p className="ops-kicker">
            {job.id} · {job.product}
          </p>
          <h1>
            {job.propertyTitle} · {job.city}
          </h1>
        </div>
        <div className="ops-head-actions">
          <em className="ops-status">{statusLabel[job.status]}</em>
          <em className={`ops-pay ops-pay--${job.payment.toLowerCase()}`}>{paymentLabel[job.payment]}</em>
        </div>
      </header>

      {message && (
        <p className={`ops-message ops-message--${message.tone}`} role={message.tone === "bad" ? "alert" : "status"}>
          {message.text}
        </p>
      )}

      <div className="ops-detail">
        <div className="ops-main">
          <section className="ops-panel">
            <h2>Next steps</h2>
            {actions.length === 0 && <p className="ops-muted">No actions — this job is closed.</p>}
            <div className="ops-actions">
              {actions.includes("MARK_PAID") && (
                <button type="button" className="ops-button" onClick={() => run({ type: "MARK_PAID" }, "Payment recorded.")}>
                  Record payment ({formatInr(job.priceInr)})
                </button>
              )}
              {actions.includes("MARK_REFUNDED") && (
                <button type="button" className="ops-button" onClick={() => run({ type: "MARK_REFUNDED" }, "Refund marked complete.")}>
                  Mark refund completed
                </button>
              )}
              {actions.includes("START") && (
                <button type="button" className="ops-button ops-button--ghost" onClick={() => run({ type: "START" }, "Marked as started.", job.inspectorId ?? undefined)}>
                  Mark inspection started
                </button>
              )}
              {actions.includes("SUBMIT") && (
                <button type="button" className="ops-button ops-button--ghost" onClick={() => run({ type: "SUBMIT" }, "Marked as submitted.", job.inspectorId ?? undefined)}>
                  Mark inspection submitted
                </button>
              )}
              {actions.includes("BEGIN_QA") && (
                <button type="button" className="ops-button" onClick={() => run({ type: "BEGIN_QA" }, "QA review started.")}>
                  Start QA review
                </button>
              )}
              {actions.includes("APPROVE") && (
                <button type="button" className="ops-button" disabled={!qaComplete(job) || reportIssues.length > 0} onClick={() => run({ type: "APPROVE" }, "Report approved.")}>
                  Approve report
                </button>
              )}
              {actions.includes("DELIVER") && (
                <button type="button" className="ops-button" onClick={() => run({ type: "DELIVER" }, "Marked as delivered. (Customer notification is not connected yet.)")}>
                  Deliver report
                </button>
              )}
            </div>
            {actions.includes("APPROVE") && reportIssues.length > 0 && (
              <p className="ops-muted">
                Report not ready to approve: {reportIssues[0]}
                {reportIssues.length > 1 ? ` (+${reportIssues.length - 1} more)` : ""} — <Link href={`/reports/${job.id}`}>open the report editor</Link>.
              </p>
            )}
            {(actions.includes("START") || actions.includes("SUBMIT")) && (
              <p className="ops-muted">These steps normally come from the inspector app; they are here until the services are connected.</p>
            )}
            {actions.includes("SCHEDULE") && <ScheduleForm job={job} onSchedule={(a) => run(a, "Inspection scheduled.")} />}
            {actions.includes("RETURN_TO_INSPECTOR") && (
              <ReasonForm label="Return to inspector" placeholder="What must the inspector fix?" onSubmit={(reason) => run({ type: "RETURN_TO_INSPECTOR", reason }, "Returned to the inspector.")} />
            )}
            {actions.includes("CANCEL") && (
              <ReasonForm label="Cancel job" placeholder="Reason for cancellation" danger onSubmit={(reason) => run({ type: "CANCEL", reason }, job.payment === "PAID" ? "Cancelled. A refund is now pending." : "Cancelled.")} />
            )}
          </section>

          {job.qa.length > 0 && (
            <section className="ops-panel">
              <h2>QA review</h2>
              <p className="ops-muted">Check each finding against its evidence before approving. Requests for changes need a note.</p>
              <ul className="ops-qa">
                {job.qa.map((finding) => (
                  <QaRow
                    key={finding.findingId}
                    finding={finding}
                    editable={job.status === "QA_REVIEW" && can("qa.review")}
                    evidenceHref={customerReportUrl(job.propertyId, "evidence")}
                    onDecide={(decision, note) => run({ type: "SET_QA", findingId: finding.findingId, decision, note }, `${finding.findingId}: ${decisionText[decision].toLowerCase()}.`)}
                  />
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="ops-side">
          <section className="ops-panel">
            <h2>Job</h2>
            <dl className="ops-facts">
              <div><dt>Customer</dt><dd>{job.customerName}</dd></div>
              <div><dt>Property</dt><dd>{customerReportUrl(job.propertyId) ? <a href={customerReportUrl(job.propertyId) ?? undefined} target="_blank" rel="noreferrer">{job.propertyId} ↗</a> : job.propertyId}</dd></div>
              <div><dt>Requested</dt><dd>{formatDateTime(job.requestedAt)}</dd></div>
              <div><dt>Scheduled</dt><dd>{job.scheduledAt ? formatDateTime(job.scheduledAt) : "Not scheduled"}</dd></div>
              <div><dt>Inspector</dt><dd>{sampleInspectors.find((i) => i.id === job.inspectorId)?.name ?? "Not assigned"}</dd></div>
              <div><dt>Customer notes</dt><dd>{job.customerNotes || "None"}</dd></div>
            </dl>
          </section>
          <section className="ops-panel">
            <h2>Internal notes</h2>
            <textarea className="ops-input" rows={4} value={job.internalNotes} onChange={(e) => updateNotes(job.id, e.target.value)} placeholder="Visible to operations only" aria-label="Internal notes" />
          </section>
          <section className="ops-panel">
            <h2>Audit trail</h2>
            <ol className="ops-audit">
              {[...job.audit].reverse().map((entry, index) => (
                <li key={`${entry.at}-${index}`}>
                  <strong>{entry.action}</strong>
                  <small>
                    {formatDateTime(entry.at)} · {entry.actor}
                  </small>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </main>
  );
}

function ScheduleForm({ job, onSchedule }: { job: OpsJob; onSchedule: (action: Action) => boolean }) {
  const inspectors = sampleInspectors.filter((i) => i.city === job.city);
  const [inspectorId, setInspectorId] = useState(job.inspectorId ?? inspectors[0]?.id ?? "");
  const [when, setWhen] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSchedule({ type: "SCHEDULE", inspectorId, scheduledAt: when ? new Date(when).toISOString() : "" });
  };
  return (
    <form className="ops-form" onSubmit={submit}>
      <h3>{job.status === "SCHEDULED" ? "Reschedule" : "Schedule and assign"}</h3>
      <label>
        <span>Inspector ({job.city})</span>
        <select className="ops-input" value={inspectorId} onChange={(e) => setInspectorId(e.target.value)}>
          {inspectors.length === 0 && <option value="">No inspectors in {job.city}</option>}
          {inspectors.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Date and time</span>
        <input className="ops-input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
      </label>
      <button type="submit" className="ops-button">
        Save schedule
      </button>
    </form>
  );
}

function ReasonForm({ label, placeholder, danger = false, onSubmit }: { label: string; placeholder: string; danger?: boolean; onSubmit: (reason: string) => boolean }) {
  const [reason, setReason] = useState("");
  return (
    <form
      className="ops-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (onSubmit(reason)) setReason("");
      }}
    >
      <h3>{label}</h3>
      <input className="ops-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      <button type="submit" className={`ops-button${danger ? " ops-button--danger" : " ops-button--ghost"}`}>
        {label}
      </button>
    </form>
  );
}

function QaRow({
  finding,
  editable,
  evidenceHref,
  onDecide,
}: {
  finding: OpsJob["qa"][number];
  editable: boolean;
  evidenceHref: string | null;
  onDecide: (decision: QaDecision, note: string) => boolean;
}) {
  const [note, setNote] = useState(finding.note);
  return (
    <li className={`ops-qa-row ops-qa-row--${finding.decision.toLowerCase()}`}>
      <div>
        <span className="ops-card-id">
          {finding.findingId} · {finding.severity}
        </span>
        <strong>{finding.title}</strong>
        <small>
          {finding.evidenceCount} evidence items{" "}
          {evidenceHref && (
            <Link href={evidenceHref} target="_blank">
              Open evidence ↗
            </Link>
          )}
        </small>
        {finding.note && <p className="ops-muted">Note: {finding.note}</p>}
      </div>
      <div className="ops-qa-actions">
        <em>{decisionText[finding.decision]}</em>
        {editable && (
          <>
            <input className="ops-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (required for changes)" aria-label={`Note for ${finding.findingId}`} />
            <button type="button" className="ops-button ops-button--small" onClick={() => onDecide("APPROVED", note)}>
              Approve
            </button>
            <button type="button" className="ops-button ops-button--small ops-button--ghost" onClick={() => onDecide("CHANGES_REQUESTED", note)}>
              Request changes
            </button>
          </>
        )}
      </div>
    </li>
  );
}
