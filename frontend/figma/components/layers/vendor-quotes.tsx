"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Finding } from "@pi/domain/property";
import { formatDate, formatDateTime } from "@pi/domain/format";
import { formatInrRange } from "@pi/domain/trust";
import {
  actualCostInr,
  CATEGORIES_FOR_SYSTEM,
  formatRupees,
  MAX_SHARED_PHOTOS,
  PROJECT_STATUS_LABELS,
  QUOTE_REQUEST_STATUS_LABELS,
  VENDOR_STATE_LABELS,
  type CustomerQuote,
  type CustomerQuoteRequest,
  type Project,
  type ProjectAction,
  type ServiceCategory,
  type VendorStates,
} from "@pi/domain/vendors";
import { sampleQuoteRequest } from "@pi/domain/sample-quotes";
import { customerApi, errorText } from "@/lib/customer/api";
import "@/styles/account.css";
import "@/styles/quotes.css";

const paidText = (p: Project) => {
  const paid = actualCostInr(p);
  return paid === null ? "nothing yet" : formatRupees(paid);
};

const AGAINST: Record<NonNullable<CustomerQuote["againstEstimate"]>, string> = {
  below: "Below the platform estimate",
  within: "Within the platform estimate",
  above: "Above the platform estimate",
};

const todayInIndia = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

/** The five vendor states, each on its own line: never one badge or score (SSOT 37). */
function States({ s }: { s: VendorStates | null }) {
  if (!s) return <p className="acct-muted">Vendor details unavailable.</p>;
  const rows: [string, string, boolean][] = [
    [VENDOR_STATE_LABELS.registered, "Yes", true],
    [VENDOR_STATE_LABELS.verified, s.verified.yes ? "Business checked by staff" : "Not checked yet", s.verified.yes],
    [VENDOR_STATE_LABELS.licensed, s.licensed.categories.length ? s.licensed.categories.join(", ") : "No licence on record", s.licensed.categories.length > 0],
    [VENDOR_STATE_LABELS.platformApproved, s.platformApproved.yes ? "Yes" : "No", s.platformApproved.yes],
    [VENDOR_STATE_LABELS.historicallyVerified, `${s.historicallyVerified.confirmedCompletions} of ${s.historicallyVerified.needed} confirmed jobs`, s.historicallyVerified.yes],
  ];
  return (
    <dl className="vq-states">
      {rows.map(([label, value, ok]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd className={ok ? "is-yes" : ""}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function QuoteCard({ q, estimate, onAccept }: { q: CustomerQuote; estimate: CustomerQuoteRequest["estimate"]; onAccept: (() => void) | null }) {
  return (
    <article className="vq-quote">
      <header>
        <div>
          <p className="acct-kicker">VENDOR QUOTE · VERSION {q.version}</p>
          <h4>{q.vendorName}</h4>
        </div>
        <strong>{formatRupees(q.totalInr)}</strong>
      </header>
      <p className="acct-muted">
        {q.gstIncluded ? "Including GST" : "GST extra"}
        {q.againstEstimate && estimate ? ` · ${AGAINST[q.againstEstimate]} (${formatInrRange(estimate)})` : ""}
      </p>
      <ul className="vq-lines">
        {q.lines.map((l) => (
          <li key={l.description}><span>{l.description}</span><span>{formatRupees(l.amountInr)}</span></li>
        ))}
      </ul>
      <p className="acct-muted">
        Starts within {q.startWithinDays} days · about {q.durationDays} days of work · valid until {formatDate(q.validUntil)}
        {" · "}{q.warrantyMonths > 0 ? `${q.warrantyMonths}-month warranty: ${q.warrantyTerms}` : "No warranty offered"}
      </p>
      {q.notes && <p className="acct-muted">{q.notes}</p>}
      <States s={q.vendorStates} />
      {q.status === "ACCEPTED" && <p className="acct-ok">You accepted this quote.</p>}
      {onAccept && q.status === "SUBMITTED" && !q.vendorStates?.platformApproved.yes && <p className="acct-muted">This vendor cannot take on work through us right now.</p>}
      {onAccept && q.status === "SUBMITTED" && q.vendorStates?.platformApproved.yes && <button type="button" className="acct-button" onClick={onAccept}>Accept this quote</button>}
    </article>
  );
}

function RequestCard({ r, live, onChanged }: { r: CustomerQuoteRequest; live: boolean; onChanged: (text: string, ok: boolean) => void }) {
  const accept = async (q: CustomerQuote) => {
    if (!window.confirm(`Accept ${q.vendorName}'s quote of ${formatRupees(q.totalInr)}? They will receive your name and the phone number and e-mail you booked with. The other quotes are declined.`)) return;
    try {
      await customerApi.acceptQuote(r.id, q.id);
      onChanged(`You accepted ${q.vendorName}'s quote. They can now contact you.`, true);
    } catch (e) {
      onChanged(errorText(e), false);
    }
  };
  const close = async () => {
    try {
      await customerApi.closeQuoteRequest(r.id, "");
      onChanged("Request closed. Vendors can no longer quote.", true);
    } catch (e) {
      onChanged(errorText(e), false);
    }
  };
  const open = r.status === "OPEN";
  return (
    <section className="vq-request" aria-label={`Quote request ${r.id}`}>
      <header>
        <div>
          <p className="acct-kicker">{r.id} · {r.category.toUpperCase()}{r.findingId ? ` · ${r.findingId}` : ""}</p>
          <h3>{r.title}</h3>
          <p className="acct-muted">
            {QUOTE_REQUEST_STATUS_LABELS[r.status]} · {r.invitedCount} vendors invited · {open ? `open until ${formatDate(r.expiresAt)}` : `asked ${formatDate(r.createdAt)}`}
            {r.estimate ? ` · platform estimate ${formatInrRange(r.estimate)}` : ""}
          </p>
        </div>
        {!live && <span className="sample-tag">Sample data</span>}
      </header>
      <p className="vq-disclosure">{r.disclosure}</p>
      {r.quotes.length === 0 ? (
        <p className="acct-muted">No quotes yet. Vendors usually reply within a few days.</p>
      ) : (
        <div className="vq-quotes">
          {r.quotes.map((q) => <QuoteCard key={q.id} q={q} estimate={r.estimate} onAccept={live && open ? () => void accept(q) : null} />)}
        </div>
      )}
      {live && open && <button type="button" className="acct-button acct-button--ghost" onClick={() => void close()}>Close this request</button>}
    </section>
  );
}

/** Findings that can go to a kind of vendor and have no open request yet. */
function AskForQuotes({ propertyId, findings, busy: taken, onDone }: { propertyId: string; findings: Finding[]; busy: Set<string>; onDone: (text: string, ok: boolean) => void }) {
  const eligible = findings.filter((f) => CATEGORIES_FOR_SYSTEM[f.system].length > 0 && !taken.has(f.id));
  const [findingId, setFindingId] = useState(eligible[0]?.id ?? "");
  const finding = eligible.find((f) => f.id === findingId) ?? null;
  const categories = finding ? CATEGORIES_FOR_SYSTEM[finding.system] : [];
  const [category, setCategory] = useState<ServiceCategory | "">(categories[0] ?? "");
  const [scope, setScope] = useState(finding ? `${finding.summary} ${finding.recommendation}.` : "");
  const [photos, setPhotos] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!finding) return null;
  const pick = (id: string) => {
    const f = eligible.find((x) => x.id === id);
    setFindingId(id);
    setCategory(f ? (CATEGORIES_FOR_SYSTEM[f.system][0] ?? "") : "");
    setScope(f ? `${f.summary} ${f.recommendation}.` : "");
    setPhotos([]);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!category) return;
    setBusy(true);
    try {
      const r = await customerApi.requestQuotes(propertyId, { findingId: finding.id, category, title: finding.title, scope, sharedEvidenceIds: photos, consent });
      onDone(`Sent to ${r.invitedCount} approved vendors. Quotes will appear here.`, true);
      setConsent(false);
    } catch (err) {
      onDone(errorText(err), false);
    } finally {
      setBusy(false);
    }
  };
  const shareable = finding.evidence.filter((ev) => ev.kind === "PHOTO");
  return (
    <form className="acct-form" onSubmit={(e) => void submit(e)}>
      <h3>Ask approved vendors for quotes</h3>
      <label>Finding
        <select value={findingId} onChange={(e) => pick(e.target.value)}>
          {eligible.map((f) => <option key={f.id} value={f.id}>{f.id} · {f.title}</option>)}
        </select>
      </label>
      <label>Kind of work
        <select value={category} onChange={(e) => setCategory(e.target.value as ServiceCategory)}>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <label>What needs doing
        <textarea rows={4} value={scope} onChange={(e) => setScope(e.target.value)} maxLength={2400} />
      </label>
      <p className="acct-muted">Do not add your name, phone number or address: vendors receive them only from the quote you accept.</p>
      {shareable.length > 0 && (
        <fieldset className="vq-photos">
          <legend>Photos to share (up to {MAX_SHARED_PHOTOS})</legend>
          {shareable.map((ev) => (
            <label key={ev.id} className="acct-check">
              <input
                type="checkbox"
                checked={photos.includes(ev.id)}
                disabled={!photos.includes(ev.id) && photos.length >= MAX_SHARED_PHOTOS}
                onChange={(e) => setPhotos((p) => (e.target.checked ? [...p, ev.id] : p.filter((x) => x !== ev.id)))}
              />
              <span>{ev.id} · {ev.caption}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label className="acct-check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Share this description, the city, the property type and the chosen photos with up to five approved vendors. The platform estimate is not shown to them.</span>
      </label>
      <button type="submit" className="acct-button" disabled={!consent || !category || busy}>{busy ? "Sending…" : "Ask for quotes"}</button>
    </form>
  );
}

function ProjectCard({ p, onChanged }: { p: Project; onChanged: (text: string, ok: boolean) => void }) {
  const [reason, setReason] = useState("");
  const run = async (action: ProjectAction, done: string) => {
    try {
      await customerApi.projectAction(p.id, action);
      onChanged(done, true);
      setReason("");
    } catch (e) {
      onChanged(errorText(e), false);
    }
  };
  const openFile = async (fileId: string) => {
    try {
      const blob = await customerApi.file(`/v1/partner-files/${encodeURIComponent(fileId)}/content`);
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
    } catch (e) {
      onChanged(errorText(e), false);
    }
  };
  const canDispute = p.status === "IN_PROGRESS" || p.status === "COMPLETED";
  return (
    <section className="vq-request" aria-label={`Project ${p.id}`}>
      <header>
        <div>
          <p className="acct-kicker">{p.id} · {p.vendorName.toUpperCase()}</p>
          <h3>{p.title}</h3>
          <p className="acct-muted">{PROJECT_STATUS_LABELS[p.status]} · agreed price {formatRupees(p.contractInr)} · paid so far {paidText(p)}</p>
        </div>
      </header>
      <p className="vq-disclosure">The agreed price is the accepted quote. Paid so far counts the invoices you marked paid, with GST. Payments are made directly to the vendor.</p>
      {p.milestones.length > 0 && (
        <ul className="vq-lines">
          {p.milestones.map((m) => (
            <li key={m.id}>
              <span>{m.title} · {formatRupees(m.amountInr)} · due {formatDate(m.dueOn)} · {m.status === "PLANNED" ? "planned" : m.status === "DONE" ? "vendor says done" : "you confirmed"}</span>
              {m.status === "DONE" && <button type="button" className="acct-button acct-button--ghost" onClick={() => void run({ type: "CONFIRM_MILESTONE", milestoneId: m.id }, `${m.title}: confirmed.`)}>Confirm</button>}
            </li>
          ))}
        </ul>
      )}
      {p.invoices.length > 0 && (
        <ul className="vq-lines">
          {p.invoices.map((i) => (
            <li key={i.id}>
              <span>
                Invoice {i.number} · {formatRupees(i.amountInr)} + GST {formatRupees(i.gstInr)} · {i.status === "PAID" ? `paid ${i.paidOn ? formatDate(i.paidOn) : ""}` : i.status === "DISPUTED" ? "disputed" : "not paid yet"}
                {i.fileId && <> · <button type="button" className="acct-link" onClick={() => void openFile(i.fileId ?? "")}>open</button></>}
              </span>
              {i.status === "ISSUED" && (
                <span className="acct-actions">
                  <button type="button" className="acct-button acct-button--ghost" onClick={() => void run({ type: "MARK_INVOICE_PAID", invoiceId: i.id, paidOn: todayInIndia() }, `Invoice ${i.number} marked paid.`)}>I paid this</button>
                  <button type="button" className="acct-button acct-button--danger" disabled={reason.trim().length < 5} onClick={() => void run({ type: "DISPUTE_INVOICE", invoiceId: i.id, reason }, `Invoice ${i.number} disputed.`)}>Dispute</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {p.completion.length > 0 && (
        <ul className="vq-lines">
          {p.completion.map((c) => (
            <li key={c.fileId}><span>Completion evidence · {c.note || c.fileName} · {formatDateTime(c.uploadedAt)}</span><button type="button" className="acct-link" onClick={() => void openFile(c.fileId)}>Open</button></li>
          ))}
        </ul>
      )}
      {p.warranty && <p className="acct-muted">Warranty: {p.warranty.months} months, {formatDate(p.warranty.startsOn)} to {formatDate(p.warranty.endsOn)}. {p.warranty.terms}</p>}
      {p.status === "COMPLETED" && (
        <button type="button" className="acct-button" onClick={() => void run({ type: "CONFIRM_COMPLETION" }, "Completion confirmed. It is now in your Property Passport as owner reported.")}>Confirm the work is complete</button>
      )}
      {(canDispute || p.invoices.some((i) => i.status === "ISSUED")) && (
        <div className="acct-form">
          <label>If something is wrong, say what
            <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={600} />
          </label>
          {canDispute && <button type="button" className="acct-button acct-button--danger" disabled={reason.trim().length < 5} onClick={() => void run({ type: "DISPUTE", reason }, "Dispute raised. Our team will look at both sides.")}>Raise a dispute about the work</button>}
        </div>
      )}
    </section>
  );
}

/** Quotes and projects for one property (SSOT 37). Sample property: a labelled, read-only example. */
export default function VendorQuotes({ propertyId, findings, isSample }: { propertyId: string; findings: Finding[]; isSample: boolean }) {
  const [requests, setRequests] = useState<CustomerQuoteRequest[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(() => {
    if (isSample) return;
    Promise.all([customerApi.quoteRequests(propertyId), customerApi.myProjects()])
      .then(([r, p]) => {
        setRequests(r);
        setProjects(p.filter((x) => x.propertyId === propertyId));
        setLoadError(null);
      })
      .catch((e: unknown) => setLoadError(errorText(e)));
  }, [isSample, propertyId]);
  useEffect(load, [load]);
  const changed = (text: string, ok: boolean) => {
    setMessage({ text, ok });
    if (ok) load();
  };
  const taken = new Set((requests ?? []).filter((r) => r.status === "OPEN" && r.findingId).map((r) => r.findingId ?? ""));

  return (
    <section className="vq" aria-labelledby="vq-title">
      <h2 id="vq-title">Vendor quotes</h2>
      <p className="acct-muted">Ask approved vendors to quote for a finding. Quotes are compared with the platform estimate; neither is the actual cost until work is done and paid.</p>
      {message && <p className={message.ok ? "acct-ok" : "acct-alert"} role="status">{message.text}</p>}
      {isSample ? (
        <RequestCard r={sampleQuoteRequest} live={false} onChanged={changed} />
      ) : (
        <>
          {loadError && <p className="acct-alert" role="alert">{loadError}</p>}
          {projects.map((p) => <ProjectCard key={p.id} p={p} onChanged={changed} />)}
          {(requests ?? []).map((r) => <RequestCard key={r.id} r={r} live onChanged={changed} />)}
          {requests && <AskForQuotes key={[...taken].join(",")} propertyId={propertyId} findings={findings} busy={taken} onDone={changed} />}
        </>
      )}
    </section>
  );
}
