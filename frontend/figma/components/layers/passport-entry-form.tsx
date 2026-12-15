"use client";

import { useState, type FormEvent } from "react";
import { OWNER_ENTRY_KINDS, ownerEntryProblems, type OwnerEntryInput, type OwnerEntryKind } from "@pi/domain/passport-entries";
import type { PassportEvent, PropertyDocument } from "@pi/domain/property";
import { formatDate } from "@pi/domain/format";
import { customerApi, errorText } from "@/lib/customer/api";

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const blank = (): OwnerEntryInput => ({ date: today(), kind: "Repair", title: "", provider: null, actualCost: null, warranty: null, documentIds: [] });

/**
 * The owner adds work done to the property (SSOT 12). Entries show as "owner reported" until our team checks them
 * against an attached document. The owner can withdraw their own entries.
 */
export default function PassportEntryForm({ propertyId, documents, ownEntries, onChanged }: { propertyId: string; documents: PropertyDocument[]; ownEntries: PassportEvent[]; onChanged: () => void }) {
  const [entry, setEntry] = useState<OwnerEntryInput>(blank);
  const [cost, setCost] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const input: OwnerEntryInput = { ...entry, actualCost: cost.trim() ? Number(cost.replace(/[,₹\s]/g, "")) : null };
  const problems = entry.title ? ownerEntryProblems(input, today(), documents.map((d) => d.id)) : [];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await customerApi.addPassportEntry(propertyId, input);
      setEntry(blank());
      setCost("");
      setMessage({ ok: true, text: "Added to the Passport as owner reported. We mark it as document recorded once we have checked an attached document." });
      onChanged();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  const withdraw = async (id: string) => {
    setBusy(true);
    try {
      await customerApi.withdrawPassportEntry(propertyId, id);
      onChanged();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  const set = <K extends keyof OwnerEntryInput>(key: K, value: OwnerEntryInput[K]) => setEntry({ ...entry, [key]: value });

  return (
    <section className="passport-add" aria-labelledby="passport-add-title">
      <h3 id="passport-add-title">Add work done to the property</h3>
      <p>Repairs, renovations, maintenance and warranties. Attach the invoice or warranty card if you have uploaded it under Documents.</p>
      <form onSubmit={(e) => void submit(e)}>
        <div className="passport-add__grid">
          <label><span>What was done</span><input value={entry.title} maxLength={160} onChange={(e) => set("title", e.target.value)} /></label>
          <label><span>Kind</span>
            <select value={entry.kind} onChange={(e) => set("kind", e.target.value as OwnerEntryKind)}>{OWNER_ENTRY_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
          </label>
          <label><span>Date</span><input type="date" value={entry.date} max={today()} onChange={(e) => set("date", e.target.value)} /></label>
          <label><span>Done by (optional)</span><input value={entry.provider ?? ""} maxLength={120} onChange={(e) => set("provider", e.target.value || null)} /></label>
          <label><span>Amount paid, ₹ (optional)</span><input inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value)} /></label>
          <label><span>Warranty (optional)</span><input value={entry.warranty ?? ""} maxLength={300} placeholder="e.g. 5 years on waterproofing, until Oct 2031" onChange={(e) => set("warranty", e.target.value || null)} /></label>
        </div>
        {documents.length > 0 && (
          <fieldset>
            <legend>Supporting documents</legend>
            {documents.map((d) => (
              <label key={d.id} className="passport-add__check">
                <input type="checkbox" checked={entry.documentIds.includes(d.id)} onChange={(e) => set("documentIds", e.target.checked ? [...entry.documentIds, d.id] : entry.documentIds.filter((x) => x !== d.id))} />
                {d.type}{d.documentDate ? ` · ${formatDate(d.documentDate)}` : ""} · {d.source}
              </label>
            ))}
          </fieldset>
        )}
        {problems.length > 0 && <ul className="passport-add__problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        {message && <p role="status" className={message.ok ? "passport-add__ok" : "passport-add__bad"}>{message.text}</p>}
        <button type="submit" className="passport-add__submit" disabled={busy || !entry.title || problems.length > 0}>Add to the Passport</button>
      </form>
      {ownEntries.length > 0 && (
        <div className="passport-add__own">
          <h4>Your entries</h4>
          <ul>
            {ownEntries.map((e) => (
              <li key={e.id}>
                <span>{formatDate(e.date)} · {e.title}</span>
                <button type="button" disabled={busy} onClick={() => void withdraw(e.id)}>Withdraw</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
