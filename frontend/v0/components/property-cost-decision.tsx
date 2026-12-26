'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { CostSource, PropertyWorkspace } from '@pi/domain/property'
import { formatInr, formatInrRange, repairsText, sumRanges } from '@pi/domain/trust'
import { AlertTriangle, CheckCircle2, Info, Printer, Sparkles } from 'lucide-react'
import { RevealBar } from './motion/reveal-bar'
import { PropertySidebar, TopBar, WithWorkspace } from './property-shell'
import { bandTone, bandWord, pad } from './property-labels'
import { PropertyQuotes } from './property-quotes'
import { PropertyDecisionEngine } from './property-decision-engine'
import { withDecision } from '@pi/domain/decision'
import { sampleDecision } from '@pi/domain/sample-decision'

const sourceText: Record<CostSource, string> = { PLATFORM_ESTIMATE: 'Platform estimate', VENDOR_QUOTE: 'Vendor quote', ACCEPTED_QUOTE: 'Accepted quote', ACTUAL_COST: 'Actual cost' }

/** The sample's cost figures come from the same decision rules as everyone else's. */
const costsOf = (w: PropertyWorkspace) => (w.isSample ? withDecision(w.records.costs, sampleDecision(w)) : w.records.costs)

function Confidence({ band }: { band: keyof typeof bandWord }) { return <span className={`estimate-confidence ${bandTone[band]}`}><i />{bandWord[band]} confidence</span> }

export function PropertyCost({ id }: { id: string }) {
  return <WithWorkspace id={id} active="Cost">{(w) => <CostView w={w} />}</WithWorkspace>
}

function CostView({ w }: { w: PropertyWorkspace }) {
  const [view, setView] = useState<'estimate' | 'ownership' | 'quotes'>('estimate')
  const { lines, ownership, excluded, estimateDate, negotiation } = costsOf(w)
  const total = lines.length ? sumRanges(lines.map((l) => l.range)) : null
  const widest = Math.max(1, ...lines.map((l) => l.range.max))
  const cashNow = ownership.filter((o) => o.horizon === 'CASH_NOW' && !o.optional)
  const fiveYear = ownership.filter((o) => o.horizon === 'FIVE_YEAR' && !o.optional)
  // Without the price a total would understate the cost.
  const hasPrice = cashNow.some((o) => o.label.startsWith('Purchase price'))
  return <main className="pi-shell"><TopBar id={w.property.id} active="Cost" /><div className="evidence-layout"><PropertySidebar workspace={w} active="Cost" status="Decision workspace" /><section className="pi-content"><div className="pi-heading-row"><div><span className="pi-overline">COST / DECISION SUPPORT · ESTIMATED {estimateDate}</span><h2>What might this property cost to make right?</h2><p>Ranges, assumptions and open questions, not false precision. An estimate is not a quote.</p></div><button className="pi-outline-button" onClick={() => window.print()}><Printer /> Print cost view</button></div>
    <div className="workspace-tabs" role="tablist"><button role="tab" aria-selected={view === 'estimate'} className={view === 'estimate' ? 'active' : ''} onClick={() => setView('estimate')}>Repair estimate</button><button role="tab" aria-selected={view === 'ownership'} className={view === 'ownership' ? 'active' : ''} onClick={() => setView('ownership')}>Total ownership cost</button><button role="tab" aria-selected={view === 'quotes'} className={view === 'quotes' ? 'active' : ''} onClick={() => setView('quotes')}>Vendor quotes</button></div>
    {view === 'quotes' ? <PropertyQuotes w={w} /> : view === 'estimate' ? <><div className="cost-hero"><div><span className="pi-overline">INDICATIVE REMEDIATION RANGE</span><strong>{total ? formatInrRange(total) : 'Not available'}</strong><p>{lines.length} item{lines.length === 1 ? '' : 's'} from the evidence record.</p></div><div className="cost-hero-side"><span><Info /> Decision support, not a quote</span><small>{w.report.remediationNote}</small></div></div>
      <div className="cost-grid"><div className="cost-panel"><div className="panel-title"><div><span className="pi-overline">COST BREAKDOWN</span><h3>Where the range comes from</h3></div><span className="panel-count">{pad(lines.length)} ITEMS</span></div>{lines.map((l, i) => <article className="estimate-row" key={`${l.label}-${i}`}><div className="estimate-bar"><RevealBar delay={i * 0.12} style={{ width: `${Math.round((l.range.max / widest) * 100)}%` }} /></div><div className="estimate-copy"><strong>{l.label}</strong><span>{sourceText[l.source]} · {l.timing}{l.findingId ? ` · ${l.findingId}` : ''}</span></div><strong className="estimate-range">{formatInrRange(l.range)}</strong></article>)}{lines.length === 0 && <div className="v0-empty"><strong>No priced items</strong>Findings that need a quote are not priced here.</div>}</div>
        <div className="cost-panel assumptions"><div className="panel-title"><div><span className="pi-overline">NOT INCLUDED</span><h3>Read before using this range</h3></div></div><ul>{excluded.map((e) => <li key={e}>{e}</li>)}</ul><div className="review-callout"><AlertTriangle /><div><strong>Professional review required</strong><span>A building professional should confirm scope and quantities before work is instructed.</span></div></div></div></div></>
      : <><div className="cost-hero ownership-hero"><div><span className="pi-overline">FIVE-YEAR OWNERSHIP VIEW</span><strong>{hasPrice ? formatInrRange(sumRanges([...cashNow, ...fiveYear].map((o) => o.range))) : 'Not available'}</strong><p>Cash needed now: {hasPrice ? formatInrRange(sumRanges(cashNow.map((o) => o.range))) : 'not available'}{negotiation.askingPrice === null ? '. Asking price not provided.' : ` on an asking price of ${formatInr(negotiation.askingPrice)}.`}</p></div><div className="cost-hero-side"><span><Info /> Indicative planning range</span><small>Optional items are shown but not added to the totals.</small></div></div>
        <div className="cost-grid ownership-grid"><div className="cost-panel"><div className="panel-title"><div><span className="pi-overline">COST BREAKDOWN</span><h3>What goes into it</h3></div></div>{ownership.map((o, i) => <div className="ownership-row" key={`${o.label}-${i}`}><span className="ownership-index">{pad(i + 1)}</span><div><strong>{o.label}{o.optional ? ' (optional)' : ''}</strong><small>{o.horizon === 'CASH_NOW' ? 'Cash now' : 'Over five years'} · {o.basis}</small></div><b>{formatInrRange(o.range)}</b></div>)}{ownership.length === 0 && <div className="v0-empty"><strong>No purchase figures yet</strong>Add your price and costs on the <Link href={`/property/${encodeURIComponent(w.property.id)}/decision`}>Decision page</Link>.</div>}</div></div></>}
  </section></div></main>
}

export function PropertyDecision({ id }: { id: string }) {
  return <WithWorkspace id={id} active="Decision">{(w) => <DecisionView w={w} />}</WithWorkspace>
}

function DecisionView({ w }: { w: PropertyWorkspace }) {
  const [tab, setTab] = useState<'summary' | 'figures' | 'negotiation' | 'sources'>('summary')
  const { report } = w
  const n = costsOf(w).negotiation
  return <main className="pi-shell"><TopBar id={w.property.id} active="Decision" /><div className="evidence-layout"><PropertySidebar workspace={w} active="Decision" status="Decision workspace" /><section className="pi-content"><div className="pi-heading-row"><div><span className="pi-overline">DECISION / DECISION SUPPORT</span><h2>A clearer way to decide what happens next.</h2><p>Health, evidence, cost and uncertainty in one view. Decision support, not financial or legal advice.</p></div></div>
    <div className="workspace-tabs" role="tablist"><button role="tab" aria-selected={tab === 'summary'} className={tab === 'summary' ? 'active' : ''} onClick={() => setTab('summary')}>Decision summary</button><button role="tab" aria-selected={tab === 'figures'} className={tab === 'figures' ? 'active' : ''} onClick={() => setTab('figures')}>Total cost and your figures</button><button role="tab" aria-selected={tab === 'negotiation'} className={tab === 'negotiation' ? 'active' : ''} onClick={() => setTab('negotiation')}>Negotiation intelligence</button><button role="tab" aria-selected={tab === 'sources'} className={tab === 'sources' ? 'active' : ''} onClick={() => setTab('sources')}>Estimate vs quote vs actual</button></div>
    {tab === 'summary' && <><div className="decision-banner"><div className="decision-symbol">↗</div><div><span className="pi-overline">CURRENT SIGNAL</span><h3>{report.decisionSignal}</h3><p>{report.decisionDetail}</p></div><span className="decision-label">{bandWord[report.confidence.band].toUpperCase()} CONFIDENCE</span></div><div className="decision-grid"><div className="cost-panel"><div className="panel-title"><div><span className="pi-overline">DECISION FACTORS</span><h3>What supports the call</h3></div></div>{report.decisionPoints.map((p) => <div className="factor-row" key={p}><CheckCircle2 className="green" /><div><span>{p}</span></div></div>)}<div className="review-callout"><Info /><div><strong>Decision support, not financial advice</strong><span>{report.confidence.basis}</span></div></div></div><div className="cost-panel next-steps"><div className="panel-title"><div><span className="pi-overline">RECOMMENDED NEXT STEPS</span><h3>Before you commit</h3></div></div>{report.actions.map((a) => <div className="step-row" key={a.order}><b>{pad(a.order)}</b><span>{a.title} <small>({a.timing} · {a.type})</small></span></div>)}</div></div></>}
    {tab === 'figures' && <PropertyDecisionEngine w={w} />}
    {tab === 'negotiation' && <div className="cost-grid"><div className="cost-panel"><span className="pi-overline">NEGOTIATION INPUTS · <Confidence band={n.confidence.band} /></span><h3>{n.indicativeRange ? `Indicative range ${formatInrRange(n.indicativeRange)}` : 'No indicative price range'}</h3><p className="panel-text">Asking price: {n.askingPrice === null ? 'not provided' : formatInr(n.askingPrice)}. Estimated remediation: {repairsText(n.remediation)}. Comparable sales: {n.comparableCount === null ? 'not available' : `${n.comparableCount}${n.comparableRange ? ` (${formatInrRange(n.comparableRange)})` : ''}`}.</p><p className="panel-text">{n.confidence.basis}</p></div><div className="cost-panel"><span className="pi-overline">DISCUSSION POINTS</span><h3>Evidence-backed asks</h3>{n.discussionPoints.length ? <ul>{n.discussionPoints.map((d) => <li key={d}>{d}</li>)}</ul> : <p className="panel-text">No priced findings to raise.</p>}</div></div>}
    {tab === 'sources' && <div className="cost-panel comparison-panel"><div className="panel-title"><div><span className="pi-overline">ESTIMATE ≠ QUOTE ≠ ACTUAL</span><h3>Keep the numbers honest</h3></div></div><div className="compare-table"><div className="compare-head"><span>Item</span><span>Source</span><span>Range</span><span>Timing</span></div>{w.records.costs.lines.map((l, i) => <div className="compare-row" key={`${l.label}-${i}`}><strong>{l.label}</strong><span>{sourceText[l.source]}</span><span>{formatInrRange(l.range)}</span><span className="muted">{l.timing}</span></div>)}</div><div className="methodology-note"><Sparkles /><div><strong>How to use this table</strong><span>Add professional quotes as they arrive. A difference from the estimate is a question to ask, not a red flag.</span></div></div><Link className="pi-text-button" href={`/property/${encodeURIComponent(w.property.id)}/cost`}>Open cost view</Link></div>}
  </section></div></main>
}

export default PropertyCost
