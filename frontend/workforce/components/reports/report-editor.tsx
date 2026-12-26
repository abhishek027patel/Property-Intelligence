"use client";

import Link from "next/link";
import { useState } from "react";
import type { DraftFinding, DraftSystem, ReportDraft } from "@pi/domain/report";
import { remediationRange, coverageProblems, reportProblems } from "@pi/domain/report";
import type { ReviewStatus } from "@pi/domain/property";
import type { AssessmentCoverage, ConfidenceBand, Severity, VerificationLevel } from "@pi/domain/trust";
import { coverageLabel, formatInrRange, verificationLabel } from "@pi/domain/trust";
import { statusLabel } from "@pi/domain/operations";
import { formatDateTime } from "@pi/domain/format";
import { useStaffRole } from "@/lib/auth/roles";
import { useOpsJob } from "@/lib/operations/ops-store";
import { useReport } from "@/lib/reports/report-store";
import PublishCorrection from "@/components/corrections/publish-correction";
import AiDraftPanel from "@/components/reports/ai-draft-panel";
import EstimateFromLibrary, { useCostLibrary } from "@/components/reports/estimate-from-library";
import { TableScroll } from "@/components/shell/table-scroll";

const coverages: AssessmentCoverage[] = ["ASSESSED", "LIMITED", "NOT_ACCESSIBLE", "NOT_ASSESSED"];
const severities: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
const bands: ConfidenceBand[] = ["HIGH", "MEDIUM", "LOW"];
const verifications: VerificationLevel[] = ["INSPECTOR_OBSERVED", "EVIDENCE_RECORDED", "PROFESSIONALLY_VERIFIED", "AI_DETECTED"];
const reviews: ReviewStatus[] = ["NOT_REQUIRED", "REQUIRED", "COMPLETED"];
const reviewText: Record<ReviewStatus, string> = { NOT_REQUIRED: "Not required", REQUIRED: "Required", COMPLETED: "Completed" };

function toNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value.replace(/[,₹\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** Report authoring (SSOT 140.4): QA turns an inspection into the customer report. Saved in this browser for now. */
export default function ReportEditor({ jobId }: { jobId: string }) {
  const { job, ready } = useOpsJob(jobId);
  const { report, versions, save, correction, inspected, revision, corrections, start, ready: reportReady, error: reportError, reload } = useReport(jobId);
  const { name, can } = useStaffRole();
  const library = useCostLibrary();
  const [draft, setDraft] = useState<ReportDraft | null>(report);
  const [saved, setSaved] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  // Without unsaved edits, the screen follows the report as the server holds it.
  if (report && saved && draft !== report) setDraft(report);

  if (!ready || !reportReady) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;
  if (reportError) return <main className="ops-page"><p className="ops-message ops-message--bad" role="alert">{reportError}</p></main>;
  if (!job) return <main className="ops-page"><h1>Job not found</h1><Link href="/reports">← Reports</Link></main>;

  const approved = job.status === "APPROVED" || job.status === "DELIVERED";
  const locked = (approved && !revision) || job.status === "CANCELLED" || !can("reports.edit");

  if (!draft) {
    const startable = ["SUBMITTED", "QA_REVIEW"].includes(job.status) && can("reports.edit");
    return (
      <main className="ops-page">
        <Link href="/reports" className="ops-back">← Reports</Link>
        <h1>{job.propertyTitle} · {job.city}</h1>
        <p className="ops-muted">No report draft yet for {job.id} ({statusLabel[job.status]}).</p>
        {startable ? (
          <button
            type="button"
            className="ops-button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void start(job, name).then((result) => {
                setBusy(false);
                if (!result.ok) setMessage({ tone: "bad", text: result.reason });
              });
            }}
          >
            Start report draft from inspection
          </button>
        ) : (
          <p className="ops-muted">A draft can be started once the inspection is submitted.</p>
        )}
        {message && <p className={`ops-message ops-message--${message.tone}`} role="alert">{message.text}</p>}
      </main>
    );
  }

  const problems = [...reportProblems(draft), ...coverageProblems(draft, inspected)];
  const total = remediationRange(draft);
  const saveNow = (next: ReportDraft, done: string) => {
    setBusy(true);
    void save(next, name).then((result) => {
      setBusy(false);
      if (result.ok) {
        setSaved(true);
        setMessage({ tone: "ok", text: done });
      } else setMessage({ tone: "bad", text: result.reason });
    });
  };
  const update = (patch: Partial<ReportDraft>) => {
    setDraft({ ...draft, ...patch });
    setSaved(false);
  };
  const setSystem = (name: DraftSystem["system"], patch: Partial<DraftSystem>) =>
    update({ systems: draft.systems.map((s) => (s.system === name ? { ...s, ...patch } : s)) });
  const setFinding = (id: string, patch: Partial<DraftFinding>) =>
    update({ findings: draft.findings.map((f) => (f.id === id ? { ...f, ...patch } : f)) });

  return (
    <main className="ops-page">
      <Link href="/reports" className="ops-back">← Reports</Link>
      <header className="ops-head">
        <div>
          <p className="ops-kicker">REPORT · {job.id} · VERSION {draft.version} · {statusLabel[job.status].toUpperCase()}</p>
          <h1>{draft.propertyTitle} · {draft.location}</h1>
          <p className="ops-muted">Last saved {formatDateTime(draft.updatedAt)} by {draft.updatedBy}{saved ? "" : " · unsaved changes"}</p>
        </div>
        <div className="ops-head-actions">
          <Link className="ops-button ops-button--ghost ops-link-button" href={`/print/reports/${job.id}`} target="_blank">
            Print / PDF preview ↗
          </Link>
          {!locked && (
            <button
              type="button"
              className="ops-button"
              disabled={saved || busy}
              onClick={() => saveNow(draft, "Saved as a new version.")}
            >
              {busy ? "Saving…" : "Save draft"}
            </button>
          )}
        </div>
      </header>

      {message && (
        <p className={`ops-message ops-message--${message.tone}`} role={message.tone === "bad" ? "alert" : "status"}>
          {message.text}
          {message.tone === "bad" && message.text.includes("Someone else saved") && (
            <>
              {" "}
              <button type="button" className="ops-link-danger" onClick={() => { setSaved(true); setMessage(null); void reload(); }}>
                Load their version (your unsaved changes are discarded)
              </button>
            </>
          )}
        </p>
      )}
      {correction && !locked && (
        <section className="ops-message ops-message--bad" aria-labelledby="correction-title">
          <h2 id="correction-title">The inspector corrected this inspection</h2>
          <p>It was submitted again {formatDateTime(correction.submittedAt)}, after this report was last saved. Check the report against it; it cannot be approved before you save it.</p>
          {correction.added.length > 0 && <p>New issues, not in this report: {correction.added.map((f) => f.title).join(", ")}.</p>}
          {correction.removed.length > 0 && <p>No longer recorded as issues: {correction.removed.map((f) => f.title).join(", ")}. Remove them below if they do not belong in the report.</p>}
          <div className="ops-actions">
            {correction.added.some((f) => !draft.findings.some((x) => x.id === f.id)) && (
              <button type="button" className="ops-button" onClick={() => update({ findings: [...draft.findings, ...correction.added.filter((f) => !draft.findings.some((x) => x.id === f.id))] })}>Add the new issues</button>
            )}
            <button type="button" className="ops-button ops-button--ghost" disabled={busy} onClick={() => saveNow(draft, "Checked and saved as a new version.")}>I have checked it: save</button>
          </div>
        </section>
      )}
      {revision && (
        <PublishCorrection jobId={job.id} accepted={corrections.filter((c) => c.status === "ACCEPTED")} approvedVersion={revision.approvedVersion} version={draft.version} ready={saved && problems.length === 0} mayPublish={can("reports.approve")} onPublished={(text) => { setMessage({ tone: "ok", text }); void reload(); }} />
      )}
      {locked && <p className="ops-message ops-message--ok">{!can("reports.edit") ? "Read-only for your role." : approved ? <>This report is approved and locked. Found a mistake? <Link href={`/ops/jobs/${job.id}#corrections-title`}>Report it on the job page</Link>; once QA accepts it, the report opens here for correction.</> : "This job is closed."}</p>}

      <div className="ops-detail">
        <div className="ops-main">
          <fieldset className="ops-panel ops-fieldset" disabled={locked}>
            <legend>Summary</legend>
            <label className="ops-field"><span>Inspection date</span><input className="ops-input" type="date" value={draft.inspectedOn ?? ""} onChange={(e) => update({ inspectedOn: e.target.value || null })} /></label>
            <label className="ops-field"><span>Decision signal (one line)</span><input className="ops-input" value={draft.decisionSignal} maxLength={140} onChange={(e) => update({ decisionSignal: e.target.value })} placeholder="For example: Proceed with three conditions." /></label>
            <label className="ops-field"><span>Executive summary</span><textarea className="ops-input" rows={3} value={draft.summary} onChange={(e) => update({ summary: e.target.value })} /></label>
            <label className="ops-field"><span>What to do next</span><textarea className="ops-input" rows={2} value={draft.nextSteps} onChange={(e) => update({ nextSteps: e.target.value })} /></label>
            <label className="ops-field"><span>Report basis and limitations</span><textarea className="ops-input" rows={3} value={draft.basis} onChange={(e) => update({ basis: e.target.value })} /></label>
          </fieldset>

          <fieldset className="ops-panel ops-fieldset" disabled={locked}>
            <legend>Systems — coverage, not scores</legend>
            <TableScroll label="Findings"><table className="ops-table">
              <thead><tr><th>System</th><th>Coverage</th><th>Reason if not fully assessed</th></tr></thead>
              <tbody>
                {draft.systems.map((s) => (
                  <tr key={s.system}>
                    <td>{s.system}</td>
                    <td>
                      <select className="ops-input" value={s.coverage ?? ""} onChange={(e) => setSystem(s.system, { coverage: (e.target.value || null) as AssessmentCoverage | null })} aria-label={`${s.system} coverage`}>
                        <option value="">Choose…</option>
                        {coverages.map((c) => <option key={c} value={c}>{coverageLabel[c]}</option>)}
                      </select>
                      {inspected?.map((i) => i.system === s.system && i.coverage && i.coverage !== s.coverage && <p key={i.system} className="ops-muted">The inspector recorded: {coverageLabel[i.coverage]}</p>)}
                    </td>
                    <td><input className="ops-input" value={s.note} onChange={(e) => setSystem(s.system, { note: e.target.value })} disabled={s.coverage === "ASSESSED"} aria-label={`${s.system} reason`} /></td>
                  </tr>
                ))}
              </tbody>
            </table></TableScroll>
          </fieldset>

          <fieldset className="ops-panel ops-fieldset" disabled={locked}>
            <legend>Findings ({draft.findings.length})</legend>
            {draft.findings.length === 0 && <p className="ops-muted">No findings — the report will say no issue was observed in the assessed areas.</p>}
            {draft.findings.map((f) => (
              <article key={f.id} className="ops-finding">
                <header>
                  <span className="ops-card-id">{f.id}</span>
                  {!locked && <button type="button" className="ops-link-danger" onClick={() => update({ findings: draft.findings.filter((x) => x.id !== f.id) })}>Remove</button>}
                </header>
                <div className="ops-grid-2">
                  <label className="ops-field"><span>Title</span><input className="ops-input" value={f.title} onChange={(e) => setFinding(f.id, { title: e.target.value })} /></label>
                  <label className="ops-field"><span>Location</span><input className="ops-input" value={f.location} onChange={(e) => setFinding(f.id, { location: e.target.value })} /></label>
                  <label className="ops-field"><span>System</span>
                    <select className="ops-input" value={f.system} onChange={(e) => setFinding(f.id, { system: e.target.value as DraftFinding["system"] })}>
                      {draft.systems.map((s) => <option key={s.system}>{s.system}</option>)}
                    </select>
                  </label>
                  <label className="ops-field"><span>Severity</span>
                    <select className="ops-input" value={f.severity} onChange={(e) => setFinding(f.id, { severity: e.target.value as Severity })}>
                      {severities.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </label>
                </div>
                <label className="ops-field"><span>Observation (what was seen — not the cause)</span><textarea className="ops-input" rows={2} value={f.summary} onChange={(e) => setFinding(f.id, { summary: e.target.value })} /></label>
                <div className="ops-grid-2">
                  <label className="ops-field"><span>Confidence</span>
                    <select className="ops-input" value={f.confidenceBand} onChange={(e) => setFinding(f.id, { confidenceBand: e.target.value as ConfidenceBand })}>
                      {bands.map((b) => <option key={b}>{b}</option>)}
                    </select>
                  </label>
                  <label className="ops-field"><span>Confidence basis</span><input className="ops-input" value={f.confidenceBasis} onChange={(e) => setFinding(f.id, { confidenceBasis: e.target.value })} /></label>
                  <label className="ops-field"><span>Verification</span>
                    <select className="ops-input" value={f.verification} onChange={(e) => setFinding(f.id, { verification: e.target.value as VerificationLevel })}>
                      {verifications.map((v) => <option key={v} value={v}>{verificationLabel[v]}</option>)}
                    </select>
                  </label>
                  <label className="ops-field"><span>Professional review</span>
                    <select className="ops-input" value={f.professionalReview} onChange={(e) => setFinding(f.id, { professionalReview: e.target.value as ReviewStatus })}>
                      {reviews.map((r) => <option key={r} value={r}>{reviewText[r]}</option>)}
                    </select>
                  </label>
                  {f.professionalReview === "COMPLETED" && <label className="ops-field"><span>Reviewed by (name, qualification, registration number; shown to the customer)</span><input className="ops-input" value={f.professional ?? ""} maxLength={200} onChange={(e) => setFinding(f.id, { professional: e.target.value })} /></label>}
                </div>
                <div className="ops-grid-3">
                  <label className="ops-field"><span>Estimate from (₹)</span><input className="ops-input" inputMode="numeric" value={f.estimateMin ?? ""} disabled={f.needsQuote} onChange={(e) => setFinding(f.id, { estimateMin: toNumber(e.target.value), estimateBasis: "" })} /></label>
                  <label className="ops-field"><span>Estimate to (₹)</span><input className="ops-input" inputMode="numeric" value={f.estimateMax ?? ""} disabled={f.needsQuote} onChange={(e) => setFinding(f.id, { estimateMax: toNumber(e.target.value), estimateBasis: "" })} /></label>
                  <label className="ops-check"><input type="checkbox" checked={f.needsQuote} onChange={(e) => setFinding(f.id, { needsQuote: e.target.checked, ...(e.target.checked ? { estimateMin: null, estimateMax: null, estimateBasis: "" } : {}) })} /> Needs a vendor quote</label>
                </div>
                {!f.needsQuote && !locked && <EstimateFromLibrary finding={f} location={draft.location} library={library} onApply={(patch) => setFinding(f.id, patch)} />}
                {!f.needsQuote && (
                  <label className="ops-field"><span>Estimate basis (shown to the customer: assumptions, exclusions, source, date)</span>
                    <textarea className="ops-input" rows={2} value={f.estimateBasis ?? ""} maxLength={1200} disabled={locked} onChange={(e) => setFinding(f.id, { estimateBasis: e.target.value })} />
                  </label>
                )}
                <label className="ops-field"><span>Recommendation</span><input className="ops-input" value={f.recommendation} onChange={(e) => setFinding(f.id, { recommendation: e.target.value })} /></label>
              </article>
            ))}
            {!locked && (
              <button
                type="button"
                className="ops-button ops-button--ghost"
                onClick={() => {
                  const next = `F-${String(draft.findings.length + 1).padStart(3, "0")}-${Date.now().toString(36).slice(-3).toUpperCase()}`;
                  update({ findings: [...draft.findings, { id: next, title: "", system: "Structure", location: "", summary: "", severity: "MEDIUM", confidenceBand: "MEDIUM", confidenceBasis: "", verification: "INSPECTOR_OBSERVED", needsQuote: false, estimateMin: null, estimateMax: null, recommendation: "", professionalReview: "NOT_REQUIRED" }] });
                }}
              >
                + Add finding
              </button>
            )}
          </fieldset>
        </div>

        <aside className="ops-side">
          {!locked && !revision && <AiDraftPanel jobId={job.id} draft={draft} onApply={update} onApplyFinding={setFinding} />}
          <section className="ops-panel">
            <h2>Ready to approve?</h2>
            {problems.length === 0 ? (
              <p className="ops-message ops-message--ok">{revision ? "All checks pass. Publish it above." : approved ? "Approved." : "All checks pass. Approve it from the job page."}</p>
            ) : (
              <ul className="ops-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
            )}
            <p className="ops-muted">Checks: required text, coverage reasons, estimate ranges or quote flags, AI-detected findings reviewed, and no wording that implies certification or a guarantee.</p>
            <Link href={`/ops/jobs/${job.id}`}>Open job {job.id} →</Link>
          </section>
          {versions.length > 0 && (
            <section className="ops-panel">
              <h2>Versions ({versions.length})</h2>
              <ol className="ops-audit">
                {[...versions].reverse().slice(0, 10).map((v) => (
                  <li key={v.version}>
                    <strong>Version {v.version}</strong>
                    <small>{formatDateTime(v.savedAt)} · {v.savedBy}</small>
                  </li>
                ))}
              </ol>
            </section>
          )}
          <section className="ops-panel">
            <h2>Remediation estimate</h2>
            <p className="ops-big">{total ? formatInrRange(total) : "No priced findings"}</p>
            <p className="ops-muted">Sum of platform estimates. Findings needing a quote are excluded.</p>
          </section>
        </aside>
      </div>
    </main>
  );
}
