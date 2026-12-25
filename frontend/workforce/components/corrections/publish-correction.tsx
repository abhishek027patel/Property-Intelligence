"use client";

import { useState } from "react";
import type { ReportCorrection } from "@pi/domain/report-corrections";
import { act } from "@/lib/api/use-api";

/** In the report editor, while an approved report is being corrected: what was accepted, and QA's last step. */
export default function PublishCorrection({ jobId, accepted, approvedVersion, version, ready, mayPublish, onPublished }: { jobId: string; accepted: ReportCorrection[]; approvedVersion: number; version: number; ready: boolean; mayPublish: boolean; onPublished: (text: string) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const publish = async () => {
    setBusy(true);
    setError(null);
    const result = await act(`/v1/admin/reports/${encodeURIComponent(jobId)}/corrected`, "POST", { note });
    setBusy(false);
    if (!result.ok) return setError(result.message);
    onPublished("The corrected report is published.");
  };
  return (
    <section className="ops-message ops-message--bad" aria-labelledby="revision-title">
      <h2 id="revision-title">You are correcting an approved report</h2>
      <p>The customer keeps seeing version {approvedVersion} until the corrected one is published.</p>
      <ul>{accepted.map((c) => <li key={c.id}><strong>{c.aboutLabel}</strong>. Wrong: {c.wrong} Suggestion: {c.suggestion}</li>)}</ul>
      {mayPublish ? (
        <form onSubmit={(e) => { e.preventDefault(); void publish(); }}>
          <label className="ops-field"><span>What changed? The customer reads this on the report.</span><textarea className="ops-input" rows={2} required minLength={10} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="ops-button" disabled={busy || !ready || version === approvedVersion}>Approve and publish the corrected report</button>
          {(!ready || version === approvedVersion) && <p>{version === approvedVersion ? "Correct the text below and save it first." : "Save your changes and close the open checks first."}</p>}
        </form>
      ) : <p>QA approves and publishes the corrected report.</p>}
    </section>
  );
}
