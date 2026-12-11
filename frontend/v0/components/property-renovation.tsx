'use client'

import Link from 'next/link'
import { useState } from 'react'
import { motion } from 'framer-motion'
import { BeforeAfterSlider } from './motion/before-after-slider'
import { groupReveal, itemReveal, viewportOnce } from './motion/variants'
import type { PropertySummary } from '@/lib/properties'
import { ArrowRight, Check, ChevronRight, Clock3, Home, ShieldCheck, Sparkles, Wrench } from 'lucide-react'

const rooms = ['Overview', 'Kitchen', 'Living room', 'Electrical', 'Exterior']
const recommendations = [
  { title: 'Upgrade electrical distribution', reason: 'Property Health identified aging wiring and limited distribution board capacity.', tag: 'Priority review', budget: '₹ 1.2L–₹ 2.4L', timeline: '1–2 weeks', tone: 'coral' },
  { title: 'Repair west elevation envelope', reason: 'Moisture evidence suggests a flashing discontinuity; confirm cause before closing walls.', tag: 'Evidence linked', budget: '₹ 80K–₹ 1.6L', timeline: '2–3 weeks', tone: 'attention' },
  { title: 'Refresh kitchen finishes', reason: 'Existing waterproofing is documented, but the finish package is nearing its service window.', tag: 'Optional', budget: '₹ 3.5L–₹ 5.8L', timeline: '4–6 weeks', tone: 'sage' },
]

function Shell({ children, property }: { children: React.ReactNode; property: PropertySummary }) { return <main className="pi-shell renovation-shell"><header className="pi-topbar"><Link className="pi-brand" href="/"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link><div className="pi-breadcrumb"><span>Properties</span><ChevronRight /><span>{property.id}</span><ChevronRight /><strong>Renovation</strong></div><div className="pi-top-actions"><span className="pi-secure"><ShieldCheck /> Private workspace</span><span className="pi-avatar">AR</span></div></header>{children}</main> }

export function PropertyRenovation({ property }: { property: PropertySummary }) {
  const [room, setRoom] = useState('Overview')
  return <Shell property={property}><div className="renovation-content">
    <div className="renovation-heading"><div><span className="pi-overline">RENOVATION WORKSPACE / {property.id}</span><h1>Make the property<br /><em>work better.</em></h1><p>Turn property health findings into a clearer, more confident renovation plan.</p></div><button className="pi-outline-button"><Sparkles /> Save project brief</button></div>
    <div className="renovation-tabs">{rooms.map(item => <button key={item} className={room === item ? 'active' : ''} onClick={() => setRoom(item)}>{item}</button>)}</div>
    <section className="renovation-hero"><BeforeAfterSlider label="Before and after comparison" initialPosition={52} before={<div className="room-placeholder before-room"><span>BEFORE</span><b>Current condition</b></div>} after={<div className="room-placeholder after-room"><span>AFTER / CONCEPT</span><b>Warmer, safer, simpler</b></div>} /><div className="renovation-hero-copy"><span className="pi-overline">TRANSFORMATION OVERVIEW</span><h2>{room === 'Overview' ? 'A grounded plan for the next chapter.' : `${room}, with the right next move.`}</h2><p>Designed around the property&apos;s real condition, not a generic room moodboard. Review the evidence, choose a scope, then bring in the right professional.</p><div className="renovation-stat-row"><div><strong>₹ 5.5L–₹ 9.8L</strong><span>Indicative project range</span></div><div><strong>6–10 weeks</strong><span>Planning to completion</span></div></div></div></section>
    <div className="renovation-section-head"><div><span className="pi-overline">RECOMMENDATIONS / HEALTH-LINKED</span><h2>Where attention creates value.</h2></div><span className="renovation-note"><Check /> Based on Property Health Report · 26 Jun 2026</span></div>
    <motion.section className="renovation-recs" variants={groupReveal} initial="hidden" whileInView="show" viewport={viewportOnce}>{recommendations.map(rec => <motion.article variants={itemReveal} className="renovation-rec" key={rec.title}><div className={`rec-icon ${rec.tone}`}><Wrench /></div><div className="rec-body"><span className="rec-tag">{rec.tag}</span><h3>{rec.title}</h3><p>{rec.reason}</p><div className="rec-meta"><span><strong>{rec.budget}</strong> estimated budget</span><span><Clock3 /> {rec.timeline}</span></div></div><ArrowRight className="rec-arrow" /></motion.article>)}</motion.section>
    <section className="renovation-lower"><div className="renovation-timeline"><span className="pi-overline">PROJECT TIMELINE</span><h2>From signal to finished room.</h2>{['Confirm scope and professional review', 'Resolve electrical and moisture risks', 'Execute finishes and document the work'].map((step, i) => <div className="timeline-step" key={step}><span>{String(i + 1).padStart(2, '0')}</span><div><strong>{step}</strong><small>{i === 0 ? '1–2 weeks · Next' : i === 1 ? '3–5 weeks · Planned' : '2–3 weeks · Planned'}</small></div></div>)}</div><div className="renovation-services"><span className="pi-overline">RECOMMENDED SERVICES</span><h2>Bring the right eyes in.</h2><p>Professionals are suggested from the findings, not promoted placements.</p><div className="service-card"><Home /><div><strong>Building systems specialist</strong><span>Electrical + envelope review</span></div><ChevronRight /></div><div className="service-card"><ShieldCheck /><div><strong>Renovation documentation</strong><span>Scope, invoices, warranties</span></div><ChevronRight /></div></div></section>
    <div className="renovation-cta"><div><span className="pi-overline">READY WHEN YOU ARE</span><h2>Start with a better brief.</h2><p>Save this plan for professional review. No contractor booking happens here.</p></div><button className="pi-primary-button">Create project brief <ArrowRight /></button></div>
  </div></Shell>
}

export default PropertyRenovation
