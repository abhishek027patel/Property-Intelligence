"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { PartsList } from "@pi/domain/design-parts";
import { linesForTrade, MAX_QUOTE_PARTS, partText, tradesFor } from "@pi/domain/design-quotes";
import { formatDate } from "@pi/domain/format";
import { formatInrRangeFull } from "@pi/domain/trust";
import {
  actualCostInr, formatRupees, PROJECT_STATUS_LABELS, QUOTE_DISCLOSURE, QUOTE_REQUEST_STATUS_LABELS, VENDOR_STATE_LABELS,
  type CustomerQuote, type CustomerQuoteRequest, type Project, type ProjectAction, type ServiceCategory, type VendorStates,
} from "@pi/domain/vendors";
import { usingApi } from "@/lib/config";
import { designs, errorMessage } from "@/lib/designs";
import { quotes, type DesignQuotes } from "@/lib/quotes";

const AGAINST = { below: "below", within: "within", above: "above" } as const;
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
type Act = (f: () => Promise<unknown>, done: string) => Promise<void>;

/** The five facts about a maker, side by side, never one badge or score (SSOT 37). */
function States({ s }: { s: VendorStates | null }) {
  if (!s) return null;
  const rows: [string, string][] = [
    [VENDOR_STATE_LABELS.verified, s.verified.yes ? "business checked by staff" : "not checked yet"],
    [VENDOR_STATE_LABELS.licensed, s.licensed.categories.length ? s.licensed.categories.join(", ") : "no licence on record"],
    [VENDOR_STATE_LABELS.platformApproved, s.platformApproved.yes ? "yes" : "no"],
    [VENDOR_STATE_LABELS.historicallyVerified, `${s.historicallyVerified.confirmedCompletions} of ${s.historicallyVerified.needed} confirmed jobs`],
  ];
  return <dl className="st-states">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

function QuoteCard({ q, r, act }: { q: CustomerQuote; r: CustomerQuoteRequest; act: Act }) {
  const [asking, setAsking] = useState(false);
  const [phone, setPhone] = useState("");
  const digits = phone.replace(/\D/g, "").slice(-10);
  return (
    <li className="st-quote">
      <p><strong>{q.vendorName}</strong> <strong className="st-total">{formatRupees(q.totalInr)}</strong> {q.gstIncluded ? "with GST" : "plus GST"}{q.againstEstimate && r.estimate ? `, ${AGAINST[q.againstEstimate]} the platform estimate (${formatInrRangeFull(r.estimate)})` : ""}</p>
      <ul>{q.lines.map((l, i) => <li key={i}><span>{l.description}</span><span>{formatRupees(l.amountInr)}</span></li>)}</ul>
      <p>Starts within {q.startWithinDays} days, takes about {q.durationDays} days. Valid until {formatDate(q.validUntil)}. {q.warrantyMonths ? `${q.warrantyMonths}-month warranty: ${q.warrantyTerms}` : "No warranty offered."}</p>
      {q.notes && <p>{q.notes}</p>}
      <States s={q.vendorStates} />
      {q.status === "ACCEPTED" && <p className="st-good">You accepted this quote.</p>}
      {r.status === "OPEN" && q.status === "SUBMITTED" && !q.vendorStates?.platformApproved.yes && <p>This maker cannot take on work through us right now.</p>}
      {r.status === "OPEN" && q.status === "SUBMITTED" && q.vendorStates?.platformApproved.yes && !asking && <button type="button" className="st-button" onClick={() => setAsking(true)}>Choose this quote</button>}
      {asking && (
        <form className="st-askform" onSubmit={(e) => { e.preventDefault(); void act(() => quotes.accept(r.id, q.id, digits.length === 10 ? `+91${digits}` : null), `You chose ${q.vendorName}. They can contact you now.`); }}>
          <p>{q.vendorName} will get your name, e-mail and phone number. The other quotes are declined. You pay the maker directly.</p>
          <label>Your mobile number <input inputMode="tel" autoComplete="tel" value={phone} maxLength={16} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" /></label>
          <div className="st-chips"><button type="submit" className="st-button">Choose {q.vendorName}</button><button type="button" className="st-link" onClick={() => setAsking(false)}>Not yet</button></div>
        </form>
      )}
    </li>
  );
}

/** The agreed work: enough to follow it to the end here, since a design may have no property page. */
function Work({ p, act }: { p: Project; act: Act }) {
  const [reason, setReason] = useState("");
  const go = (action: ProjectAction, done: string) => void act(() => quotes.act(p.id, action), done);
  const paid = actualCostInr(p), wrong = reason.trim().length >= 5;
  return (
    <section>
      <h3>{p.title}</h3>
      <p><strong>{PROJECT_STATUS_LABELS[p.status]}</strong> with {p.vendorName}. Agreed price {formatRupees(p.contractInr)}, paid so far {paid === null ? "nothing yet" : formatRupees(paid)}.</p>
      <ul>
        {p.milestones.map((m) => <li key={m.id}><span>{m.title}, {formatRupees(m.amountInr)}, due {formatDate(m.dueOn)}{m.status === "CONFIRMED" ? ", you confirmed" : m.status === "DONE" ? ", maker says done" : ""}</span>{m.status === "DONE" && <button type="button" className="st-link" onClick={() => go({ type: "CONFIRM_MILESTONE", milestoneId: m.id }, `${m.title}: confirmed.`)}>Confirm</button>}</li>)}
        {p.invoices.map((i) => <li key={i.id}><span>Invoice {i.number}, {formatRupees(i.amountInr)} plus GST {formatRupees(i.gstInr)}, {i.status === "PAID" ? "paid" : i.status === "DISPUTED" ? "disputed" : "not paid yet"}</span>{i.status === "ISSUED" && <button type="button" className="st-link" onClick={() => go({ type: "MARK_INVOICE_PAID", invoiceId: i.id, paidOn: today() }, `Invoice ${i.number} marked paid.`)}>I paid this</button>}</li>)}
      </ul>
      {p.warranty && <p>Warranty until {formatDate(p.warranty.endsOn)}: {p.warranty.terms}</p>}
      {p.status === "COMPLETED" && <button type="button" className="st-button" onClick={() => go({ type: "CONFIRM_COMPLETION" }, p.propertyId ? "Thank you. The work is now in your Property Passport, as reported by you." : "Thank you. The work is confirmed as complete.")}>The work is complete</button>}
      {(p.status === "IN_PROGRESS" || p.status === "COMPLETED") && (
        <div className="st-askform">
          <label>Something wrong? <input value={reason} maxLength={600} onChange={(e) => setReason(e.target.value)} placeholder="Say what happened" /></label>
          <button type="button" className="st-link" disabled={!wrong} onClick={() => go({ type: "DISPUTE", reason }, "Sent. Our team will look at both sides.")}>Raise a dispute</button>
        </div>
      )}
    </section>
  );
}

function Ask({ designId, version, list, taken, act }: { designId: string; version: number; list: PartsList; taken: ServiceCategory[]; act: Act }) {
  const trades = tradesFor(list.lines).filter((t) => !taken.includes(t));
  const [picked, setPicked] = useState<ServiceCategory | null>(null);
  const trade = picked && trades.includes(picked) ? picked : (trades[0] ?? null);
  const [left, setLeft] = useState<string[]>([]);
  const [city, setCity] = useState(list.city ?? "");
  const [note, setNote] = useState("");
  const [consent, setConsent] = useState(false);
  if (!trade) return <p>{taken.length ? "Every trade that can quote on this design has an open request." : "There is nothing in this design for a maker to quote on yet."}</p>;
  const lines = linesForTrade(list.lines, trade), chosen = lines.filter((l) => !left.includes(l.id));
  const send = (e: FormEvent) => {
    e.preventDefault();
    void act(() => quotes.ask(designId, { version, category: trade, partIds: chosen.map((l) => l.id), city, note, consent }), "Sent. Quotes will appear here, usually within a few days.");
  };
  return (
    <form className="st-askform" onSubmit={send}>
      <h3>Ask makers for a price</h3>
      <div className="st-chips" role="group" aria-label="Kind of maker">
        {trades.map((t) => <button key={t} type="button" className="st-chip" aria-pressed={t === trade} onClick={() => { setPicked(t); setLeft([]); }}>{t}</button>)}
      </div>
      <fieldset>
        <legend>Parts to quote, from version {version}</legend>
        {lines.map((l) => (
          <label key={l.id} className="st-tick"><input type="checkbox" checked={!left.includes(l.id)} onChange={(e) => setLeft((x) => (e.target.checked ? x.filter((i) => i !== l.id) : [...x, l.id]))} /> <span>{partText(l)}</span></label>
        ))}
      </fieldset>
      {chosen.length > MAX_QUOTE_PARTS && <p className="st-error">Choose at most {MAX_QUOTE_PARTS} parts for one request.</p>}
      <label>City <input value={city} maxLength={60} required onChange={(e) => setCity(e.target.value)} /></label>
      <label>Anything the maker should know (optional)
        <textarea rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Plywood grade, handles, when you need it. No phone numbers." />
      </label>
      <label className="st-tick"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> <span>Share these parts, their rooms, the city and the kind of home with up to five approved makers. They do not get your name, contact, floor plan or our estimate.</span></label>
      <button type="submit" className="st-button" disabled={!consent || !chosen.length || chosen.length > MAX_QUOTE_PARTS || city.trim().length < 2}>Ask for quotes</button>
    </form>
  );
}

/** Quotes from approved makers for the parts of the design (SSOT 137.4, 137.10). Loaded when opened. */
export default function Quotes({ designId, version }: { designId: string; version: number }) {
  const [data, setData] = useState<DesignQuotes | null>(null);
  const [list, setList] = useState<PartsList | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const failed = useCallback((e: unknown) => setMessage({ text: errorMessage(e), ok: false }), []);

  useEffect(() => {
    if (!usingApi) return;
    let live = true;
    Promise.all([quotes.list(designId), designs.parts(designId, version, null)]).then(([q, l]) => { if (live) { setData(q); setList(l); } }, (e: unknown) => live && failed(e));
    return () => {
      live = false;
    };
  }, [designId, version, failed]);

  const act: Act = async (f, done) => {
    if (busy) return;
    setBusy(true);
    try {
      await f();
      setData(await quotes.list(designId));
      setMessage({ text: done, ok: true });
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };
  const taken = data?.requests.filter((r) => r.status === "OPEN").map((r) => r.category) ?? [];

  return (
    <>
      {!usingApi && <p>Quotes need an account, so nothing can be sent in sample mode. Signed in, you choose the parts and up to five approved makers send you a price.</p>}
      {message && <p className={message.ok ? "st-good" : "st-error"} role="status">{message.text}</p>}
      {usingApi && !data && !message && <p className="st-muted" role="status">Loading…</p>}
      {data && list && (
        <div aria-busy={busy}>
          {data.projects.map((p) => <Work key={p.id} p={p} act={act} />)}
          {data.requests.filter((r) => r.status !== "ACCEPTED").map((r) => (
            <section key={r.id}>
              <h3>{r.title}</h3>
              <p>{QUOTE_REQUEST_STATUS_LABELS[r.status]}. {r.invitedCount} maker{r.invitedCount === 1 ? "" : "s"} asked on {formatDate(r.createdAt)}, for version {r.design?.version}{r.status === "OPEN" ? `. Open until ${formatDate(r.expiresAt)}` : ""}.</p>
              {r.status === "OPEN" && r.design && r.design.version !== version && <p className="st-muted">Makers are pricing version {r.design.version}. Close this request and ask again if your changes matter to the price.</p>}
              {r.quotes.length === 0 ? <p>No quotes yet.</p> : <ul className="st-quotes">{r.quotes.map((q) => <QuoteCard key={q.id} q={q} r={r} act={act} />)}</ul>}
              {r.status === "OPEN" && <button type="button" className="st-link" onClick={() => void act(() => quotes.close(r.id), "Request closed. Makers can no longer quote.")}>Close this request</button>}
            </section>
          ))}
          <section><Ask key={version} designId={designId} version={version} list={list} taken={taken} act={act} /></section>
          <p className="st-fine">{QUOTE_DISCLOSURE}</p>
        </div>
      )}
    </>
  );
}
