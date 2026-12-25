"use client";

import { useEffect, useState } from "react";
import type { Finding } from "@pi/domain/property";
import { correctionChoices, MAX_CORRECTION_TEXT, type OwnReportCorrection, type ReportCorrectionStatus } from "@pi/domain/report-corrections";
import { customerApi, errorText } from "@/lib/customer/api";

const status: Record<ReportCorrectionStatus, string> = {
  OPEN: "Our quality team is looking at it",
  ACCEPTED: "Accepted: the report is being corrected",
  REJECTED: "Checked: the report was not changed",
  PUBLISHED: "The report was corrected",
};
const day = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(iso));

/** The owner says what is wrong in the report and what they suggest; quality review accepts or rejects it. */
export default function ReportMistake({ propertyId, findings }: { propertyId: string; findings: Finding[] }) {
  const [list, setList] = useState<OwnReportCorrection[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ about: "", wrong: "", suggestion: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let live = true;
    customerApi.reportCorrections(propertyId).then((l) => { if (live) setList(l); }, () => undefined);
    return () => { live = false; };
  }, [propertyId]);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const c = await customerApi.reportMistake(propertyId, form);
      setList([c, ...list]);
      setForm({ about: "", wrong: "", suggestion: "" });
      setOpen(false);
      setSent(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="report-mistake" aria-labelledby="report-mistake-title">
      <h2 id="report-mistake-title">Is something wrong in this report?</h2>
      <p>Tell us what is wrong and what you suggest. Our quality team checks it, and you see the answer here.</p>
      {sent && <p role="status" className="report-mistake__sent">Thank you. We have received it.</p>}
      {open ? (
        <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label><span>Part of the report</span>
            <select required value={form.about} onChange={(e) => setForm({ ...form, about: e.target.value })}>
              <option value="">Choose…</option>
              {correctionChoices(findings).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
          <label><span>What is wrong?</span><textarea rows={3} required minLength={10} maxLength={MAX_CORRECTION_TEXT} value={form.wrong} onChange={(e) => setForm({ ...form, wrong: e.target.value })} /></label>
          <label><span>What do you suggest?</span><textarea rows={3} required minLength={10} maxLength={MAX_CORRECTION_TEXT} value={form.suggestion} onChange={(e) => setForm({ ...form, suggestion: e.target.value })} /></label>
          {error && <p role="alert" className="report-mistake__error">{error}</p>}
          <div>
            <button type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</button>
            <button type="button" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => { setSent(false); setOpen(true); }}>Report a mistake</button>
      )}
      {list.length > 0 && (
        <ul>
          {list.map((c) => (
            <li key={c.id}>
              <strong>{status[c.status]}</strong>
              <small>{c.aboutLabel} · sent {day(c.at)}</small>
              <p>{c.wrong}</p>
              {c.note && <p>Our answer: {c.note}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
