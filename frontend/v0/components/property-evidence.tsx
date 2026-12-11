'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { PropertySummary } from '@/lib/properties'
import { SideDrawer } from './motion/side-drawer'
import { ChevronRight, Download, FileImage, FileText, Filter, Search, ShieldCheck, X } from 'lucide-react'

const items = [
  { id: 'EV-018', title: 'West elevation moisture mark', type: 'Photo', finding: 'F-04', date: '18 Jun 2026', status: 'Inspector Observed', tone: 'green', note: 'Surface staining is visible below the west-facing sill. Cross-checked against the inspection note.' },
  { id: 'EV-019', title: 'Flashing detail at west sill', type: 'Photo', finding: 'F-04', date: '18 Jun 2026', status: 'AI Detected', tone: 'blue', note: 'The image model identified a likely discontinuity in the flashing. Professional confirmation is pending.' },
  { id: 'EV-024', title: 'Main distribution board', type: 'Photo', finding: 'F-08', date: '19 Jun 2026', status: 'Review Required', tone: 'attention', note: 'Board condition is documented, but load capacity and earthing require a licensed electrician.' },
  { id: 'EV-031', title: 'Kitchen waterproofing certificate', type: 'Document', finding: 'F-12', date: '20 Jun 2026', status: 'Source Checked', tone: 'green', note: 'Certificate supplied by the owner and matched to the renovation invoice.' },
  { id: 'EV-035', title: 'Roof terrace inspection view', type: 'Photo', finding: '—', date: '19 Jun 2026', status: 'Not Assessed', tone: 'gray', note: 'Captured during the inspection. No finding has been attached yet.' },
  { id: 'EV-036', title: 'Drainage test video', type: 'Video', finding: '—', date: '19 Jun 2026', status: 'Incomplete', tone: 'attention', note: 'The upload is present, but the final 12 seconds are missing from the source file.' },
]

// Sample document list kept from the v0 design (not rendered yet).
const _docs = [
  { title: 'Independent inspection report', meta: 'PDF · 18 pages · 19 Jun 2026', status: 'Source Checked', date: '19 Jun 2026', icon: FileText },
  { title: 'Kitchen waterproofing certificate', meta: 'PDF · 2 pages · 20 Jun 2026', status: 'Source Checked', date: '20 Jun 2026', icon: ShieldCheck },
  { title: 'Owner renovation invoice', meta: 'PDF · 1 page · 20 Jun 2026', status: 'Review Required', date: '20 Jun 2026', icon: FileText },
  { title: 'Property tax receipt', meta: 'PDF · 1 page · 12 Jun 2026', status: 'Not Assessed', date: '12 Jun 2026', icon: FileText },
]

function Status({ value, tone }: { value: string; tone?: string }) { return <span className={`evidence-status ${tone ?? value.toLowerCase().replaceAll(' ', '-')}`}><i />{value}</span> }

function Shell({ children, active, property }: { children: React.ReactNode; active: string; property: PropertySummary }) {
  return <main className="pi-shell"><header className="pi-topbar"><Link className="pi-brand" href="/"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link><div className="pi-breadcrumb"><span>Properties</span><ChevronRight /><span>{property.id}</span><ChevronRight /><strong>{active}</strong></div><div className="pi-top-actions"><span className="pi-secure"><ShieldCheck /> Private workspace</span><span className="pi-avatar">AR</span></div></header>{children}</main>
}

export function PropertyEvidence({ property }: { property: PropertySummary }) {
  const [selected, setSelected] = useState<typeof items[number] | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [status, setStatus] = useState('All status')
  const filtered = status === 'All status' ? items : items.filter((item) => item.status === status)
  return <Shell active="Evidence" property={property}><div className="evidence-layout"><aside className="evidence-sidebar"><span className="pi-overline">PROPERTY / {property.id}</span><h1>{property.name}</h1><p>{property.location}</p><span className="pi-status"><span /> Evidence workspace</span><nav><a href={`/property/${property.id}/intelligence`}>Intelligence <ChevronRight /></a><a className="active" href="#gallery">Evidence <ChevronRight /></a><a href={`/property/${property.id}/documents`}>Documents <ChevronRight /></a><a href={`/property/${property.id}/report`}>Health report <ChevronRight /></a></nav><div className="pi-sidebar-foot"><span>LAST UPDATED</span><strong>26 JUN 2026 / 14:32</strong></div></aside><section className="pi-content"><div className="pi-heading-row"><div><span className="pi-overline">EVIDENCE / 36 ITEMS</span><h2>See what the property tells us.</h2><p>A clear record of the photos, documents, and observations behind every finding.</p></div><button className="pi-outline-button"><Download /> Export evidence</button></div><div className="evidence-toolbar"><div className="evidence-search"><Search /><input placeholder="Search evidence" aria-label="Search evidence" /></div><div className="evidence-filters"><Filter /><select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by verification status"><option>All status</option><option>Inspector Observed</option><option>Source Checked</option><option>AI Detected</option><option>Review Required</option><option>Incomplete</option><option>Not Assessed</option></select><button>All types</button><button>All findings</button></div></div><div className="evidence-summary"><span><strong>{filtered.length}</strong> showing</span><span><ShieldCheck /> Evidence linked to report findings</span></div><div id="gallery" className="evidence-gallery">{filtered.map((item) => <button className="evidence-tile" key={item.id} onClick={() => { setSelected(item); setDetailOpen(true) }}><div className={`evidence-thumb ${item.type.toLowerCase()}`}><FileImage /><span>{item.type.toUpperCase()}</span><b>{item.id}</b></div><div className="evidence-tile-copy"><div><span className="pi-overline">{item.finding === '—' ? 'PROPERTY RECORD' : `FINDING ${item.finding}`}</span><Status value={item.status} tone={item.tone} /></div><h3>{item.title}</h3><p>{item.date} <i /> {item.type}</p></div></button>)}</div><div className="evidence-timeline"><span className="pi-overline">EVIDENCE TIMELINE</span><div><span><b>12 JUN</b> Property records added</span><span><b>18 JUN</b> Inspection evidence captured</span><span><b>26 JUN</b> Report assembled</span></div></div></section></div>{selected && <SideDrawer open={detailOpen} onClose={() => setDetailOpen(false)} backdropClassName="pi-drawer-backdrop" panelClassName="pi-drawer evidence-drawer" label="Evidence detail"><button className="pi-drawer-close" onClick={() => setDetailOpen(false)} aria-label="Close evidence detail"><X /></button><span className="pi-overline">EVIDENCE DETAIL / {selected.id}</span><h2>{selected.title}</h2><Status value={selected.status} tone={selected.tone} /><div className={`evidence-large-preview ${selected.type.toLowerCase()}`}><FileImage /><span>{selected.type.toUpperCase()} / {selected.id}</span></div><div className="evidence-metadata"><span><b>Captured</b>{selected.date}</span><span><b>Linked finding</b>{selected.finding === '—' ? 'No finding attached' : selected.finding}</span><span><b>Source</b>Independent inspection</span></div><p className="pi-drawer-lede">{selected.note}</p><button className="pi-light-button">Open original evidence <ChevronRight /></button></SideDrawer>}</Shell>
}

export default PropertyEvidence
