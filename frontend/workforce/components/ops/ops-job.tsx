"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { OpsJob, QaDecision } from "@pi/domain/operations";
import { paymentLabel, statusLabel } from "@pi/domain/operations";
import { useOpsJob } from "@/lib/operations/ops-store";
import { availableActions, qaComplete, waitingFor, type Action } from "@pi/domain/job-workflow";
import { jobActionPermission } from "@pi/domain/access";
import { formatInr } from "@pi/domain/trust";
import { amountDue, balance, exactInr } from "@pi/domain/payments";
import { formatDateTime } from "@pi/domain/format";
import { useStaffRole } from "@/lib/auth/roles";
import { customerReportUrl } from "@/lib/config";
import { CORRECTABLE } from "@pi/domain/report-corrections";
import CorrectionsPanel from "@/components/corrections/corrections-panel";
import { useReport } from "@/lib/reports/report-store";
import { coverageProblems, reportProblems } from "@pi/domain/report";
import { useInspectors, type InspectorRow } from "@/lib/inspectors/inspectors-store";
import { usingApi } from "@/lib/api/client";
import { paymentMethods, paymentRecords, recordPayment, type PaymentMethod } from "@/lib/payments/payments";
import { photosForFinding, useJobEvidence, type JobEvidence } from "@/lib/evidence/evidence";
import EvidenceThumb from "@/components/evidence/evidence-thumb";
import PhotoNote from "@/components/evidence/photo-note";
import { organiseEvidence } from "@pi/domain/ai-photo-check";

const decisionText: Record<QaDecision, string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  CHANGES_REQUESTED: "Changes requested",
};

/** One job: actions allowed by the workflow, QA review, notes and audit trail. */
export default function OpsJobView({ jobId }: { jobId: string }) {
  const { jobs, job, dispatch, updateNotes, ready, error } = useOpsJob(jobId);
  const { name, can } = useStaffRole();
  const { report, inspected, corrections, reload: reloadReport } = useReport(jobId);
  const { inspectors } = useInspectors(jobs);
  const { items: evidence, replace: replaceEvidence } = useJobEvidence(jobId);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (error && !job) return <main className="ops-page"><p className="ops-message ops-message--bad" role="alert">{error}</p></main>;
  if (!ready) return <main className="ops-page"><p className="ops-muted">Loading job…</p></main>;
  if (!job) {
    return (
      <main className="ops-page">
        <h1>Job not found</h1>
        <Link href="/ops">← All jobs</Link>
      </main>
    );
  }

  const run = async (action: Action, okText: string, actor?: string): Promise<boolean> => {
    setBusy(true);
    const result = await dispatch(job.id, action, actor ?? name);
    setBusy(false);
    setMessage(result.ok ? { tone: "ok", text: okText } : { tone: "bad", text: result.reason });
    return result.ok;
  };
  // Same permission list as the API (@pi/domain/access). Inspector steps stay visible to staff who
  // schedule jobs, for when the inspector app is not used (sample mode only).
  const allowed = (a: Action["type"]) => can(jobActionPermission[a]) || (!usingApi && (a === "START" || a === "SUBMIT") && can("jobs.schedule"));
  const actions = availableActions(job).filter(allowed);
  const reportIssues = report ? [...reportProblems(report), ...coverageProblems(report, inspected)] : ["No report draft yet"];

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
            {actions.length === 0 && <p className="ops-muted">{waitingFor(job) ?? `Nothing left to do: this job is ${statusLabel[job.status].toLowerCase()}.`}</p>}
            <div className="ops-actions">
              {!usingApi && actions.includes("MARK_PAID") && (
                <button type="button" className="ops-button" disabled={busy} onClick={() => void run({ type: "MARK_PAID" }, "Payment recorded.")}>
                  Record payment ({formatInr(job.priceInr)})
                </button>
              )}
              {!usingApi && actions.includes("MARK_REFUNDED") && (
                <button type="button" className="ops-button" disabled={busy} onClick={() => void run({ type: "MARK_REFUNDED" }, "Refund marked complete.")}>
                  Mark refund completed
                </button>
              )}
              {actions.includes("START") && (
                <button type="button" className="ops-button ops-button--ghost" onClick={() => void run({ type: "START" }, "Marked as started.", job.inspectorId ?? undefined)}>
                  Mark inspection started
                </button>
              )}
              {!usingApi && actions.includes("SUBMIT") && (
                <button type="button" className="ops-button ops-button--ghost" onClick={() => void run({ type: "SUBMIT" }, "Marked as submitted.", job.inspectorId ?? undefined)}>
                  Mark inspection submitted
                </button>
              )}
              {actions.includes("BEGIN_QA") && (
                <button type="button" className="ops-button" onClick={() => void run({ type: "BEGIN_QA" }, "QA review started.")}>
                  Start QA review
                </button>
              )}
              {actions.includes("APPROVE") && (
                <button type="button" className="ops-button" disabled={!qaComplete(job) || reportIssues.length > 0} onClick={() => void run({ type: "APPROVE" }, "Report approved.")}>
                  Approve report
                </button>
              )}
              {actions.includes("DELIVER") && (
                <button type="button" className="ops-button" onClick={() => void run({ type: "DELIVER" }, "Marked as delivered.")}>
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
            {job.paymentReview && (
              <div className="ops-message ops-message--bad" role="note">
                <p>{job.paymentReview.reason} {exactInr(job.paymentReview.amountInr)} should go back to the customer{job.payment === "PENDING" ? ", or take the rest of the price" : ""}. Return it, then record it here.</p>
              </div>
            )}
            {usingApi && job.paymentReview && job.payment !== "REFUND_PENDING" && can("refunds.complete") && (
              <PaymentForm key="return" job={job} kind="REFUND" onDone={(text, ok) => setMessage({ tone: ok ? "ok" : "bad", text })} />
            )}
            {usingApi && actions.includes("MARK_PAID") && (
              <PaymentForm job={job} kind="PAYMENT" onDone={(text, ok) => setMessage({ tone: ok ? "ok" : "bad", text })} />
            )}
            {usingApi && actions.includes("MARK_REFUNDED") && (
              <PaymentForm job={job} kind="REFUND" onDone={(text, ok) => setMessage({ tone: ok ? "ok" : "bad", text })} />
            )}
            {actions.includes("SCHEDULE") && <ScheduleForm job={job} inspectors={inspectors} onSchedule={(a) => run(a, "Inspection scheduled.")} />}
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
              <EvidenceFlags flags={organiseEvidence(job.qa.filter((q) => q.findingId !== "COVERAGE").map((q) => ({ findingId: q.findingId, title: q.title, severity: q.severity })), evidence).flags} />
              <ul className="ops-qa">
                {job.qa.map((finding) => (
                  <QaRow
                    key={finding.findingId}
                    finding={finding}
                    editable={job.status === "QA_REVIEW" && can("qa.review")}
                    evidenceHref={customerReportUrl(job.propertyId, "evidence")}
                    photos={photosForFinding(evidence, finding.findingId)}
                    canCheckPhotos={can("qa.review")}
                    onPhotoUpdated={replaceEvidence}
                    onDecide={(decision, note) => run({ type: "SET_QA", findingId: finding.findingId, decision, note }, `${finding.findingId}: ${decisionText[decision].toLowerCase()}.`)}
                  />
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="ops-side">
          {usingApi && report && CORRECTABLE.includes(job.status) && <CorrectionsPanel jobId={job.id} report={report} corrections={corrections} onChanged={() => void reloadReport()} />}
          <section className="ops-panel">
            <h2>Job</h2>
            <dl className="ops-facts">
              <div><dt>Customer</dt><dd>{job.customerName}</dd></div>
              <div><dt>Property</dt><dd>{customerReportUrl(job.propertyId) ? <a href={customerReportUrl(job.propertyId) ?? undefined} target="_blank" rel="noreferrer">{job.propertyId} ↗</a> : job.propertyId}</dd></div>
              <div><dt>Requested</dt><dd>{formatDateTime(job.requestedAt)}</dd></div>
              <div><dt>Scheduled</dt><dd>{job.scheduledAt ? formatDateTime(job.scheduledAt) : "Not scheduled"}</dd></div>
              <div><dt>Inspector</dt><dd>{inspectors.find((i) => i.id === job.inspectorId)?.name ?? job.inspectorId ?? "Not assigned"}</dd></div>
              <div><dt>Customer notes</dt><dd>{job.customerNotes || "None"}</dd></div>
            </dl>
          </section>
          <NotesPanel key={`${job.id}-${job.internalNotes}`} initial={job.internalNotes} onSave={async (text) => {
            const result = await updateNotes(job.id, text);
            setMessage(result.ok ? { tone: "ok", text: "Notes saved." } : { tone: "bad", text: result.reason });
            return result.ok;
          }} />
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

function ScheduleForm({ job, inspectors: all, onSchedule }: { job: OpsJob; inspectors: InspectorRow[]; onSchedule: (action: Action) => Promise<boolean> }) {
  const inspectors = all.filter((i) => i.active && i.cities.some((c) => c.toLowerCase() === job.city.toLowerCase()));
  // Until someone chooses: the one assigned, or the first. Worked out each time, because the list arrives after the form.
  const [chosen, setChosen] = useState<string | null>(null);
  const inspectorId = [chosen, job.inspectorId].find((id) => inspectors.some((i) => i.id === id)) ?? inspectors[0]?.id ?? "";
  const [when, setWhen] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void onSchedule({ type: "SCHEDULE", inspectorId, scheduledAt: when ? new Date(when).toISOString() : "" });
  };
  return (
    <form className="ops-form" onSubmit={submit}>
      <h3>{job.status === "SCHEDULED" ? "Reschedule" : "Schedule and assign"}</h3>
      <label>
        <span>Inspector ({job.city})</span>
        <select className="ops-input" value={inspectorId} onChange={(e) => setChosen(e.target.value)}>
          {inspectors.length === 0 && <option value="">No inspectors in {job.city}</option>}
          {inspectors.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} · {i.workload.upcoming} upcoming{i.unavailable.length ? ` · away ${i.unavailable.map((u) => (u.from === u.to ? u.from : `${u.from}–${u.to}`)).join(", ")}` : ""}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Date and time</span>
        <input className="ops-input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
      </label>
      <button type="submit" className="ops-button" disabled={!inspectorId || !when}>
        Save schedule
      </button>
    </form>
  );
}

function ReasonForm({ label, placeholder, danger = false, onSubmit }: { label: string; placeholder: string; danger?: boolean; onSubmit: (reason: string) => Promise<boolean> }) {
  const [reason, setReason] = useState("");
  return (
    <form
      className="ops-form"
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit(reason).then((ok) => ok && setReason(""));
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
  photos,
  canCheckPhotos,
  onPhotoUpdated,
  onDecide,
}: {
  finding: OpsJob["qa"][number];
  editable: boolean;
  evidenceHref: string | null;
  photos: JobEvidence[];
  canCheckPhotos: boolean;
  onPhotoUpdated: (next: JobEvidence) => void;
  onDecide: (decision: QaDecision, note: string) => Promise<boolean>;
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
        {photos.length > 0 && (
          <div className="ops-thumbs" aria-label={`Photos for ${finding.findingId}`}>
            {photos.map((p) => (
              <figure key={p.id} className="ops-thumb-figure">
                <EvidenceThumb item={p} />
                <PhotoNote item={p} canCheck={canCheckPhotos} onUpdated={onPhotoUpdated} />
              </figure>
            ))}
          </div>
        )}
        {finding.note && <p className="ops-muted">Note: {finding.note}</p>}
      </div>
      <div className="ops-qa-actions">
        <em>{decisionText[finding.decision]}</em>
        {editable && (
          <>
            <input className="ops-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (required for changes)" aria-label={`Note for ${finding.findingId}`} />
            <button type="button" className="ops-button ops-button--small" onClick={() => void onDecide("APPROVED", note)}>
              Approve
            </button>
            <button type="button" className="ops-button ops-button--small ops-button--ghost" onClick={() => void onDecide("CHANGES_REQUESTED", note)}>
              Request changes
            </button>
          </>
        )}
      </div>
    </li>
  );
}

function NotesPanel({ initial, onSave }: { initial: string; onSave: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  return (
    <section className="ops-panel">
      <h2>Internal notes</h2>
      <textarea className="ops-input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Visible to staff only" aria-label="Internal notes" maxLength={5000} />
      <button
        type="button"
        className="ops-button ops-button--ghost ops-button--small"
        disabled={saving || text === initial}
        onClick={() => {
          setSaving(true);
          void onSave(text).finally(() => setSaving(false));
        }}
      >
        {saving ? "Saving…" : "Save notes"}
      </button>
    </section>
  );
}

/** Manual payment or refund with its reference (SSOT 140.4 Payments; API mode). */
function PaymentForm({ job, kind, onDone }: { job: OpsJob; kind: "PAYMENT" | "REFUND"; onDone: (text: string, ok: boolean) => void }) {
  // What is due, from the records: a payment is always the full amount; a refund may be less, with the reason in the note.
  const [due, setDue] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [amount, setAmount] = useState("");
  useEffect(() => {
    let live = true;
    void paymentRecords(job.id).then((records) => {
      if (!live) return;
      const n = amountDue(kind, job, balance(records));
      setDue(n);
      setAmount(String(n));
    }, () => live && setFailed(true));
    return () => { live = false; };
  }, [job, kind]);
  const [method, setMethod] = useState<PaymentMethod>("UPI");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const result = await recordPayment({ jobId: job.id, kind, amountInr: Math.round(Number(amount)), method, reference, note });
    setSaving(false);
    onDone(result.ok ? (kind === "PAYMENT" ? "Payment recorded." : "Refund recorded.") : result.reason, result.ok);
  };
  return (
    <form className="ops-form" onSubmit={(e) => void submit(e)}>
      <h3>{kind === "PAYMENT" ? "Record payment received" : "Record refund paid"}</h3>
      {failed && <p className="ops-message ops-message--bad" role="alert">The amount due could not be loaded. Reload the page to record it.</p>}
      <label>
        <span>Amount (₹)</span>
        <input className="ops-input" inputMode="numeric" value={amount} readOnly={kind === "PAYMENT"} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))} />
        {kind === "PAYMENT" && <small className="ops-muted">The full price. Part payments are not taken.</small>}
      </label>
      <label>
        <span>Method</span>
        <select className="ops-input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
          {paymentMethods.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </label>
      <label>
        <span>Reference (UTR, transaction id or receipt number)</span>
        <input className="ops-input" value={reference} onChange={(e) => setReference(e.target.value)} required minLength={3} maxLength={120} />
      </label>
      <label>
        <span>{kind === "REFUND" && due !== null && Number(amount) < due ? "Why less than the full amount goes back" : "Note (optional)"}</span>
        <input className="ops-input" required={kind === "REFUND" && due !== null && Number(amount) < due} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      </label>
      <button type="submit" className="ops-button" disabled={saving || due === null}>
        {saving ? "Saving…" : kind === "PAYMENT" ? "Record payment" : "Record refund"}
      </button>
    </form>
  );
}

/** What QA should check first: findings without photos (facts) and AI notes about misfiled or unusable photos (suggestions). */
function EvidenceFlags({ flags }: { flags: ReturnType<typeof organiseEvidence>["flags"] }) {
  if (flags.length === 0) return null;
  return (
    <div className="evidence-flags" role="note">
      <strong>Evidence to check first</strong>
      <ul>
        {flags.map((f) => (
          <li key={`${f.kind}-${f.findingId}-${f.photoId ?? ""}`}>
            {f.fromAi && <span className="ai-review__flag">AI note · </span>}
            {f.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
