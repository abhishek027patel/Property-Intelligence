import type { HealthReport } from "@pi/domain/property";
import { confidenceLabel, formatInrRange } from "@pi/domain/trust";
import { OpenEvidenceButton } from "./evidence-context";

const bandWidth = { LOW: "33%", MEDIUM: "66%", HIGH: "100%" } as const;

/** Right-hand property brief. Summarises the report; every figure links back to it. */
export default function IntelligencePanel({
  report,
  isSample,
  open,
}: {
  report: HealthReport;
  isSample: boolean;
  open: boolean;
}) {
  return (
    <aside className={`pi-intelligence${open ? " is-open" : ""}`} aria-label="Property brief">
      <header>
        <div>
          <span>PI / INTELLIGENCE</span>
          <strong>Property brief</strong>
        </div>
        <i>{isSample ? "SAMPLE" : "CURRENT"}</i>
      </header>

      <section className="pi-intel-summary">
        <span>DECISION SIGNAL</span>
        <h2>{report.decisionSignal}</h2>
        <p>{report.decisionDetail}</p>
        <div>
          {report.decisionPoints.map((point) => (
            <span key={point}>
              <i /> {point}
            </span>
          ))}
        </div>
      </section>

      <section className="pi-intel-confidence">
        <header>
          <span>REPORT CONFIDENCE</span>
          <strong>{confidenceLabel[report.confidence.band].replace(" confidence", "")}</strong>
        </header>
        <div aria-hidden="true">
          <i style={{ width: bandWidth[report.confidence.band] }} />
        </div>
        <p>{report.confidence.basis}</p>
      </section>

      <section className="pi-intel-cost">
        <span>ESTIMATED REMEDIATION</span>
        <strong>{formatInrRange(report.remediation)}</strong>
        <div aria-hidden="true">
          <i />
          <b />
        </div>
        <p>{report.remediationNote}</p>
      </section>

      {report.aiSynthesis && (
        <section className="pi-intel-ai">
          <span>AI SYNTHESIS · NEEDS REVIEW</span>
          <h3>{report.aiSynthesis.title}</h3>
          <p>{report.aiSynthesis.text}</p>
          <OpenEvidenceButton findingId={report.aiSynthesis.findingId}>View connected evidence →</OpenEvidenceButton>
        </section>
      )}

      <footer>
        <button type="button" disabled>
          Ask about this property — soon
        </button>
        <small>Answers will cite property evidence.</small>
      </footer>
    </aside>
  );
}
