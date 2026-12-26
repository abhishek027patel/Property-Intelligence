'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { blankComparable, DECISION_FIELDS, figureSourceLabel, formToInputs, inputsToForm, MAX_COMPARABLES, NEGOTIATION_DISCLAIMER, negotiationStatusText, statementKindLabel, type Decision, type DecisionForm, type DecisionView } from '@pi/domain/decision'
import { formatDateTime } from '@pi/domain/format'
import type { PropertyWorkspace } from '@pi/domain/property'
import { sampleDecision } from '@pi/domain/sample-decision'
import { formatInrRange, repairsText } from '@pi/domain/trust'
import { customerApi, errorText } from '@/lib/api'
import { bandWord } from './property-labels'

const todayInIndia = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)

function Figures({ propertyId, initial, onSaved }: { propertyId: string; initial: DecisionForm; onSaved: (v: DecisionView) => void }) {
  const [form, setForm] = useState<DecisionForm>(initial)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const { problems } = formToInputs(form, todayInIndia())
  const set = (k: keyof DecisionForm, v: string) => setForm((f) => ({ ...f, [k]: v }))
  const setComp = (n: number, k: keyof DecisionForm['comparables'][number], v: string) => setForm((f) => ({ ...f, comparables: f.comparables.map((c, i) => (i === n ? { ...c, [k]: v } : c)) }))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const { inputs, problems: p } = formToInputs(form, todayInIndia())
    if (p.length) return
    setBusy(true)
    setMessage(null)
    try {
      onSaved(await customerApi.saveDecisionInputs(propertyId, inputs))
      setMessage({ ok: true, text: 'Saved. The cost pages use your figures from now on.' })
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) })
    } finally {
      setBusy(false)
    }
  }
  const field = (k: keyof DecisionForm, label: string, unit: string, hint?: string) => (
    <label key={k}>{label} <small>({unit})</small><input inputMode="decimal" value={form[k] as string} onChange={(e) => set(k, e.target.value)} />{hint && <small>{hint}</small>}</label>
  )
  return (
    <form className="vq-form de-form" onSubmit={(e) => void submit(e)}>
      <p className="panel-text">Only you see these figures. Leave anything you do not know empty: it is listed as not known, never guessed.</p>
      <div className="de-grid">{DECISION_FIELDS.map((f) => field(f.key, f.label, f.unit, f.hint))}</div>
      <fieldset><legend>Home loan (optional)</legend><div className="de-grid">{field('loanAmount', 'Loan amount', '₹')}{field('loanRate', 'Interest rate', '% a year')}{field('loanYears', 'Term', 'years')}</div></fieldset>
      <fieldset><legend>Optional spend (shown, not added to the totals)</legend><div className="de-grid">{field('interiorsMin', 'Interiors from', '₹')}{field('interiorsMax', 'Interiors to', '₹')}{field('furnitureMin', 'Furniture from', '₹')}{field('furnitureMax', 'Furniture to', '₹')}</div></fieldset>
      <fieldset>
        <legend>Comparable sales (optional)</legend>
        <p className="panel-text">Recent sales of similar homes nearby, with where each figure came from. Shown as you entered them; we do not check them.</p>
        {form.comparables.map((c, n) => (
          <div className="de-grid de-comp" key={n}>
            <label>Price <small>(₹)</small><input inputMode="decimal" value={c.price} onChange={(e) => setComp(n, 'price', e.target.value)} /></label>
            <label>Area <small>(sq ft, optional)</small><input inputMode="decimal" value={c.areaSqft} onChange={(e) => setComp(n, 'areaSqft', e.target.value)} /></label>
            <label>Sale date<input type="date" max={todayInIndia()} value={c.date} onChange={(e) => setComp(n, 'date', e.target.value)} /></label>
            <label>Source<input maxLength={200} value={c.source} onChange={(e) => setComp(n, 'source', e.target.value)} /></label>
            <button type="button" className="pi-text-button" onClick={() => setForm((f) => ({ ...f, comparables: f.comparables.filter((_, i) => i !== n) }))}>Remove sale {n + 1}</button>
          </div>
        ))}
        {form.comparables.length < MAX_COMPARABLES && <button type="button" className="pi-text-button" onClick={() => setForm((f) => ({ ...f, comparables: [...f.comparables, blankComparable()] }))}>Add a comparable sale</button>}
      </fieldset>
      {problems.length > 0 && <ul className="de-problems" aria-live="polite">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {message && <p role="status" className={message.ok ? 'v0-ok' : 'de-bad'}>{message.text}</p>}
      <button type="submit" className="pi-outline-button" disabled={busy || problems.length > 0}>{busy ? 'Saving…' : 'Save my figures'}</button>
    </form>
  )
}

function Result({ d }: { d: Decision }) {
  const n = d.negotiation
  const r = d.record
  return <>
    <div className="cost-panel de-summary">
      <span className="pi-overline">TOTAL COST · {bandWord[d.confidence.band].toUpperCase()} CONFIDENCE</span>
      <h3>{r.decision}</h3>
      <dl>
        <div><dt>Cash needed now</dt><dd>{d.cashNow ? formatInrRange(d.cashNow) : 'Add the price'}</dd></div>
        {d.ownFundsNow && <div><dt>Your own money after the loan</dt><dd>{formatInrRange(d.ownFundsNow)}</dd></div>}
        <div><dt>Running costs over 5 years</dt><dd>{formatInrRange(d.fiveYearRunning)}</dd></div>
        <div><dt>Total over 5 years</dt><dd>{d.fiveYearTotal ? formatInrRange(d.fiveYearTotal) : 'Add the price'}</dd></div>
      </dl>
      <p className="panel-text">{d.confidence.basis}.</p>
    </div>
    <div className="cost-panel">
      <div className="panel-title"><div><span className="pi-overline">EVERY FIGURE</span><h3>What it is and where it came from</h3></div></div>
      {d.lines.map((l) => <div className="ownership-row" key={l.label}><span className="ownership-index">{l.horizon === 'CASH_NOW' ? 'NOW' : '5 YR'}</span><div><strong>{l.label}{l.optional ? ' (optional, not in totals)' : ''}</strong><small>{statementKindLabel[l.kind]} · {figureSourceLabel[l.source]} · {l.basis}</small></div><b>{formatInrRange(l.range)}</b></div>)}
    </div>
    <div className="cost-grid">
      <div className="cost-panel"><span className="pi-overline">RISKS</span><ul>{d.risks.map((x) => <li key={x.text}><b className="de-kind">{statementKindLabel[x.kind]}</b> {x.text}</li>)}</ul>{d.risks.length === 0 && <p className="panel-text">No critical or high findings.</p>}</div>
      <div className="cost-panel"><span className="pi-overline">NOT KNOWN YET</span><ul>{d.unknowns.map((u) => <li key={u}>{u}</li>)}</ul></div>
    </div>
    <div className="cost-panel"><span className="pi-overline">NEXT STEPS · {statementKindLabel.RECOMMENDATION.toUpperCase()}</span><ol>{d.nextActions.map((a) => <li key={a.text}>{a.text}</li>)}</ol></div>
    <div className="cost-panel">
      <span className="pi-overline">NEGOTIATION VIEW</span>
      <p className="panel-text">{negotiationStatusText[n.status]}</p>
      {n.comparableRange && <p className="panel-text">Comparable sales ({n.comparableCount}{n.sizeAdjusted ? ', per square foot' : ''}): {formatInrRange(n.comparableRange)} · estimated repairs {repairsText(n.remediation)}</p>}
      {n.indicativeRange && <h3>Indicative range {formatInrRange(n.indicativeRange)}</h3>}
      <p className="panel-text">How it is worked out: {n.formula} Confidence: {bandWord[n.confidence.band]} ({n.confidence.basis}).</p>
      <p className="panel-text">{NEGOTIATION_DISCLAIMER}</p>
    </div>
    <details className="cost-panel de-record">
      <summary>Decision record</summary>
      <dl>
        <div><dt>Why</dt><dd><ul>{r.why.map((w) => <li key={w}>{w}</li>)}</ul></dd></div>
        <div><dt>Evidence</dt><dd>{r.evidence.join(', ') || 'None'}</dd></div>
        <div><dt>Your figures</dt><dd>{r.inputs.length ? r.inputs.map((i) => `${i.label}: ${i.value}`).join(' · ') : 'None yet'}</dd></div>
        <div><dt>Assumptions</dt><dd><ul>{r.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></dd></div>
        <div><dt>Rules version</dt><dd><code>{r.rulesVersion}</code></dd></div>
        <div><dt>Human review</dt><dd>{r.humanReview}</dd></div>
        <div><dt>Worked out</dt><dd>{formatDateTime(r.computedAt)}</dd></div>
      </dl>
    </details>
  </>
}

/** Decision engine (SSOT 11, 15, 16) on the v0 site: the buyer's figures, totals, risks, unknowns, next steps, record. */
export function PropertyDecisionEngine({ w }: { w: PropertyWorkspace }) {
  const [view, setView] = useState<DecisionView | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (w.isSample) return
    let live = true
    customerApi.decision(w.property.id).then((v) => live && setView(v)).catch((e: unknown) => live && setError(errorText(e)))
    return () => { live = false }
  }, [w.isSample, w.property.id])
  if (w.isSample) return <div className="de"><span className="v0-sample-tag">SAMPLE DATA</span><Result d={sampleDecision(w)} /></div>
  if (error) return <div className="review-callout"><div><strong>Could not load</strong><span>{error}</span></div></div>
  if (!view) return <p className="panel-text">Loading…</p>
  return <div className="de">
    <details className="cost-panel" open={!view.inputs}>
      <summary>{view.inputs ? `Your purchase figures${view.updatedAt ? ` · saved ${formatDateTime(view.updatedAt)}` : ''}` : 'Add your purchase figures'}</summary>
      <Figures propertyId={w.property.id} initial={inputsToForm(view.inputs)} onSaved={setView} />
    </details>
    <Result d={view.decision} />
    <p className="panel-text">Decision support only: not financial, legal or valuation advice. An estimate is not a quote; a quote is not the actual cost.</p>
  </div>
}
