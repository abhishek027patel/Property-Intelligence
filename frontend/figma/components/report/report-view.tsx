import Eyebrow from "@/components/ui/eyebrow";
import { OpenEvidenceButton } from "@/components/workspace/evidence-context";
import type { Finding, HealthReport, ReviewStatus } from "@pi/domain/property";
import { confidenceLabel, coverageLabel, formatInrRange, issueLabel, verificationLabel } from "@pi/domain/trust";
import CoverageRing from "./coverage-ring";
import ReportMistake from "./report-mistake";

function SectionTitle({ index, title, note }: { index: string; title: string; note?: string }) {
  return (
    <div className="report-section-title">
      <div>
        <span>{index}</span>
        <h2>{title}</h2>
      </div>
      {note && <p>{note}</p>}
    </div>
  );
}

const reviewText: Record<ReviewStatus, string> = {
  REQUIRED: "Review required",
  COMPLETED: "Reviewed",
  NOT_REQUIRED: "Not required",
};

const severityTone: Record<Finding["severity"], string> = {
  CRITICAL: "warn",
  HIGH: "warn",
  MEDIUM: "warn",
  LOW: "blue",
};

const confidenceBars = { LOW: 0, MEDIUM: 1, HIGH: 2 } as const;

const sections = [
  ["summary", "Summary"],
  ["systems", "Systems"],
  ["findings", "Findings"],
  ["recommendations", "Recommendations"],
  ["basis", "Report basis"],
] as const;

function formatLongDate(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

/** Property Health Report — digital report view (SSOT Phase 5), from the approved Figma workspace. */
export default function ReportView({ report, isSample, propertyId }: { report: HealthReport; isSample: boolean; propertyId: string }) {
  return (
    <>
      {report.corrections?.length ? (
        <section className="report-corrected" aria-label="Corrections to this report">
          {[...report.corrections].reverse().map((c) => <p key={c.at}><b>Corrected {formatLongDate(c.at)}</b> {c.text}</p>)}
        </section>
      ) : null}
      <section className="report-cover">
        <div className="report-cover__copy">
          <Eyebrow>Property Health Report / {formatLongDate(report.issuedAt)}</Eyebrow>
          <h1>
            Clear enough
            <br />
            to act on.
          </h1>
          <p>
            Independent condition, document and cost intelligence for this property. Every consequential claim links to
            inspectable evidence.
          </p>
          <div className="report-stamp">
            <i />
            <span>
              <b>{isSample ? "SAMPLE · PROFESSIONAL REVIEW" : "PROFESSIONAL REVIEW"}</b>
              {report.reviewerLabel}
            </span>
          </div>
        </div>
        <div className="report-score-panel">
          <CoverageRing systems={report.systems} />
          <div>
            <span>REPORT CONFIDENCE</span>
            <strong>{confidenceLabel[report.confidence.band]}</strong>
            <small>
              {report.evidenceCount} evidence items · {report.sourceCount} sources
            </small>
          </div>
        </div>
      </section>

      <nav className="report-subnav" aria-label="Report sections">
        {sections.map(([id, label]) => (
          <a href={`#${id}`} key={id}>
            {label}
          </a>
        ))}
      </nav>

      <section className="report-summary" id="summary">
        <SectionTitle
          index="01 / EXECUTIVE SUMMARY"
          title={report.decisionSignal}
          note="Decision support, not a guarantee of future performance."
        />
        <div className="report-summary__grid">
          <article>
            <span>WHAT WE KNOW</span>
            <p>{report.whatWeKnow}</p>
          </article>
          <article>
            <span>EVIDENCE BASE</span>
            <p>
              <b>{report.evidenceCount} evidence items</b> from inspection, photographs, measurements and{" "}
              {report.documentCount} property documents.
            </p>
          </article>
          <article className="report-next">
            <span>WHAT TO DO NEXT</span>
            <p>{report.nextSteps}</p>
          </article>
        </div>
      </section>

      <section className="report-health-section" id="systems">
        <SectionTitle
          index="02 / SYSTEMS"
          title="Six systems. One connected view."
          note="What was assessed and what was found — not a score, and not market value."
        />
        <div className="pi-condition-grid">
          {report.systems.map((system) => (
            <article key={system.system} className={system.coverage !== "ASSESSED" ? "is-limited" : ""}>
              <header>
                <span>{system.system}</span>
                <i className={`pi-tone pi-tone--${system.tone}`} />
              </header>
              <strong>
                {system.issueCount}
                <small>{system.issueCount === 1 ? " finding" : " findings"}</small>
              </strong>
              <footer>
                <span>{coverageLabel[system.coverage]}</span>
                <p>{system.note}</p>
              </footer>
            </article>
          ))}
        </div>
      </section>

      <section className="report-findings-section" id="findings">
        <SectionTitle
          index="03 / FINDINGS"
          title="What requires attention."
          note="Ordered by decision impact, urgency and confidence."
        />
        <div className="report-finding-cards">
          {report.findings.map((finding) => (
            <article key={finding.id} id={finding.id}>
              <header>
                <span>
                  <i className={`pi-tone pi-tone--${severityTone[finding.severity]}`} />
                  {finding.severity} SEVERITY
                </span>
                <b>{finding.id}</b>
              </header>
              <div className="report-finding-copy">
                <span>{finding.location}</span>
                <h3>{finding.title}</h3>
                <p>{finding.summary}</p>
              </div>
              <dl>
                <div>
                  <dt>Confidence</dt>
                  <dd title={finding.confidence.basis}>
                    {confidenceLabel[finding.confidence.band].replace(" confidence", "")}{" "}
                    <i className={`confidence-bars confidence-${confidenceBars[finding.confidence.band]}`} />
                  </dd>
                </div>
                <div>
                  <dt>Verification</dt>
                  <dd>{verificationLabel[finding.verification]}</dd>
                </div>
                <div>
                  <dt>Estimated cost</dt>
                  <dd>
                    {finding.estimate ? formatInrRange(finding.estimate) : "Needs a quote"}
                    {finding.estimate && finding.estimateBasis && <small className="estimate-basis">{finding.estimateBasis}</small>}
                  </dd>
                </div>
                <div>
                  <dt>Professional review</dt>
                  <dd className={finding.professionalReview === "REQUIRED" ? "review-needed" : "reviewed"}>
                    {reviewText[finding.professionalReview]}
                  </dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{issueLabel[finding.issue]}</dd>
                </div>
              </dl>
              <div className="report-recommendation">
                <span>RECOMMENDATION</span>
                <p>{finding.recommendation}</p>
              </div>
              <OpenEvidenceButton findingId={finding.id}>
                <span>{finding.evidence.length} evidence references</span>
                <i>Open evidence chain →</i>
              </OpenEvidenceButton>
            </article>
          ))}
        </div>
      </section>

      <section className="report-recommendations-section" id="recommendations">
        <SectionTitle index="04 / RECOMMENDATIONS" title="A sequenced plan, not a checklist." />
        <div className="pi-action-list">
          {report.actions.map((action) => (
            <article key={action.order} className={action.order === 1 ? "primary" : ""}>
              <span>{String(action.order).padStart(2, "0")}</span>
              <div>
                <strong>{action.title}</strong>
                <p>{action.type}</p>
              </div>
              <i>{action.timing}</i>
              <button type="button" disabled>
                Plan — soon
              </button>
            </article>
          ))}
        </div>
      </section>

      <footer className="report-disclaimer" id="basis">
        <span>REPORT BASIS</span>
        <p>{report.basis}</p>
      </footer>
      {!isSample && <ReportMistake propertyId={propertyId} findings={report.findings} />}
    </>
  );
}
