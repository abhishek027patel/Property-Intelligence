import type { DocumentStatus, MissingDocument, PropertyDocument } from "@pi/domain/property";
import { formatDate, formatYear } from "@pi/domain/format";
import SectionTitle from "./section-title";
import AiDocumentSummary from "@/components/layers/ai-document-summary";

/** SSOT 21 statuses. Labels never imply a title guarantee. */
const statusLabel: Record<DocumentStatus, string> = {
  UPLOADED: "Uploaded",
  EXTRACTED: "Extracted",
  SOURCE_CHECKED: "Source checked",
  MATCHED: "Matched to property",
  PROFESSIONALLY_REVIEWED: "Professionally reviewed",
  ISSUE_IDENTIFIED: "Issue identified",
  INCOMPLETE: "Incomplete",
  EXPIRED: "Out of date",
};

const statusTone: Record<DocumentStatus, "good" | "warn" | "bad"> = {
  UPLOADED: "warn",
  EXTRACTED: "good",
  SOURCE_CHECKED: "good",
  MATCHED: "good",
  PROFESSIONALLY_REVIEWED: "good",
  ISSUE_IDENTIFIED: "warn",
  INCOMPLETE: "bad",
  EXPIRED: "bad",
};

/** Document intelligence (SSOT Phase 6): organised, linked and honest about gaps. */
export default function DocumentsView({
  documents,
  missing,
  totalCount,
}: {
  documents: PropertyDocument[];
  missing: MissingDocument[];
  totalCount: number;
}) {
  const organised = documents.filter((d) => statusTone[d.status] === "good").length;
  const attention = documents.filter((d) => statusTone[d.status] !== "good").length;
  const timeline = documents
    .filter((d): d is PropertyDocument & { documentDate: string } => d.documentDate !== null)
    .sort((a, b) => a.documentDate.localeCompare(b.documentDate));

  return (
    <section className="layer-page">
      <SectionTitle
        index={`DOCUMENTS / ${totalCount} RECEIVED`}
        title="Organised, linked and checked for gaps."
        note="We extract facts and flag gaps. A lawyer gives title opinions — document review is not a title guarantee."
      />

      <div className="document-metrics">
        <article>
          <i className="status-good" />
          <strong>{String(organised).padStart(2, "0")}</strong>
          <span>Organised and checked</span>
        </article>
        <article>
          <i className="status-warn" />
          <strong>{String(attention).padStart(2, "0")}</strong>
          <span>Need attention</span>
        </article>
        <article>
          <i className="status-bad" />
          <strong>{String(missing.length).padStart(2, "0")}</strong>
          <span>Not provided</span>
        </article>
      </div>
      <p className="layer-note">
        <span className="sample-tag">Showing {documents.length} of {totalCount} · sample</span>
      </p>

      <div className="document-intelligence-grid">
        <div className="document-cards">
          {documents.map((doc) => (
            <article key={doc.id} className={`doc-${statusTone[doc.status]}`}>
              <header>
                <span>{doc.id}</span>
                <i>{statusLabel[doc.status]}</i>
              </header>
              <h3>{doc.type}</h3>
              <dl>
                <div>
                  <dt>Extraction</dt>
                  <dd>{doc.extraction}</dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>{doc.source}</dd>
                </div>
                <div>
                  <dt>Date</dt>
                  <dd>{doc.documentDate ? formatDate(doc.documentDate) : "Not shown on document"}</dd>
                </div>
                <div>
                  <dt>Related event</dt>
                  <dd>{doc.relatedEvent}</dd>
                </div>
              </dl>
              {doc.note && <p className="doc-note">{doc.note}</p>}
              {doc.aiSummary && <AiDocumentSummary summary={doc.aiSummary} />}
            </article>
          ))}
        </div>
        <aside className="document-timeline">
          <span>DOCUMENT TIMELINE</span>
          {timeline.map((doc) => (
            <div key={doc.id}>
              <b>{formatYear(doc.documentDate)}</b>
              <i />
              <p>
                <strong>{doc.type}</strong>
                <span>{statusLabel[doc.status]}</span>
              </p>
            </div>
          ))}
        </aside>
      </div>

      <section className="missing-docs" aria-labelledby="missing-docs-title">
        <h3 id="missing-docs-title">What is missing?</h3>
        <ul>
          {missing.map((item) => (
            <li key={item.type}>
              <strong>{item.type}</strong>
              <span>{item.why}</span>
            </li>
          ))}
        </ul>
        <p>Ask the seller for these before paying a token amount. Title questions go to a qualified lawyer.</p>
      </section>
    </section>
  );
}
