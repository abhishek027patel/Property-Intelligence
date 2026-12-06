"use client";

import { coverageLabel, confidenceLabel, formatInrRange, verificationLabel } from "@pi/domain/trust";
import { remediationRange, reportProblems } from "@pi/domain/report";
import { formatDate } from "@pi/domain/format";
import { useOpsJobs } from "@/lib/operations/ops-store";
import { useReport } from "@/lib/reports/report-store";

const reviewText = { NOT_REQUIRED: "Not required", REQUIRED: "Required before commitment", COMPLETED: "Completed" } as const;

/**
 * Printable Property Health Report (SSOT 130.8: print/export-friendly). Use the browser's
 * "Save as PDF". Shows a DRAFT banner until the job's report is approved.
 */
export default function ReportPrint({ jobId }: { jobId: string }) {
  const { jobs, ready } = useOpsJobs();
  const { report, ready: reportReady } = useReport(jobId);
  const job = jobs.find((j) => j.id === jobId);
  if (!ready || !reportReady) return <p className="rp-note">Loading…</p>;
  if (!job || !report) return <p className="rp-note">No report draft for {jobId}.</p>;

  const approved = job.status === "APPROVED" || job.status === "DELIVERED";
  const problems = reportProblems(report);
  const total = remediationRange(report);

  return (
    <div className="rp-page">
      <div className="rp-toolbar">
        <button type="button" onClick={() => window.print()}>Print / Save as PDF</button>
        <span>{approved ? "Approved report" : `Draft · ${problems.length} open check${problems.length === 1 ? "" : "s"}`}</span>
      </div>

      {!approved && <p className="rp-draft">DRAFT — NOT APPROVED — NOT FOR CUSTOMER USE</p>}

      <header className="rp-header">
        <div>
          <p className="rp-brand">PROPERTY INTELLIGENCE</p>
          <h1>Property Health Report</h1>
          <p className="rp-sub">{report.propertyTitle} · {report.location}</p>
        </div>
        <dl>
          <div><dt>Property ID</dt><dd>{report.propertyId}</dd></div>
          <div><dt>Inspection</dt><dd>{report.inspectedOn ? formatDate(report.inspectedOn) : "—"}</dd></div>
          <div><dt>Report</dt><dd>{report.jobId} · v{report.version}</dd></div>
        </dl>
      </header>

      <section className="rp-section">
        <h2>{report.decisionSignal || "Decision signal not written"}</h2>
        <p>{report.summary}</p>
        <h3>What to do next</h3>
        <p>{report.nextSteps}</p>
        <p className="rp-total">Estimated remediation for priced findings: <strong>{total ? formatInrRange(total) : "none priced"}</strong> (platform estimate, not a quote)</p>
      </section>

      <section className="rp-section">
        <h2>What was assessed</h2>
        <table className="rp-table">
          <thead><tr><th>System</th><th>Coverage</th><th>Note</th></tr></thead>
          <tbody>
            {report.systems.map((s) => (
              <tr key={s.system}>
                <td>{s.system}</td>
                <td>{s.coverage ? coverageLabel[s.coverage] : "Not recorded"}</td>
                <td>{s.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="rp-small">“Not assessed” and “Not accessible” do not mean the area passed.</p>
      </section>

      <section className="rp-section">
        <h2>Findings ({report.findings.length})</h2>
        {report.findings.length === 0 && <p>No issue was observed in the assessed areas.</p>}
        {report.findings.map((f) => (
          <article key={f.id} className="rp-finding">
            <header>
              <span className={`rp-sev rp-sev--${f.severity.toLowerCase()}`}>{f.severity}</span>
              <h3>{f.title}</h3>
              <span className="rp-id">{f.id}</span>
            </header>
            <p className="rp-small">{f.system} · {f.location}</p>
            <p>{f.summary}</p>
            <dl className="rp-facts">
              <div><dt>Confidence</dt><dd>{confidenceLabel[f.confidenceBand]} — {f.confidenceBasis}</dd></div>
              <div><dt>Verification</dt><dd>{verificationLabel[f.verification]}</dd></div>
              <div><dt>Estimated cost</dt><dd>{f.needsQuote ? "Needs a vendor quote" : f.estimateMin !== null && f.estimateMax !== null ? `${formatInrRange({ min: f.estimateMin, max: f.estimateMax })} (estimate)` : "—"}</dd></div>
              <div><dt>Professional review</dt><dd>{reviewText[f.professionalReview]}</dd></div>
            </dl>
            <p><strong>Recommendation:</strong> {f.recommendation}</p>
          </article>
        ))}
      </section>

      <section className="rp-section rp-basis">
        <h2>Report basis and limitations</h2>
        <p>{report.basis}</p>
        <p className="rp-small">Evidence for each finding is available in the online report. This report is decision support, not a certificate of structural safety, title, valuation or loan eligibility.</p>
      </section>
    </div>
  );
}
