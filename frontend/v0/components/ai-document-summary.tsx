import type { CustomerDocumentSummary } from '@pi/domain/ai-document-review'

/** A document summary prepared with AI and accepted by staff. Collapsed by default; never shown before acceptance. */
export function AiDocumentSummary({ summary }: { summary: CustomerDocumentSummary }) {
  return (
    <details className="v0-ai-summary">
      <summary>Summary · checked by {summary.reviewedBy}</summary>
      <p>{summary.summary}</p>
      {summary.fields.length > 0 && (
        <dl>
          {summary.fields.map((f) => (
            <div key={f.label}><dt>{f.label}</dt><dd>{f.value}{f.page ? <small> · page {f.page}</small> : null}</dd></div>
          ))}
        </dl>
      )}
      <p className="v0-ai-summary-label">{summary.label}</p>
    </details>
  )
}
