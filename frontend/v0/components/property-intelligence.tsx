'use client'

import Link from 'next/link'
import { useState } from 'react'
import { motion } from 'framer-motion'
import type { PropertyWorkspace, SystemName } from '@pi/domain/property'
import { coverageLabel, formatInrRange } from '@pi/domain/trust'
import { CountUp } from './motion/count-up'
import { PropertyScan } from './motion/property-scan'
import { RevealBar } from './motion/reveal-bar'
import { SideDrawer } from './motion/side-drawer'
import { groupReveal, itemReveal, viewportOnce } from './motion/variants'
import { ArrowUpRight, Check, ChevronDown, FileText, FolderOpen, Info, ShieldCheck, Sparkles, X } from 'lucide-react'
import { SampleTag, TopBar, WithWorkspace } from './property-shell'
import { bandWord, confidenceLabel, pad, reviewText, severityText, verificationLabel } from './property-labels'

function Confidence({ band }: { band: keyof typeof bandWord }) {
  return <span className="pi-confidence"><span className="pi-confidence-dot" /> {bandWord[band]} confidence</span>
}

export function PropertyIntelligence({ id }: { id: string }) {
  return <WithWorkspace id={id} active="Intelligence">{(w) => <IntelligenceView w={w} />}</WithWorkspace>
}

function IntelligenceView({ w }: { w: PropertyWorkspace }) {
  const { report, records } = w
  const categories: ('Overview' | SystemName)[] = ['Overview', ...report.systems.map((s) => s.system)]
  const [activeCategory, setActiveCategory] = useState<'Overview' | SystemName>('Overview')
  const [expanded, setExpanded] = useState<string | null>(report.findings[0]?.id ?? null)
  const [drawer, setDrawer] = useState<string | null>(null)
  const assessed = report.systems.filter((s) => s.coverage === 'ASSESSED').length
  const visible = activeCategory === 'Overview' ? report.findings : report.findings.filter((f) => f.system === activeCategory)
  const system = report.systems.find((s) => s.system === activeCategory)
  const selected = report.findings.find((f) => f.id === drawer)
  const photos = records.evidence.filter((e) => e.kind === 'PHOTO').length
  const prof = records.evidence.filter((e) => e.verification === 'PROFESSIONALLY_VERIFIED').length
  const base = `/property/${encodeURIComponent(w.property.id)}`

  return (
    <main className="pi-shell">
      <TopBar id={w.property.id} active="Intelligence" />
      <div className="pi-layout">
        <aside className="pi-sidebar">
          <div className="pi-property-mini"><span className="pi-overline">PROPERTY / {w.property.id}</span><h1>{w.property.title}</h1><p>{w.property.location}</p><span className="pi-status"><span /> Report issued {report.issuedAt}</span><SampleTag show={w.isSample} /></div>
          <nav className="pi-category-nav" aria-label="Property systems">
            <span className="pi-overline">INTELLIGENCE LAYER</span>
            {categories.map((c) => <button key={c} className={activeCategory === c ? 'active' : ''} aria-pressed={activeCategory === c} onClick={() => setActiveCategory(c)}>{c}<ChevronDown style={{ transform: 'rotate(-90deg)' }} /></button>)}
          </nav>
          <div className="pi-sidebar-foot"><span className="pi-overline">REVIEWED BY</span><strong>{report.reviewerLabel}</strong><span>{report.basis}</span></div>
        </aside>

        <section className="pi-content">
          <div className="pi-heading-row"><div><span className="pi-overline">PROPERTY INTELLIGENCE / {activeCategory.toUpperCase()}</span><h2>{activeCategory === 'Overview' ? 'A clearer picture of the property.' : `${activeCategory}.`}</h2><p>{system ? `${coverageLabel[system.coverage]}. ${system.note}` : 'Every insight is linked to evidence, with confidence shown at the point of decision.'}</p></div><Link className="pi-outline-button" href={`${base}/report`}><FileText /> Open health report <ArrowUpRight /></Link></div>

          <motion.div className="pi-health-grid" variants={groupReveal} initial="hidden" whileInView="show" viewport={viewportOnce}>
            <motion.article variants={itemReveal} className="pi-card pi-health-card"><div className="pi-card-head"><span className="pi-overline">ASSESSMENT COVERAGE</span><Info aria-label="Coverage, not a health score" /></div><div className="pi-health-main"><div className="pi-score"><CountUp to={assessed} /><small>/{report.systems.length} assessed</small></div><div><strong>{report.decisionSignal}</strong><p>{report.decisionDetail}</p><Confidence band={report.confidence.band} /></div></div><div className="pi-health-meter"><RevealBar style={{ width: `${report.systems.length ? Math.round((assessed / report.systems.length) * 100) : 0}%` }} /></div><div className="pi-card-foot"><span>{report.systems.filter((s) => s.coverage !== 'ASSESSED').map((s) => `${s.system}: ${coverageLabel[s.coverage].toLowerCase()}`).join(' · ') || 'All systems assessed'}</span></div></motion.article>
            <motion.article variants={itemReveal} className="pi-card pi-snapshot-card"><PropertyScan /><div className="pi-card-head"><span className="pi-overline">EVIDENCE SNAPSHOT</span><ShieldCheck /></div><div className="pi-snapshot-number"><CountUp to={report.evidenceCount} /> <small>evidence items</small></div><div className="pi-snapshot-list"><span><FileText /> {report.documentCount} documents</span><span><FolderOpen /> {photos} inspection photos</span><span><Check /> {prof} professionally verified</span></div></motion.article>
          </motion.div>

          <div className="pi-section-heading"><div><span className="pi-overline">FINDINGS / {pad(visible.length)}</span><h3>What needs your attention</h3></div><span className="pi-evidence-note"><ShieldCheck /> Every finding links to evidence</span></div>
          <motion.div className="pi-findings" variants={groupReveal} initial="hidden" whileInView="show" viewport={viewportOnce}>{visible.length ? visible.map((f) => (
            <motion.article variants={itemReveal} className={`pi-finding ${expanded === f.id ? 'expanded' : ''}`} key={f.id}>
              <button className="pi-finding-toggle" aria-expanded={expanded === f.id} onClick={() => setExpanded(expanded === f.id ? null : f.id)}><span className="pi-finding-id">{f.id}</span><span className="pi-finding-title"><strong>{f.title}</strong><small>{f.system} <i /> {severityText[f.severity]} <i /> {verificationLabel[f.verification]}</small></span><Confidence band={f.confidence.band} /><ChevronDown /></button>
              {expanded === f.id && <motion.div className="pi-finding-body" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}><p>{f.summary}</p><div className="pi-finding-evidence"><span><FileText /> {f.evidence.length} supporting evidence item{f.evidence.length === 1 ? '' : 's'} · {f.location}</span><button onClick={() => setDrawer(f.id)}>Explore evidence <ArrowUpRight /></button></div><div className="pi-recommendation"><Sparkles /><div><span className="pi-overline">RECOMMENDATION · {reviewText[f.professionalReview].toUpperCase()}</span><p>{f.recommendation}{f.estimate ? ` Platform estimate ${formatInrRange(f.estimate)} (not a quote).` : ''}</p></div></div></motion.div>}
            </motion.article>
          )) : <div className="pi-empty"><FolderOpen /><strong>No findings in this area</strong><span>{system ? `${coverageLabel[system.coverage]}. Not assessed is not the same as no problem.` : 'No evidence-backed findings were recorded.'}</span></div>}</motion.div>

          <div className="pi-bottom-grid"><article className="pi-card pi-next-card"><div className="pi-card-head"><span className="pi-overline">NEXT ACTIONS</span><ArrowUpRight /></div><h3>Move from insight<br />to decision.</h3><ol>{report.actions.slice(0, 4).map((a) => <li key={a.order}><span>{pad(a.order)}</span><div><strong>{a.title}</strong><small>{a.timing} · {a.type}</small></div></li>)}</ol></article><article className="pi-card pi-docs-card"><div className="pi-card-head"><span className="pi-overline">DOCUMENTS / {pad(records.documents.length)}</span><FileText /></div>{records.documents.slice(0, 2).map((d) => <div className="pi-doc-row" key={d.id}><span className="pi-doc-icon"><FileText /></span><div><strong>{d.type}</strong><small>{d.source}{d.documentDate ? ` · ${d.documentDate}` : ''}</small></div></div>)}{records.missingDocuments.length > 0 && <p className="pi-doc-missing">{records.missingDocuments.length} usually-needed document{records.missingDocuments.length === 1 ? '' : 's'} not received. Document review is not a title guarantee.</p>}<Link className="pi-text-button" href={`${base}/documents`}>View all documents <ArrowUpRight /></Link></article></div>
        </section>
      </div>

      <SideDrawer open={selected !== undefined} onClose={() => setDrawer(null)} backdropClassName="pi-drawer-backdrop" panelClassName="pi-drawer" label="Evidence explorer">{selected && <><button className="pi-drawer-close" onClick={() => setDrawer(null)} aria-label="Close evidence drawer"><X /></button><span className="pi-overline">EVIDENCE EXPLORER / {selected.id}</span><h2>{selected.title}</h2><p className="pi-drawer-lede">{confidenceLabel[selected.confidence.band]}: {selected.confidence.basis}</p>{selected.conclusionChain.map((step) => <div className="pi-source" key={step.label}><span className="pi-overline">{step.label.toUpperCase()}</span><p>{step.text}</p></div>)}{selected.evidence.map((e) => <div className="pi-source" key={e.id}><span className="pi-overline">{e.id} · {e.kind}</span><strong>{e.caption}</strong><p>{verificationLabel[e.verification]} · {e.capturedBy}</p></div>)}<Link className="pi-light-button" href={`/property/${encodeURIComponent(w.property.id)}/evidence`}>Open evidence workspace <ArrowUpRight /></Link></>}</SideDrawer>
    </main>
  )
}
