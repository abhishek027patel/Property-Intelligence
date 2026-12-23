"use client";

import { useState, type FormEvent } from "react";
import { quoteProblems, quoteTotal, type Quote, type QuoteInput } from "@pi/domain/vendors";
import { act } from "@/lib/api";
import { inr, todayInIndia } from "@/lib/format";

type Line = { description: string; amount: string };

const inDays = (days: number) => new Date(Date.parse(`${todayInIndia()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A quote: the vendor's own priced lines, validity, timing and warranty. Same checks as the API. */
export default function QuoteForm({ requestId, previous, suggested, onSent }: { requestId: string; previous: Quote | null; /** One line per part of a design, for the vendor to price. */ suggested?: string[]; onSent: () => void }) {
  const [lines, setLines] = useState<Line[]>(previous ? previous.lines.map((l) => ({ description: l.description, amount: String(l.amountInr) })) : (suggested?.length ? suggested : [""]).map((description) => ({ description, amount: "" })));
  const [gstIncluded, setGst] = useState(previous?.gstIncluded ?? true);
  const [validUntil, setValid] = useState(previous?.validUntil ?? inDays(30));
  const [startWithinDays, setStart] = useState(String(previous?.startWithinDays ?? 7));
  const [durationDays, setDuration] = useState(String(previous?.durationDays ?? 3));
  const [warrantyMonths, setWarranty] = useState(String(previous?.warrantyMonths ?? 12));
  const [warrantyTerms, setTerms] = useState(previous?.warrantyTerms ?? "");
  const [notes, setNotes] = useState(previous?.notes ?? "");
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const input: QuoteInput = {
    lines: lines.map((l) => ({ description: l.description.trim(), amountInr: Number(l.amount.replace(/[,\s₹]/g, "")) })),
    gstIncluded,
    validUntil,
    startWithinDays: Number(startWithinDays),
    durationDays: Number(durationDays),
    warrantyMonths: Number(warrantyMonths),
    warrantyTerms: warrantyTerms.trim(),
    notes: notes.trim(),
  };
  const total = quoteTotal(input.lines.filter((l) => Number.isFinite(l.amountInr)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = quoteProblems(input, todayInIndia());
    setProblems(found);
    if (found.length) return;
    setBusy(true);
    const r = await act(`/v1/partner/leads/${requestId}/quotes`, "POST", input);
    setBusy(false);
    if (r.ok) onSent();
    else setProblems([r.message]);
  }

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, n) => (n === i ? { ...l, ...patch } : l)));

  return (
    <form className="pp-form" onSubmit={submit} noValidate>
      {problems.length > 0 && (
        <div className="pp-alert" role="alert">
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
      <fieldset className="pp-field" style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="pp-legend">What you will do, and the price for each part</legend>
        <div className="pp-lines">
          {lines.map((l, i) => (
            <div key={i} className="pp-line">
              <input className="pp-input" aria-label={`Line ${i + 1}: work`} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} placeholder="e.g. Trace the moisture source" />
              <input className="pp-input" aria-label={`Line ${i + 1}: price in rupees`} value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} inputMode="numeric" placeholder="₹" />
              {lines.length > 1 && (
                <button type="button" className="pp-link" onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))}>
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="pp-actions">
          <button type="button" className="pp-button is-quiet" onClick={() => setLines((ls) => [...ls, { description: "", amount: "" }])} disabled={lines.length >= 20}>
            Add a line
          </button>
          <span className="pp-money" aria-live="polite">
            Total {inr(total)}
          </span>
        </div>
      </fieldset>
      <label className="pp-check" style={{ justifySelf: "start" }}>
        <input type="checkbox" checked={gstIncluded} onChange={(e) => setGst(e.target.checked)} />
        Prices include GST
      </label>
      <div className="pp-two">
        <label className="pp-field">
          <span>Valid until</span>
          <input className="pp-input" type="date" value={validUntil} min={todayInIndia()} max={inDays(90)} onChange={(e) => setValid(e.target.value)} />
        </label>
        <label className="pp-field">
          <span>Can start within (days)</span>
          <input className="pp-input" value={startWithinDays} onChange={(e) => setStart(e.target.value)} inputMode="numeric" />
        </label>
        <label className="pp-field">
          <span>Work takes (days)</span>
          <input className="pp-input" value={durationDays} onChange={(e) => setDuration(e.target.value)} inputMode="numeric" />
        </label>
        <label className="pp-field">
          <span>Warranty (months, 0 for none)</span>
          <input className="pp-input" value={warrantyMonths} onChange={(e) => setWarranty(e.target.value)} inputMode="numeric" />
        </label>
      </div>
      <label className="pp-field">
        <span>What the warranty covers</span>
        <input className="pp-input" value={warrantyTerms} onChange={(e) => setTerms(e.target.value)} placeholder="e.g. Leakage through the treated wall" />
      </label>
      <label className="pp-field">
        <span>Notes for the customer (optional)</span>
        <textarea className="pp-input" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
        <span className="pp-hint">No phone numbers or e-mail addresses: contacts are shared both ways when the customer chooses your quote.</span>
      </label>
      <div className="pp-actions">
        <button className="pp-button" type="submit" disabled={busy}>
          {previous ? "Send revised quote" : "Send quote"}
        </button>
      </div>
    </form>
  );
}
