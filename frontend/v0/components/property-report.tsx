'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { PropertyWorkspace, SystemName } from '@pi/domain/property'
import { coverageLabel, formatInrRange, sumRanges } from '@pi/domain/trust'
import { ArrowUpRight, ChevronRight, CircleCheck, FileText, Menu, Printer, ShieldCheck, X } from 'lucide-react'
import { SampleTag, TopBar, WithWorkspace } from './property-shell'
import { DownloadReport } from './download-report'
import { bandWord, pad, reviewText, severityText, verificationLabel } from './property-labels'

export function PropertyReport({ id }: { id: string }) {
  return <WithWorkspace id={id} active="Health report">{(w) => <ReportView w={w} />}</WithWorkspace>
}

function ReportView({ w }: { w: PropertyWorkspace }) {
  const { report, records } = w
  const sections: ('Executive Summary' | 'All findings' | SystemName)[] = ['Executive Summary', 'All findings', ...report.systems.map((s) => s.system)]
  const [active, setActive] = useState<(typeof sections)[number]>('Executive Summary')
  const [drawer, setDrawer] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const selected = report.findings.find((f) => f.id === drawer)
  const findings = active === 'Executive Summary' || active === 'All findings' ? report.findings : report.findings.filter((f) => f.system === active)
  const assessed = report.systems.filter((s) => s.coverage === 'ASSESSED').length
  const priced = report.findings.filter((f) => f.estimate !== null)
  const reserve = priced.length ? sumRanges(priced.map((f) => f.estimate!)) : null
  const largest = Math.max(1, ...priced.map((f) => f.estimate!.max))
  const system = report.systems.find((s) => s.system === active)
  return <main className="pr-shell">
    <TopBar id={w.property.id} active="Health report" />
    <div className="pr-layout">
      <aside className={`pr-sidebar ${menu ? 'open' : ''}`}><div className="pr-side-head"><span className="pi-overline">REPORT / {w.property.id}</span><button onClick={() => setMenu(false)} aria-label="Close navigation"><X /></button></div><h1>{w.property.title}</h1><p>{w.property.location}</p><span className="pi-status"><span /> Report issued {report.issuedAt}</span><SampleTag show={w.isSample} /><nav aria-label="Report sections">{sections.map((section, index) => <button key={section} className={active === section ? 'active' : ''} aria-current={active === section ? 'true' : undefined} onClick={() => { setActive(section); setMenu(false) }}><span>{pad(index + 1)}</span>{section}<ChevronRight /></button>)}</nav><div className="pr-side-foot"><span className="pi-overline">REVIEWED BY</span><strong>{report.reviewerLabel}</strong><span>{report.basis}</span></div></aside>
      <section className="pr-content"><div className="pr-report-head"><div><span className="pi-overline">PROPERTY HEALTH REPORT / {active.toUpperCase()}</span><h2>{active === 'Executive Summary' ? 'A decision-ready view of the property.' : active}</h2><p>{system ? `${coverageLabel[system.coverage]}. ${system.note}` : 'Every conclusion is linked to evidence and qualified by confidence.'}</p></div><div className="pr-head-actions">{!w.isSample && <DownloadReport propertyId={w.property.id} />}<button className="pi-outline-button" onClick={() => window.print()}><Printer /> {w.isSample ? 'Print or save as PDF' : 'Print'}</button><button className="pr-mobile-menu" aria-label="Report sections" onClick={() => setMenu(!menu)}><Menu /></button></div></div>
        {report.corrections?.map((c) => <p className="pi-doc-missing" key={c.at}><strong>Corrected {new Date(c.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}.</strong> {c.text}</p>)}
        {active === 'Executive Summary' && <section className="pr-hero-card"><div><span className="pi-overline">EXECUTIVE SUMMARY</span><h3>{report.decisionSignal}</h3><p>{report.whatWeKnow}</p><div className="pr-pills"><span><ShieldCheck /> {bandWord[report.confidence.band]} confidence: {report.confidence.basis}</span><span><FileText /> {report.evidenceCount} evidence items</span><span><CircleCheck /> {report.actions.length} actions recommended</span></div></div><div className="pr-score"><span>SYSTEMS ASSESSED</span><strong>{assessed}</strong><small>/{report.systems.length}</small><div><i style={{ width: `${report.systems.length ? Math.round((assessed / report.systems.length) * 100) : 0}%` }} /></div><b>Coverage, not a health score</b></div></section>}
        <div className="pr-section-title"><div><span className="pi-overline">FINDINGS / {pad(findings.length)}</span><h3>What needs your attention</h3></div><span className="pr-verified"><ShieldCheck /> Evidence-backed</span></div>
        {findings.length === 0 && <div className="v0-empty"><strong>No findings here</strong>{system ? `${coverageLabel[system.coverage]}. Not assessed is not passed.` : 'No evidence-backed findings were recorded.'}</div>}
        <div className="pr-findings">{findings.map((f) => <article className="pr-finding" key={f.id} id={f.id}><div className="pr-finding-top"><span className="pr-finding-id">{f.id}</span><span className="pr-severity">{severityText[f.severity]}</span><span className="pr-confidence">{bandWord[f.confidence.band]} confidence</span></div><h4>{f.title}</h4><p>{f.summary} {f.recommendation}</p>{f.estimate && f.estimateBasis && <p className="pr-estimate-basis">{f.estimateBasis}</p>}<div className="pr-finding-meta"><span><FileText /> {f.evidence.length} evidence</span><span title={f.estimate && f.estimateBasis ? f.estimateBasis : undefined}>Platform estimate <b>{f.estimate ? formatInrRange(f.estimate) : 'Needs a quote'}</b></span><span>{reviewText[f.professionalReview]}</span><button onClick={() => setDrawer(f.id)}>Open evidence <ArrowUpRight /></button></div></article>)}</div>
        {active === 'Executive Summary' && <section className="pr-cost"><div><span className="pi-overline">COST INTELLIGENCE</span><h3>Plan with the full picture.</h3><p>{report.remediationNote} Estimates are not quotes; quotes are not actual costs.</p></div><div className="pr-cost-total"><span>ESTIMATED REMEDIATION</span><strong>{reserve ? formatInrRange(reserve) : 'Not available'}</strong><small>{priced.length} priced finding{priced.length === 1 ? '' : 's'}</small></div><div className="pr-cost-rows">{priced.map((f) => <div key={f.id}><span>{f.title}</span><b>{formatInrRange(f.estimate!)}</b><i><em style={{ width: `${Math.round((f.estimate!.max / largest) * 100)}%` }} /></i></div>)}</div></section>}
        {active === 'Executive Summary' && <section className="pr-review"><div><span className="pi-overline">NEXT STEPS</span><h3>Before you commit.</h3><p>{report.nextSteps}</p></div><Link className="pi-light-button" href={`/property/${encodeURIComponent(w.property.id)}/decision`}>Open decision support <ArrowUpRight /></Link></section>}
        {active === 'Executive Summary' && records.missingDocuments.length > 0 && <p className="pi-doc-missing">{records.missingDocuments.length} usually-needed documents have not been received. Document review is not a legal title guarantee.</p>}
      </section>
    </div>
    {selected && <div className="pi-drawer-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setDrawer(null) }}><aside className="pi-drawer" role="dialog" aria-modal="true" aria-label="Evidence explorer"><button className="pi-drawer-close" onClick={() => setDrawer(null)} aria-label="Close evidence drawer"><X /></button><span className="pi-overline">EVIDENCE EXPLORER / {selected.id}</span><h2>{selected.title}</h2><p className="pi-drawer-lede">{selected.location} · {verificationLabel[selected.verification]}</p>{selected.evidence.map((e) => <div className="pi-source" key={e.id}><span className="pi-overline">{e.id} · {e.kind}</span><strong>{e.caption}</strong><p>{verificationLabel[e.verification]} · {e.capturedBy}</p></div>)}<Link className="pi-light-button" href={`/property/${encodeURIComponent(w.property.id)}/evidence`}>Open evidence workspace <ArrowUpRight /></Link></aside></div>}
  </main>
}

export default PropertyReport
