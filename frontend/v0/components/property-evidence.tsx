'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import type { EvidenceRecord, PropertyWorkspace } from '@pi/domain/property'
import { verificationLabel, type VerificationLevel } from '@pi/domain/trust'
import { formatDate } from '@pi/domain/format'
import { ChevronRight, FileImage, Filter, Search, ShieldCheck, X } from 'lucide-react'
import { customerApi } from '@/lib/api'
import { SideDrawer } from './motion/side-drawer'
import { PropertySidebar, TopBar, WithWorkspace } from './property-shell'

const tone: Record<VerificationLevel, string> = { AI_DETECTED: 'blue', EVIDENCE_RECORDED: 'gray', INSPECTOR_OBSERVED: 'green', PROFESSIONALLY_VERIFIED: 'green' }

function Status({ level }: { level: VerificationLevel }) { return <span className={`evidence-status ${tone[level]}`}><i />{verificationLabel[level]}</span> }

/** The stored photo or video, loaded with the customer's token when the detail opens (sample evidence has no file). */
function Photo({ item }: { item: EvidenceRecord }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!item.contentPath) return
    let objectUrl: string | null = null
    customerApi.file(item.contentPath).then((blob) => { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) }).catch(() => setUrl(null))
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [item.contentPath])
  // eslint-disable-next-line jsx-a11y/media-has-caption -- inspection evidence clip with no speech; the finding text beside it describes what it shows
  if (url && item.kind === 'VIDEO') return <video src={url} controls preload="metadata" className="v0-evidence-photo" aria-label={item.caption} />
  // eslint-disable-next-line @next/next/no-img-element -- authenticated blob URL; next/image cannot load it
  return url ? <img src={url} alt={item.caption} className="v0-evidence-photo" /> : <div className={`evidence-large-preview ${item.kind.toLowerCase()}`}><FileImage /><span>{item.kind} / {item.id}</span></div>
}

export function PropertyEvidence({ id }: { id: string }) {
  return <WithWorkspace id={id} active="Evidence">{(w) => <EvidenceView w={w} />}</WithWorkspace>
}

function EvidenceView({ w }: { w: PropertyWorkspace }) {
  const items = w.records.evidence
  const [selected, setSelected] = useState<EvidenceRecord | null>(null)
  const [status, setStatus] = useState<VerificationLevel | 'ALL'>('ALL')
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => items.filter((i) => (status === 'ALL' || i.verification === status) && `${i.id} ${i.caption} ${i.location} ${i.relatedFindingId ?? ''}`.toLowerCase().includes(query.toLowerCase())), [items, status, query])
  const findingTitle = (fid: string | null) => (fid ? w.report.findings.find((f) => f.id === fid)?.title ?? fid : null)
  return <main className="pi-shell"><TopBar id={w.property.id} active="Evidence" /><div className="evidence-layout"><PropertySidebar workspace={w} active="Evidence" status="Evidence workspace" /><section className="pi-content"><div className="pi-heading-row"><div><span className="pi-overline">EVIDENCE / {items.length} ITEMS</span><h2>See what the property tells us.</h2><p>The photos, measurements and documents behind every finding. AI-detected is not professionally verified.</p></div></div><div className="evidence-toolbar"><div className="evidence-search"><Search /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search evidence" aria-label="Search evidence" /></div><div className="evidence-filters"><Filter /><select value={status} onChange={(e) => setStatus(e.target.value as VerificationLevel | 'ALL')} aria-label="Filter by verification"><option value="ALL">All verification levels</option>{(Object.keys(verificationLabel) as VerificationLevel[]).map((v) => <option key={v} value={v}>{verificationLabel[v]}</option>)}</select></div></div><div className="evidence-summary"><span><strong>{filtered.length}</strong> showing</span><span><ShieldCheck /> Linked to report findings</span></div>{filtered.length === 0 && <div className="v0-empty"><strong>No evidence matches</strong>Change the search or the verification filter.</div>}<div id="gallery" className="evidence-gallery">{filtered.map((item) => <button className="evidence-tile" key={item.id} onClick={() => setSelected(item)}><div className={`evidence-thumb ${item.kind.toLowerCase()}`}><FileImage /><span>{item.kind}</span><b>{item.id}</b></div><div className="evidence-tile-copy"><div><span className="pi-overline">{item.relatedFindingId ? `FINDING ${item.relatedFindingId}` : 'PROPERTY RECORD'}</span><Status level={item.verification} /></div><h3>{item.caption}</h3><p>{formatDate(item.capturedAt)} <i /> {item.location}</p></div></button>)}</div></section></div><SideDrawer open={selected !== null} onClose={() => setSelected(null)} backdropClassName="pi-drawer-backdrop" panelClassName="pi-drawer evidence-drawer" label="Evidence detail">{selected && <><button className="pi-drawer-close" onClick={() => setSelected(null)} aria-label="Close evidence detail"><X /></button><span className="pi-overline">EVIDENCE DETAIL / {selected.id}</span><h2>{selected.caption}</h2><Status level={selected.verification} /><Photo item={selected} /><div className="evidence-metadata"><span><b>Captured</b>{formatDate(selected.capturedAt)}</span><span><b>By</b>{selected.capturedBy}</span><span><b>Location</b>{selected.location}</span><span><b>Linked finding</b>{findingTitle(selected.relatedFindingId) ?? 'No finding attached'}</span>{selected.reading && <span><b>{selected.reading.label}</b>{selected.reading.value}</span>}</div>{selected.relatedFindingId && <Link className="pi-light-button" href={`/property/${encodeURIComponent(w.property.id)}/report#${selected.relatedFindingId}`}>Open the finding <ChevronRight /></Link>}</>}</SideDrawer></main>
}

export default PropertyEvidence
