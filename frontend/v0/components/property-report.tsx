'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { PropertySummary } from '@/lib/properties'
import { ArrowDownToLine, ArrowUpRight, ChevronRight, CircleCheck, FileText, LockKeyhole, Menu, Share2, ShieldCheck, X } from 'lucide-react'

const sections = ['Executive Summary', 'Property Health', 'Critical Findings', 'Structure', 'Electrical', 'Plumbing', 'Interior', 'Exterior', 'Documents', 'Cost Intelligence', 'Recommendations', 'Evidence', 'Professional Review']
const findings = [
  { id: 'F-04', title: 'Possible moisture intrusion', category: 'Exterior', severity: 'Medium concern', confidence: 78, evidence: 6, cost: '₹45,000–₹85,000', recommendation: 'Inspect flashing and reseal the west elevation before the next monsoon.', review: 'Pending professional review' },
  { id: 'F-08', title: 'Electrical system nearing end-of-life', category: 'Electrical', severity: 'Review needed', confidence: 84, evidence: 8, cost: '₹28,000–₹52,000', recommendation: 'Request a licensed electrician review the board, earthing, and load capacity.', review: 'Reviewed by electrician' },
  { id: 'F-12', title: 'Kitchen renovation is documented', category: 'Interior', severity: 'Low concern', confidence: 92, evidence: 4, cost: 'No immediate cost', recommendation: 'Retain the waterproofing and appliance warranties with the property records.', review: 'Evidence on record' },
]

function confidenceBand(value: number): 'High' | 'Medium' | 'Low' {
  return value >= 85 ? 'High' : value >= 70 ? 'Medium' : 'Low'
}

export function PropertyReport({ property }: { property: PropertySummary }) {
  const [active, setActive] = useState('Executive Summary')
  const [drawer, setDrawer] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const selected = findings.find((item) => item.id === drawer)
  return <main className="pr-shell">
    <header className="pr-topbar"><Link className="pi-brand" href="/"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link><div className="pr-breadcrumb"><span>Properties</span><ChevronRight /> <span>{property.id}</span><ChevronRight /><strong>Health report</strong></div><div className="pr-actions"><span><LockKeyhole /> Private workspace</span><button className="pr-mobile-menu" aria-label="Toggle report navigation" onClick={() => setMenu(!menu)}><Menu /></button><div className="pi-avatar">AR</div></div></header>
    <div className="pr-layout">
      <aside className={`pr-sidebar ${menu ? 'open' : ''}`}><div className="pr-side-head"><span className="pi-overline">REPORT / {property.id}</span><button onClick={() => setMenu(false)} aria-label="Close navigation"><X /></button></div><h1>{property.name}</h1><p>{property.location}</p><span className="pi-status"><span /> Report ready</span><nav aria-label="Report sections">{sections.map((section, index) => <button key={section} className={active === section ? 'active' : ''} onClick={() => { setActive(section); setMenu(false) }}><span>{String(index + 1).padStart(2, '0')}</span>{section}<ChevronRight /></button>)}</nav><div className="pr-side-foot"><span className="pi-overline">GENERATED</span><strong>26 JUN 2026 / 14:32</strong><span>Evidence-backed report v2.4</span></div></aside>
      <section className="pr-content"><div className="pr-report-head"><div><span className="pi-overline">PROPERTY HEALTH REPORT / {active.toUpperCase()}</span><h2>{active === 'Executive Summary' ? 'A decision-ready view of the property.' : active}</h2><p>Every conclusion is linked to evidence and qualified by confidence.</p></div><div className="pr-head-actions"><button className="pi-outline-button"><ArrowDownToLine /> Download</button><button className="pr-share"><Share2 /> Share</button></div></div>
        <section className="pr-hero-card"><div><span className="pi-overline">EXECUTIVE SUMMARY</span><h3>Good overall health,<br /><em>with attention required.</em></h3><p>We reviewed 36 evidence items across 6 property categories. The property is broadly sound, with two findings worth addressing before the next monsoon or major transaction.</p><div className="pr-pills"><span><ShieldCheck /> Medium report confidence</span><span><FileText /> 36 evidence items</span><span><CircleCheck /> 2 actions recommended</span></div></div><div className="pr-score"><span>SYSTEMS ASSESSED</span><strong>5</strong><small>/6</small><div><i style={{ width: '83%' }} /></div><b>Good, with attention required</b></div></section>
        <div className="pr-section-title"><div><span className="pi-overline">CRITICAL FINDINGS / 03</span><h3>What needs your attention</h3></div><span className="pr-verified"><ShieldCheck /> Evidence-backed</span></div>
        <div className="pr-findings">{findings.map((finding) => <article className="pr-finding" key={finding.id}><div className="pr-finding-top"><span className="pr-finding-id">{finding.id}</span><span className="pr-severity">{finding.severity}</span><span className="pr-confidence">{confidenceBand(finding.confidence)} confidence</span></div><h4>{finding.title}</h4><p>{finding.recommendation}</p><div className="pr-finding-meta"><span><FileText /> {finding.evidence} evidence</span><span>Estimated cost <b>{finding.cost}</b></span><span>{finding.review}</span><button onClick={() => setDrawer(finding.id)}>Open evidence <ArrowUpRight /></button></div></article>)}</div>
        <section className="pr-cost"><div><span className="pi-overline">COST INTELLIGENCE</span><h3>Plan with the full picture.</h3><p>Indicative costs derived from the evidence in this report. Final quotes require professional inspection.</p></div><div className="pr-cost-total"><span>RECOMMENDED RESERVE</span><strong>₹73,000</strong><small>— ₹1,37,000</small></div><div className="pr-cost-rows">{[['Exterior / moisture', 62, '₹45k–₹85k'], ['Electrical review', 38, '₹28k–₹52k']].map(([label, width, value]) => <div key={label as string}><span>{label}</span><b>{value}</b><i><em style={{ width: `${width}%` }} /></i></div>)}</div></section>
        <section className="pr-review"><div><span className="pi-overline">PROFESSIONAL REVIEW</span><h3>Ready for a second set of eyes.</h3><p>Share this report with your advisor, inspector, or lender. Their review status will appear here when added.</p></div><button className="pi-light-button">Request professional review <ArrowUpRight /></button></section>
      </section>
    </div>
    {drawer && <div className="pi-drawer-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setDrawer(null) }}><aside className="pi-drawer" role="dialog" aria-modal="true" aria-label="Evidence explorer"><button className="pi-drawer-close" onClick={() => setDrawer(null)} aria-label="Close evidence drawer"><X /></button><span className="pi-overline">EVIDENCE EXPLORER / {selected?.id}</span><h2>{selected?.title}</h2><p className="pi-drawer-lede">The finding is supported by {selected?.evidence} source items, cross-checked against submitted records.</p><div className="pi-preview"><div><FileText /><span>SOURCE ON RECORD<br /><b>{selected?.category.toUpperCase()}</b></span></div><div className="pi-preview-lines"><i /><i /><i /><i /></div></div><div className="pi-source"><span className="pi-overline">REVIEW STATUS</span><strong>{selected?.review}</strong><p>Captured during independent inspection and linked to the report finding.</p></div><button className="pi-light-button">Open original evidence <ArrowUpRight /></button></aside></div>}
  </main>
}

export default PropertyReport
