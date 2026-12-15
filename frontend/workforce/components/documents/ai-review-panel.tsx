"use client";

import { useState } from "react";
import type { StoredDocument } from "@pi/domain/documents";
import { reviewDecisionProblem, type AiExtractedField } from "@pi/domain/ai-document-review";
import { formatDateTime } from "@pi/domain/format";
import { act } from "@/lib/api/use-api";

/**
 * AI document review (SSOT 84, 21, 25). The model suggests key details with the page and exact words, and a short
 * summary. A person checks each one against the file, edits or removes what is wrong, then accepts or rejects.
 * Only an accepted review reaches the customer, labelled as checked by staff and not a legal title review.
 */
export default function AiReviewPanel({ doc, onDone }: { doc: StoredDocument; onDone: (ok: boolean, text: string) => void }) {
  const review = doc.aiReview;
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState(review?.summary ?? "");
  const [fields, setFields] = useState<AiExtractedField[]>(review?.fields ?? []);
  const [note, setNote] = useState("");
  const path = `/v1/admin/documents/${encodeURIComponent(doc.id)}/ai-review`;

  const prepare = async () => {
    setBusy(true);
    const r = await act(path, "POST");
    setBusy(false);
    onDone(r.ok, r.ok ? "AI suggestion ready. Check it against the file before accepting." : r.message);
  };
  const decide = async (decision: "accept" | "reject") => {
    const body = decision === "accept" ? { decision, summary, fields, ...(note.trim() ? { note } : {}) } : { decision, note };
    const problem = reviewDecisionProblem(review, body);
    if (problem) return onDone(false, problem);
    setBusy(true);
    const r = await act(path, "PUT", body);
    setBusy(false);
    onDone(r.ok, r.ok ? (decision === "accept" ? "Accepted. The customer now sees the summary." : "Rejected. Nothing is shown to the customer.") : r.message);
  };

  if (!review || review.state !== "AI_SUGGESTED") {
    return (
      <div className="ops-form ai-review">
        {review && (
          <p className="ops-muted">
            Last AI review {review.state === "REVIEWED" ? "accepted" : "rejected"} by {review.reviewedBy} on {review.reviewedAt ? formatDateTime(review.reviewedAt) : "—"}.
          </p>
        )}
        <p className="ops-muted">The model reads the file and suggests key details with the page and exact words. You check them before anything reaches the customer.</p>
        <button type="button" className="ops-button" disabled={busy} onClick={() => void prepare()}>{busy ? "Reading the document…" : review ? "Prepare a new AI summary" : "Prepare AI summary"}</button>
      </div>
    );
  }

  return (
    <div className="ops-form ai-review">
      <p className="ai-review__flag">AI suggestion · not verified · {review.model} · {formatDateTime(review.createdAt)}</p>
      <p className="ops-muted">Open the file and check every detail and its page. Edit or remove anything that is wrong. This is not a legal title review.</p>
      {review.warnings.length > 0 && (
        <ul className="ai-review__warnings">{review.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      )}
      <label><span>Summary (shown to the customer once accepted)</span>
        <textarea className="ops-input" rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} />
      </label>
      <fieldset className="ai-review__fields">
        <legend>Key details</legend>
        {fields.length === 0 && <p className="ops-muted">No details were found with exact words from the document.</p>}
        {fields.map((f, i) => (
          <div key={f.key} className="ai-review__field">
            <label><span>{f.label}{f.page ? ` · page ${f.page}` : ""}</span>
              <input className="ops-input" value={f.value} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
            </label>
            <small className="ops-muted">From the document: “{f.quote}”</small>
            <button type="button" className="ops-button ops-button--small ops-button--ghost" onClick={() => setFields(fields.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
      </fieldset>
      <label><span>Note (internal; needed to reject)</span><input className="ops-input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="ai-review__actions">
        <button type="button" className="ops-button" disabled={busy} onClick={() => void decide("accept")}>Accept and show to the customer</button>
        <button type="button" className="ops-button ops-button--danger" disabled={busy} onClick={() => void decide("reject")}>Reject</button>
      </div>
    </div>
  );
}
