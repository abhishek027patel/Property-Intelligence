import type { CustomerDocumentSummary } from "@pi/domain/ai-document-review";

/**
 * A document summary prepared with AI and accepted by staff (SSOT 84, 21). Collapsed by default; the label says
 * plainly who checked it and that it is not a legal title review.
 */
export default function AiDocumentSummary({ summary }: { summary: CustomerDocumentSummary }) {
  return (
    <details className="ai-doc-summary">
      <summary>
        Summary · checked by {summary.reviewedBy}
      </summary>
      <p>{summary.summary}</p>
      {summary.fields.length > 0 && (
        <dl>
          {summary.fields.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>
                {f.value}
                {f.page ? <small> · page {f.page}</small> : null}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="ai-doc-summary__label">{summary.label}</p>
    </details>
  );
}
