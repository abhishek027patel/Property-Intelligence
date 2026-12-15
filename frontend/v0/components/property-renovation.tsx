'use client'

import Link from 'next/link'
import { useState } from 'react'
import { motion } from 'framer-motion'
import type { PropertyWorkspace } from '@pi/domain/property'
import { formatInrRange, sumRanges } from '@pi/domain/trust'
import { ArrowRight, Check, Clock3, Wrench } from 'lucide-react'
import { BeforeAfterSlider } from './motion/before-after-slider'
import { groupReveal, itemReveal, viewportOnce } from './motion/variants'
import { SampleTag, TopBar, WithWorkspace } from './property-shell'
import { bandWord } from './property-labels'

export function PropertyRenovation({ id }: { id: string }) {
  return <WithWorkspace id={id} active="Renovation">{(w) => <RenovationView w={w} />}</WithWorkspace>
}

function RenovationView({ w }: { w: PropertyWorkspace }) {
  const scopes = w.records.transformations
  const rooms = ['Overview', ...scopes.map((s) => s.room)]
  const [room, setRoom] = useState('Overview')
  const visible = room === 'Overview' ? scopes : scopes.filter((s) => s.room === room)
  const current = room === 'Overview' ? null : scopes.find((s) => s.room === room)
  const total = scopes.length ? sumRanges(scopes.map((s) => s.estimate)) : null
  return <main className="pi-shell renovation-shell"><TopBar id={w.property.id} active="Renovation" /><div className="renovation-content">
    <div className="renovation-heading"><div><span className="pi-overline">RENOVATION WORKSPACE / {w.property.id}</span><h1>Make the property<br /><em>work better.</em></h1><p>Scopes start from the report&apos;s findings. Concept visuals are illustrative, not designs or quotes.</p><SampleTag show={w.isSample} /></div><Link className="pi-outline-button" href={`/property/${encodeURIComponent(w.property.id)}/intelligence`}>Back to intelligence</Link></div>
    <div className="renovation-tabs">{rooms.map((r) => <button key={r} className={room === r ? 'active' : ''} aria-pressed={room === r} onClick={() => setRoom(r)}>{r}</button>)}</div>
    <section className="renovation-hero"><BeforeAfterSlider label="Before and concept comparison (illustrative)" initialPosition={52} before={<div className="room-placeholder before-room"><span>BEFORE</span><b>Current condition</b></div>} after={<div className="room-placeholder after-room"><span>AFTER / CONCEPT</span><b>Illustrative only</b></div>} /><div className="renovation-hero-copy"><span className="pi-overline">TRANSFORMATION OVERVIEW</span><h2>{current ? current.headline : 'A grounded plan for the next chapter.'}</h2><p>{current ? current.description : 'Built around the property’s recorded condition. Review the evidence, choose a scope, then bring in the right professional.'}</p><div className="renovation-stat-row"><div><strong>{current ? formatInrRange(current.estimate) : total ? formatInrRange(total) : 'Not available'}</strong><span>Platform estimate (not a quote)</span></div><div><strong>{current ? current.timeline : `${scopes.length} scope${scopes.length === 1 ? '' : 's'}`}</strong><span>{current ? `${bandWord[current.scopeConfidence.band]} scope confidence` : 'From the report'}</span></div></div></div></section>
    <div className="renovation-section-head"><div><span className="pi-overline">SCOPES / HEALTH-LINKED</span><h2>Where attention creates value.</h2></div><span className="renovation-note"><Check /> Based on the report issued {w.report.issuedAt}</span></div>
    {visible.length === 0 && <div className="v0-empty"><strong>No renovation scopes yet</strong>Scopes are prepared from report findings when there is something worth planning.</div>}
    <motion.section className="renovation-recs" variants={groupReveal} initial="hidden" whileInView="show" viewport={viewportOnce}>{visible.map((s) => <motion.article variants={itemReveal} className="renovation-rec" key={`${s.room}-${s.headline}`}><div className="rec-icon sage"><Wrench /></div><div className="rec-body"><span className="rec-tag">{s.linkedFindingId ? `Linked to ${s.linkedFindingId}` : 'Optional'}</span><h3>{s.headline}</h3><p>{s.description}{s.prerequisite ? ` First: ${s.prerequisite}` : ''}</p><div className="rec-meta"><span><strong>{formatInrRange(s.estimate)}</strong> platform estimate</span><span><Clock3 /> {s.timeline}</span></div></div><ArrowRight className="rec-arrow" /></motion.article>)}</motion.section>
    {current && <section className="renovation-lower"><div className="renovation-timeline"><span className="pi-overline">STEPS</span><h2>From signal to finished room.</h2>{current.steps.map((step, i) => <div className="timeline-step" key={step.title}><span>{String(i + 1).padStart(2, '0')}</span><div><strong>{step.title}</strong><small>{step.status} · {step.text}</small></div></div>)}</div></section>}
    <div className="renovation-cta"><div><span className="pi-overline">NO BOOKING HAPPENS HERE</span><h2>Start with a better brief.</h2><p>Take these scopes to a professional. Contractor booking is not part of this service yet.</p></div></div>
  </div></main>
}

export default PropertyRenovation
