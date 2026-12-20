'use client'

import Link from 'next/link'
import { useState } from 'react'
import { motion } from 'framer-motion'
import type { PassportEvent, PropertyWorkspace } from '@pi/domain/property'
import { formatInr } from '@pi/domain/trust'
import { formatDate } from '@pi/domain/format'
import { ArrowUpRight, CalendarDays, ChevronDown, FileText, Hammer, ShieldCheck, Wrench } from 'lucide-react'
import { CountUp } from './motion/count-up'
import { easeOutExpo, viewportOnce } from './motion/variants'
import { PropertySidebar, TopBar, WithWorkspace } from './property-shell'
import { pad, recordVerificationText } from './property-labels'
import { PassportEntryForm } from './passport-entry-form'
import { PassportCorrections, PassportShares } from './passport-sharing'
import { customerApi } from '@/lib/api'

const icon: Record<PassportEvent['kind'], typeof ShieldCheck> = { Construction: Hammer, Transaction: FileText, Renovation: Wrench, Repair: Wrench, Maintenance: Wrench, Warranty: ShieldCheck, Inspection: ShieldCheck, Report: FileText }

export function PropertyPassport({ id }: { id: string }) {
  return <WithWorkspace id={id} active="Passport">{(w) => <PassportView w={w} />}</WithWorkspace>
}

function PassportView({ w }: { w: PropertyWorkspace }) {
  // Owner entries change after the report: keep a local copy that refreshes after an add or withdrawal.
  const [passport, setPassport] = useState(w.records.passport)
  const refresh = () => void customerApi.workspace(w.property.id).then((next) => setPassport(next.records.passport)).catch(() => undefined)
  const events = [...passport].sort((a, b) => b.date.localeCompare(a.date))
  const [open, setOpen] = useState(0)
  const assessed = w.report.systems.filter((s) => s.coverage === 'ASSESSED').length
  const inspections = events.filter((e) => e.kind === 'Inspection').length
  const projects = events.filter((e) => e.kind === 'Renovation' || e.kind === 'Repair').length
  const warranties = events.filter((e) => e.warranty).length
  const oldest = events[events.length - 1]?.date
  return <main className="pi-shell passport-shell"><TopBar id={w.property.id} active="Passport" /><div className="passport-layout"><PropertySidebar workspace={w} active="Passport" status="Passport active" /><section className="passport-content">
    <div className="passport-heading"><div><span className="pi-overline">PROPERTY PASSPORT / LIVING RECORD</span><h2>The property, <em>over time.</em></h2><p>What has happened here, who recorded it and how it was verified. Owner-reported is not the same as verified.</p></div></div>
    <div className="passport-identity"><div><span className="pi-overline">PROPERTY ID</span><strong>{w.property.id}</strong><small>{w.property.type} · {w.property.location}</small></div><div className="passport-updated"><span>FIRST RECORD</span><b>{oldest ?? 'None yet'}</b></div></div>
    <div className="passport-metrics"><div><span>ASSESSED</span><strong><CountUp to={assessed} /><small>/{w.report.systems.length}</small></strong><b>{w.report.findings.length} findings</b></div><div><span>EVIDENCE</span><strong><CountUp to={w.report.evidenceCount} /></strong><b>Linked to findings</b></div><div><span>DOCUMENTS</span><strong><CountUp to={w.records.documents.length} /></strong><b>{w.records.missingDocuments.length} usually needed missing</b></div><div><span>INSPECTIONS</span><strong><CountUp to={inspections} /></strong><b>On record</b></div><div><span>PROJECTS</span><strong><CountUp to={projects} /></strong><b>Repairs and renovations</b></div><div><span>WARRANTIES</span><strong><CountUp to={warranties} /></strong><b>Recorded with events</b></div></div>
    <div id="timeline" className="passport-timeline-head"><div><span className="pi-overline">PROPERTY HISTORY / {pad(events.length)} EVENTS</span><h3>A record you can return to.</h3></div><span className="passport-key"><i className="verified" /> Verified or recorded <i className="open" /> Owner reported</span></div>
    {events.length === 0 && <div className="v0-empty"><strong>No history yet</strong>Events are added when a report is delivered and as work is recorded.</div>}
    <div className="passport-timeline">{events.map((event, index) => { const Icon = icon[event.kind]; const expanded = open === index; return <motion.article initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={viewportOnce} transition={{ duration: 0.5, delay: index * 0.06, ease: easeOutExpo }} className={`passport-event ${expanded ? 'expanded' : ''}`} key={event.id}><button className="passport-event-trigger" onClick={() => setOpen(expanded ? -1 : index)} aria-expanded={expanded}><div className="passport-event-date"><span>{formatDate(event.date)}</span><i className={event.verification === 'OWNER_REPORTED' ? 'open' : 'verified'} /></div><div className="passport-event-icon"><Icon /></div><div className="passport-event-copy"><span>{event.kind.toUpperCase()}</span><h4>{event.title}</h4><p>{recordVerificationText[event.verification]}{event.provider ? ` · ${event.provider}` : ''}</p></div><ChevronDown className="passport-chevron" /></button>{expanded && <div className="passport-event-detail"><div className="passport-detail-grid"><span>PROVIDER<strong>{event.provider ?? 'Not recorded'}</strong></span><span>ACTUAL COST<strong>{event.actualCost === null ? 'Not recorded' : `${formatInr(event.actualCost)}${event.verification === 'OWNER_REPORTED' ? ' (owner reported)' : ''}`}</strong></span><span>VERIFICATION<strong>{recordVerificationText[event.verification]}</strong></span><span>WARRANTY<strong>{event.warranty ?? 'None recorded'}</strong></span></div>{event.documents.length > 0 && <p>Documents: {event.documents.join(', ')}</p>}{event.corrections?.map((c) => <p key={c.acceptedAt} className="v0-correction"><b>Corrected {formatDate(c.acceptedAt)}:</b> {c.text}</p>)}{event.evidenceCount > 0 && <Link href={`/property/${encodeURIComponent(w.property.id)}/evidence`}>{event.evidenceCount} supporting evidence item{event.evidenceCount === 1 ? '' : 's'} <ArrowUpRight /></Link>}</div>}</motion.article> })}</div>
    {!w.isSample && <><PassportEntryForm propertyId={w.property.id} documents={w.records.documents} ownEntries={events.filter((e) => e.ownerEntry)} onChanged={refresh} /><PassportShares propertyId={w.property.id} /><PassportCorrections propertyId={w.property.id} events={events} documents={w.records.documents} onChanged={refresh} /></>}
    <div className="passport-footer-note"><CalendarDays /><span>New events append here without rewriting the history.</span></div>
  </section></div></main>
}

export default PropertyPassport
