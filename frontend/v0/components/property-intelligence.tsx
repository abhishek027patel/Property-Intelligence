'use client'

import Link from 'next/link'
import { useState } from 'react'
import { motion } from 'framer-motion'
import { CountUp } from './motion/count-up'
import { PropertyScan } from './motion/property-scan'
import { RevealBar } from './motion/reveal-bar'
import { SideDrawer } from './motion/side-drawer'
import { groupReveal, itemReveal, viewportOnce } from './motion/variants'
import type { PropertySummary } from '@/lib/properties'
import { ArrowUpRight, Check, ChevronDown, ChevronRight, ClipboardList, FileText, FolderOpen, Info, LockKeyhole, Search, ShieldCheck, Sparkles, X } from 'lucide-react'

const findings = [
  { id: 'F-04', title: 'Possible moisture intrusion', category: 'Exterior', severity: 'Medium concern', confidence: 78, evidence: 6, summary: 'Discoloration and elevated moisture readings suggest localized water ingress near the west-facing wall.', source: 'Inspection image 04.12', recommendation: 'Inspect flashing and reseal the west elevation before the next monsoon.' },
  { id: 'F-08', title: 'Electrical system nearing end-of-life', category: 'Electrical', severity: 'Review needed', confidence: 84, evidence: 8, summary: 'The distribution board and several circuits appear original to the 2018 build.', source: 'Electrical inspection note 02.03', recommendation: 'Request a licensed electrician review the board, earthing, and load capacity.' },
  { id: 'F-12', title: 'Kitchen renovation is documented', category: 'Interior', severity: 'Low concern', confidence: 92, evidence: 4, summary: 'Invoices and contractor records support the stated 2021 kitchen renovation.', source: 'Contractor invoice 2021-06', recommendation: 'Retain the waterproofing and appliance warranties with the property records.' },
]

const categories = ['Overview', 'Structure', 'Electrical', 'Plumbing', 'Interior', 'Exterior', 'Documents']

function Confidence({ value }: { value: number }) {
  return <span className="pi-confidence"><span className="pi-confidence-dot" /> {value >= 85 ? 'High' : value >= 70 ? 'Medium' : 'Low'} confidence</span>
}

export function PropertyIntelligence({ property }: { property: PropertySummary }) {
  const [activeCategory, setActiveCategory] = useState('Overview')
  const [expanded, setExpanded] = useState<string | null>('F-04')
  const [drawer, setDrawer] = useState<string | null>(null)

  const visibleFindings = activeCategory === 'Overview' ? findings : findings.filter((finding) => finding.category === activeCategory)

  return (
    <main className="pi-shell">
      <header className="pi-topbar">
        <Link className="pi-brand" href="/"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link>
        <div className="pi-breadcrumb"><span>Properties</span><ChevronRight /><strong>{property.id}</strong></div>
        <div className="pi-top-actions"><span className="pi-secure"><LockKeyhole /> Private workspace</span><button className="pi-icon-button" aria-label="Search"><Search /></button><div className="pi-avatar">AR</div></div>
      </header>

      <div className="pi-layout">
        <aside className="pi-sidebar">
          <div className="pi-property-mini"><span className="pi-overline">PROPERTY / {property.id}</span><h1>{property.name}</h1><p>{property.location}</p><span className="pi-status"><span /> Analysis complete</span></div>
          <nav className="pi-category-nav" aria-label="Property intelligence sections">
            <span className="pi-overline">INTELLIGENCE LAYER</span>
            {categories.map((category) => <button key={category} className={activeCategory === category ? 'active' : ''} onClick={() => setActiveCategory(category)}>{category}<ChevronRight /></button>)}
          </nav>
          <div className="pi-sidebar-foot"><span className="pi-overline">LAST ANALYZED</span><strong>26 JUN 2026 / 14:32</strong><span>v2.4 intelligence engine</span></div>
        </aside>

        <section className="pi-content">
          <div className="pi-heading-row"><div><span className="pi-overline">PROPERTY INTELLIGENCE / {activeCategory.toUpperCase()}</span><h2>{activeCategory === 'Overview' ? 'A clearer picture of the property.' : `${activeCategory} intelligence.`}</h2><p>Every insight is linked to evidence, with confidence shown at the point of decision.</p></div><button className="pi-outline-button"><ClipboardList /> Export report <ArrowUpRight /></button></div>

          <motion.div className="pi-health-grid" variants={groupReveal} initial="hidden" whileInView="show" viewport={viewportOnce}>
            <motion.article variants={itemReveal} className="pi-card pi-health-card"><div className="pi-card-head"><span className="pi-overline">PROPERTY HEALTH</span><Info /></div><div className="pi-health-main"><div className="pi-score"><CountUp to={5} /><small>/6 assessed</small></div><div><strong>Good, with attention required</strong><p>Based on 36 evidence items across 6 categories.</p><Confidence value={86} /></div></div><div className="pi-health-meter"><RevealBar style={{ width: '83%' }} /></div><div className="pi-card-foot"><span>Previous analysis <b>79</b></span><span>Updated today</span></div></motion.article>
            <motion.article variants={itemReveal} className="pi-card pi-snapshot-card"><PropertyScan /><div className="pi-card-head"><span className="pi-overline">EVIDENCE SNAPSHOT</span><ShieldCheck /></div><div className="pi-snapshot-number"><CountUp to={36} /> <small>items reviewed</small></div><div className="pi-snapshot-list"><span><FileText /> 14 documents</span><span><FolderOpen /> 16 inspection images</span><span><Check /> 6 professional notes</span></div></motion.article>
          </motion.div>

          <div className="pi-section-heading"><div><span className="pi-overline">FINDINGS / {visibleFindings.length.toString().padStart(2, '0')}</span><h3>What needs your attention</h3></div><span className="pi-evidence-note"><ShieldCheck /> No unsupported claims</span></div>
          <motion.div className="pi-findings" variants={groupReveal} initial="hidden" whileInView="show" viewport={viewportOnce}>{visibleFindings.length ? visibleFindings.map((finding) => <motion.article variants={itemReveal} className={`pi-finding ${expanded === finding.id ? 'expanded' : ''}`} key={finding.id}><button className="pi-finding-toggle" onClick={() => setExpanded(expanded === finding.id ? null : finding.id)}><span className="pi-finding-id">{finding.id}</span><span className="pi-finding-title"><strong>{finding.title}</strong><small>{finding.category} <i /> {finding.severity}</small></span><Confidence value={finding.confidence} /><ChevronDown /></button>{expanded === finding.id && <motion.div className="pi-finding-body" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}><p>{finding.summary}</p><div className="pi-finding-evidence"><span><FileText /> {finding.evidence} supporting evidence items</span><button onClick={() => setDrawer(finding.id)}>Explore evidence <ArrowUpRight /></button></div><div className="pi-recommendation"><Sparkles /><div><span className="pi-overline">RECOMMENDATION</span><p>{finding.recommendation}</p></div></div></motion.div>}</motion.article>) : <div className="pi-empty"><FolderOpen /><strong>No findings in this category</strong><span>We did not identify evidence-backed findings here.</span></div>}</motion.div>

          <div className="pi-bottom-grid"><article className="pi-card pi-next-card"><div className="pi-card-head"><span className="pi-overline">NEXT ACTIONS</span><ArrowUpRight /></div><h3>Move from insight<br />to decision.</h3><ol><li><span>01</span><div><strong>Review the 2 medium concerns</strong><small>Electrical and exterior evidence</small></div></li><li><span>02</span><div><strong>Request missing records</strong><small>Roof waterproofing certificate</small></div></li><li><span>03</span><div><strong>Share with your advisor</strong><small>Generate a decision brief</small></div></li></ol></article><article className="pi-card pi-docs-card"><div className="pi-card-head"><span className="pi-overline">DOCUMENTS / 14</span><FileText /></div><div className="pi-doc-row"><span className="pi-doc-icon"><FileText /></span><div><strong>Property inspection report</strong><small>18 pages · 24 Jun 2026</small></div><Confidence value={98} /></div><div className="pi-doc-row"><span className="pi-doc-icon"><FileText /></span><div><strong>Renovation invoices</strong><small>4 files · 2021—2024</small></div><Confidence value={92} /></div><button className="pi-text-button">View all documents <ArrowUpRight /></button></article></div>
        </section>
      </div>

      <SideDrawer open={drawer !== null} onClose={() => setDrawer(null)} backdropClassName="pi-drawer-backdrop" panelClassName="pi-drawer" label="Evidence explorer"><button className="pi-drawer-close" onClick={() => setDrawer(null)} aria-label="Close evidence drawer"><X /></button><span className="pi-overline">EVIDENCE EXPLORER / {drawer}</span><h2>{findings.find((item) => item.id === drawer)?.title}</h2><p className="pi-drawer-lede">The claim is supported by the following source material.</p><div className="pi-preview"><div><FileText /><span>INSPECTION IMAGE<br /><b>04.12</b></span></div><div className="pi-preview-lines"><i /><i /><i /><i /></div></div><div className="pi-source"><span className="pi-overline">SOURCE / ON RECORD</span><strong>{findings.find((item) => item.id === drawer)?.source}</strong><p>Captured during the independent inspection and cross-checked against the submitted property records.</p><Confidence value={findings.find((item) => item.id === drawer)?.confidence ?? 0} /></div><button className="pi-light-button">Open original evidence <ArrowUpRight /></button></SideDrawer>
    </main>
  )
}
