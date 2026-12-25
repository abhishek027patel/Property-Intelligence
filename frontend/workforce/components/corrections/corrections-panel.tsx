"use client";

import { useState } from "react";
import { correctionChoices, MAX_CORRECTION_TEXT, type ReportCorrection } from "@pi/domain/report-corrections";
import type { ReportDraft } from "@pi/domain/report";
import { act } from "@/lib/api/use-api";
import { CorrectionCard } from "./correction-card";

/** On the job page, once the report is approved: the mistakes reported in it, and a form to report one. */
export default function CorrectionsPanel({ jobId, report, corrections, onChanged }: { jobId: string; report: ReportDraft; corrections: ReportCorrection[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ about: "", wrong: "", suggestion: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const send = async () => {
    setBusy(true);
    const result = await act(`/v1/admin/reports/${encodeURIComponent(jobId)}/corrections`, "POST", form);
    setBusy(false);
    if (!result.ok) return setMessage({ tone: "bad", text: result.message });
    setMessage({ tone: "ok", text: "Sent to QA, who will accept or reject it." });
    setForm({ about: "", wrong: "", suggestion: "" });
    setOpen(false);
    onChanged();
  };

  return (
    <section className="ops-panel" aria-labelledby="corrections-title">
      <h2 id="corrections-title">Mistakes in the report</h2>
      {message && <p className={`ops-message ops-message--${message.tone}`} role={message.tone === "bad" ? "alert" : "status"}>{message.text}</p>}
      {corrections.length === 0 && !open && <p className="ops-muted">None reported.</p>}
      {[...corrections].reverse().map((c) => <CorrectionCard key={c.id} c={c} onChanged={onChanged} />)}
      {open ? (
        <form className="ops-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label className="ops-field"><span>Part of the report</span>
            <select className="ops-input" required value={form.about} onChange={(e) => setForm({ ...form, about: e.target.value })}>
              <option value="">Choose…</option>
              {correctionChoices(report.findings).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
          <label className="ops-field"><span>What is wrong?</span><textarea className="ops-input" rows={3} required minLength={10} maxLength={MAX_CORRECTION_TEXT} value={form.wrong} onChange={(e) => setForm({ ...form, wrong: e.target.value })} /></label>
          <label className="ops-field"><span>What do you suggest?</span><textarea className="ops-input" rows={3} required minLength={10} maxLength={MAX_CORRECTION_TEXT} value={form.suggestion} onChange={(e) => setForm({ ...form, suggestion: e.target.value })} /></label>
          <div className="ops-actions">
            <button type="submit" className="ops-button" disabled={busy}>Send to QA</button>
            <button type="button" className="ops-button ops-button--ghost" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div><button type="button" className="ops-button ops-button--ghost" onClick={() => { setMessage(null); setOpen(true); }}>Report a mistake</button></div>
      )}
    </section>
  );
}
