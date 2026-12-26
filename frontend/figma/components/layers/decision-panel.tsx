"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  blankComparable,
  DECISION_FIELDS,
  figureSourceLabel,
  formToInputs,
  inputsToForm,
  MAX_COMPARABLES,
  NEGOTIATION_DISCLAIMER,
  negotiationStatusText,
  statementKindLabel,
  type Decision,
  type DecisionForm,
  type DecisionView,
} from "@pi/domain/decision";
import { formatDateTime } from "@pi/domain/format";
import type { PropertyWorkspace } from "@pi/domain/property";
import { sampleDecision } from "@pi/domain/sample-decision";
import { confidenceLabel, formatInrRange, repairsText } from "@pi/domain/trust";
import { customerApi, errorText } from "@/lib/customer/api";
import "@/styles/decision.css";

const todayInIndia = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

function Summary({ d }: { d: Decision }) {
  return (
    <div className="dec-summary">
      <p className="dec-headline">{d.record.decision}</p>
      <dl>
        <div><dt>Cash needed now</dt><dd>{d.cashNow ? formatInrRange(d.cashNow) : "Add the price"}</dd></div>
        {d.ownFundsNow && <div><dt>Of which your own money (after the loan)</dt><dd>{formatInrRange(d.ownFundsNow)}</dd></div>}
        <div><dt>Running costs over 5 years</dt><dd>{formatInrRange(d.fiveYearRunning)}</dd></div>
        <div><dt>Total over 5 years</dt><dd>{d.fiveYearTotal ? formatInrRange(d.fiveYearTotal) : "Add the price"}</dd></div>
        <div><dt>Confidence</dt><dd title={d.confidence.basis}>{confidenceLabel[d.confidence.band]}</dd></div>
      </dl>
      <p className="dec-basis">{d.confidence.basis}.</p>
    </div>
  );
}

function Lists({ d }: { d: Decision }) {
  return (
    <div className="dec-lists">
      <section aria-labelledby="dec-risks">
        <h3 id="dec-risks">Risks</h3>
        {d.risks.length ? (
          <ul>{d.risks.map((r) => <li key={r.text}><span className="dec-kind">{statementKindLabel[r.kind]}</span>{r.text}</li>)}</ul>
        ) : (
          <p>No critical or high findings, and nothing waiting for a professional opinion.</p>
        )}
      </section>
      <section aria-labelledby="dec-unknowns">
        <h3 id="dec-unknowns">Not known yet</h3>
        <ul>{d.unknowns.map((u) => <li key={u}>{u}</li>)}</ul>
      </section>
      <section aria-labelledby="dec-next">
        <h3 id="dec-next">Next steps</h3>
        <ol>{d.nextActions.map((a) => <li key={a.text}><span className="dec-kind">{statementKindLabel[a.kind]}</span>{a.text}</li>)}</ol>
      </section>
    </div>
  );
}

function Lines({ d }: { d: Decision }) {
  return (
    <table className="dec-lines">
      <caption>Every figure, what it is and where it came from</caption>
      <thead><tr><th scope="col">Item</th><th scope="col">When</th><th scope="col">Amount</th><th scope="col">Kind</th><th scope="col">Source</th></tr></thead>
      <tbody>
        {d.lines.map((l) => (
          <tr key={l.label} className={l.optional ? "is-optional" : ""}>
            <th scope="row">{l.label}<small>{l.basis}</small></th>
            <td>{l.horizon === "CASH_NOW" ? "Now" : "Over 5 years"}</td>
            <td>{formatInrRange(l.range)}{l.optional ? " (optional, not in totals)" : ""}</td>
            <td>{statementKindLabel[l.kind]}</td>
            <td>{figureSourceLabel[l.source]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Negotiation({ d }: { d: Decision }) {
  const n = d.negotiation;
  return (
    <section className="dec-negotiation" aria-labelledby="dec-neg">
      <h3 id="dec-neg">Negotiation view</h3>
      <p>{negotiationStatusText[n.status]}</p>
      {n.comparableRange && <p>Comparable sales ({n.comparableCount}{n.sizeAdjusted ? ", per square foot" : ""}): {formatInrRange(n.comparableRange)} · Estimated repairs: {repairsText(n.remediation)}</p>}
      {n.indicativeRange && <p className="dec-range">Indicative range: <strong>{formatInrRange(n.indicativeRange)}</strong> <span className="dec-kind">{statementKindLabel.RECOMMENDATION}</span></p>}
      <p className="dec-small">How it is worked out: {n.formula} Confidence: {confidenceLabel[n.confidence.band]} ({n.confidence.basis}).</p>
      <p className="dec-small">{NEGOTIATION_DISCLAIMER}</p>
    </section>
  );
}

function Record({ d }: { d: Decision }) {
  const r = d.record;
  return (
    <details className="dec-record">
      <summary>Decision record</summary>
      <dl>
        <div><dt>Decision</dt><dd>{r.decision}</dd></div>
        <div><dt>Why</dt><dd><ul>{r.why.map((w) => <li key={w}>{w}</li>)}</ul></dd></div>
        <div><dt>Evidence</dt><dd>{r.evidence.length ? r.evidence.join(", ") : "None"}</dd></div>
        <div><dt>Your figures</dt><dd>{r.inputs.length ? <ul>{r.inputs.map((i) => <li key={i.label}>{i.label}: {i.value} ({figureSourceLabel[i.source]})</li>)}</ul> : "None yet"}</dd></div>
        <div><dt>Assumptions</dt><dd><ul>{r.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></dd></div>
        <div><dt>Confidence</dt><dd>{confidenceLabel[r.confidence.band]}: {r.confidence.basis}</dd></div>
        <div><dt>Rules version</dt><dd><code>{r.rulesVersion}</code></dd></div>
        <div><dt>Human review</dt><dd>{r.humanReview}</dd></div>
        <div><dt>Worked out</dt><dd>{formatDateTime(r.computedAt)}</dd></div>
      </dl>
    </details>
  );
}

function FiguresForm({ propertyId, initial, onSaved, onChanged }: { propertyId: string; initial: DecisionForm; onSaved: (v: DecisionView) => void; onChanged?: () => void }) {
  const [form, setForm] = useState<DecisionForm>(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { problems } = formToInputs(form, todayInIndia());
  const set = (k: keyof DecisionForm, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const setComp = (n: number, k: keyof DecisionForm["comparables"][number], v: string) => setForm((f) => ({ ...f, comparables: f.comparables.map((c, i) => (i === n ? { ...c, [k]: v } : c)) }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { inputs, problems: p } = formToInputs(form, todayInIndia());
    if (p.length) return;
    setBusy(true);
    setMessage(null);
    try {
      const view = await customerApi.saveDecisionInputs(propertyId, inputs);
      onSaved(view);
      onChanged?.();
      setMessage({ ok: true, text: "Saved. The totals and the cost of ownership below use your figures." });
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="dec-form" onSubmit={(e) => void submit(e)}>
      <p className="dec-small">Only you see these figures. We use them to work out your costs and do not share them. Leave anything you do not know empty: it is listed as not known, never guessed.</p>
      <div className="dec-grid">
        {DECISION_FIELDS.map((f) => (
          <label key={f.key}>
            <span>{f.label} <small>({f.unit})</small></span>
            <input inputMode="decimal" value={form[f.key]} onChange={(e) => set(f.key, e.target.value)} aria-describedby={`hint-${f.key}`} />
            <small id={`hint-${f.key}`}>{f.hint}</small>
          </label>
        ))}
      </div>
      <fieldset>
        <legend>Home loan (optional)</legend>
        <div className="dec-grid">
          <label><span>Loan amount <small>(₹)</small></span><input inputMode="decimal" value={form.loanAmount} onChange={(e) => set("loanAmount", e.target.value)} /></label>
          <label><span>Interest rate <small>(% a year)</small></span><input inputMode="decimal" value={form.loanRate} onChange={(e) => set("loanRate", e.target.value)} /></label>
          <label><span>Term <small>(years)</small></span><input inputMode="numeric" value={form.loanYears} onChange={(e) => set("loanYears", e.target.value)} /></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Optional spend (shown, not added to the totals)</legend>
        <div className="dec-grid">
          <label><span>Interiors from <small>(₹)</small></span><input inputMode="decimal" value={form.interiorsMin} onChange={(e) => set("interiorsMin", e.target.value)} /></label>
          <label><span>Interiors to <small>(₹)</small></span><input inputMode="decimal" value={form.interiorsMax} onChange={(e) => set("interiorsMax", e.target.value)} /></label>
          <label><span>Furniture from <small>(₹)</small></span><input inputMode="decimal" value={form.furnitureMin} onChange={(e) => set("furnitureMin", e.target.value)} /></label>
          <label><span>Furniture to <small>(₹)</small></span><input inputMode="decimal" value={form.furnitureMax} onChange={(e) => set("furnitureMax", e.target.value)} /></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Comparable sales (optional)</legend>
        <p className="dec-small">Recent sales of similar homes nearby, with where each figure came from (a registry extract, a broker). We show them as you entered them and do not check them.</p>
        {form.comparables.map((c, n) => (
          <div className="dec-comp" key={n}>
            <label><span>Price <small>(₹)</small></span><input inputMode="decimal" value={c.price} onChange={(e) => setComp(n, "price", e.target.value)} /></label>
            <label><span>Area <small>(sq ft, optional)</small></span><input inputMode="decimal" value={c.areaSqft} onChange={(e) => setComp(n, "areaSqft", e.target.value)} /></label>
            <label><span>Sale date</span><input type="date" max={todayInIndia()} value={c.date} onChange={(e) => setComp(n, "date", e.target.value)} /></label>
            <label><span>Source</span><input maxLength={200} value={c.source} onChange={(e) => setComp(n, "source", e.target.value)} /></label>
            <button type="button" className="dec-link" onClick={() => setForm((f) => ({ ...f, comparables: f.comparables.filter((_, i) => i !== n) }))}>Remove sale {n + 1}</button>
          </div>
        ))}
        {form.comparables.length < MAX_COMPARABLES && (
          <button type="button" className="dec-link" onClick={() => setForm((f) => ({ ...f, comparables: [...f.comparables, blankComparable()] }))}>Add a comparable sale</button>
        )}
      </fieldset>
      {problems.length > 0 && <ul className="dec-problems" aria-live="polite">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {message && <p role="status" className={message.ok ? "dec-ok" : "dec-bad"}>{message.text}</p>}
      <button type="submit" className="dec-button" disabled={busy || problems.length > 0}>{busy ? "Saving…" : "Save my figures"}</button>
    </form>
  );
}

/** Decision engine (SSOT 11, 15, 16): your figures, the totals, risks, unknowns, next steps and the record. */
export default function DecisionPanel({ workspace, onChanged }: { workspace: PropertyWorkspace; onChanged?: () => void }) {
  const sample = useMemo(() => (workspace.isSample ? sampleDecision(workspace) : null), [workspace]);
  const [view, setView] = useState<DecisionView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (workspace.isSample) return;
    let live = true;
    customerApi
      .decision(workspace.property.id)
      .then((v) => live && setView(v))
      .catch((e: unknown) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [workspace.isSample, workspace.property.id]);

  const d = sample ?? view?.decision ?? null;
  return (
    <section className="dec" aria-labelledby="dec-title">
      <div className="dec-head">
        <div>
          <span className="dec-kicker">DECISION · YOUR FIGURES</span>
          <h2 id="dec-title">What this property will really cost you.</h2>
        </div>
        {sample && <span className="sample-tag">Sample figures</span>}
      </div>
      {error && <p className="dec-bad" role="alert">{error}</p>}
      {!d && !error && <p className="dec-small">Loading…</p>}
      {d && (
        <>
          <Summary d={d} />
          {!sample && (
            <details className="dec-figures" open={!view?.inputs}>
              <summary>{view?.inputs ? `Your purchase figures${view.updatedAt ? ` · saved ${formatDateTime(view.updatedAt)}` : ""}` : "Add your purchase figures"}</summary>
              <FiguresForm propertyId={workspace.property.id} initial={inputsToForm(view?.inputs ?? null)} onSaved={setView} {...(onChanged ? { onChanged } : {})} />
            </details>
          )}
          <Lines d={d} />
          <Lists d={d} />
          <Negotiation d={d} />
          <Record d={d} />
          <p className="dec-small">Decision support only: not financial, legal or valuation advice. An estimate is not a quote; a quote is not the actual cost.</p>
        </>
      )}
    </section>
  );
}
