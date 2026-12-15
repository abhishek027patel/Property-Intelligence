'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { MissingDocument, PropertyDocument, PropertySummary } from '@pi/domain/property'
import { DOCUMENT_TYPES, documentStatusLabel, type DocumentType } from '@pi/domain/documents'
import { samplePropertyWorkspace } from '@pi/domain/sample'
import { FileText, ShieldCheck, Upload } from 'lucide-react'
import { CUSTOMER_ACCOUNTS } from '@/lib/config'
import { customerAuth, useCustomer } from '@/lib/auth'
import { customerApi, errorText } from '@/lib/api'
import { SAMPLE_PROPERTY_ID, useMyProperties } from '@/lib/data'
import { PropertySidebar, TopBar } from './property-shell'
import { pad } from './property-labels'
import { useSite } from '@/lib/site'
import { AiDocumentSummary } from './ai-document-summary'

function Status({ value }: { value: PropertyDocument['status'] }) { return <span className={`evidence-status ${value === 'PROFESSIONALLY_REVIEWED' || value === 'SOURCE_CHECKED' || value === 'MATCHED' ? 'green' : value === 'ISSUE_IDENTIFIED' || value === 'INCOMPLETE' || value === 'EXPIRED' ? 'attention' : 'gray'}`}><i />{documentStatusLabel[value]}</span> }

/** Property documents (SSOT 21): status per document, what is usually missing, and upload for the owner. */
export default function PropertyDocuments({ id }: { id: string }) {
  const sample = id === SAMPLE_PROPERTY_ID
  const { signedIn } = useCustomer()
  const { rows } = useMyProperties()
  const [data, setData] = useState<{ documents: PropertyDocument[]; missing: MissingDocument[] } | null>(sample ? { documents: samplePropertyWorkspace.records.documents, missing: samplePropertyWorkspace.records.missingDocuments } : null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => customerApi.documents(id).then(setData).catch((e: unknown) => setError(errorText(e))), [id])
  useEffect(() => { if (!sample && CUSTOMER_ACCOUNTS && signedIn) void load() }, [sample, signedIn, load])

  const own = rows?.find((p) => p.id === id)
  const property: PropertySummary | null = sample ? samplePropertyWorkspace.property : own ? { id: own.id, title: own.title, location: own.location, type: own.type } : null

  if (!sample && (!CUSTOMER_ACCOUNTS || !signedIn)) {
    return <main className="pi-shell"><TopBar id={id} active="Documents" /><section className="v0-state"><span className="pi-overline">PRIVATE PROPERTY</span><h1>Sign in to see the documents.</h1>{CUSTOMER_ACCOUNTS && <button className="pi-light-button" onClick={() => void customerAuth.signIn()}>Sign in</button>}</section></main>
  }
  return <main className="pi-shell"><TopBar id={id} active="Documents" /><div className="evidence-layout">{property ? <PropertySidebar property={property} isSample={sample} lastUpdated={null} active="Documents" status="Document workspace" /> : <aside className="evidence-sidebar"><span className="pi-overline">PROPERTY / {id}</span></aside>}<section className="pi-content"><div className="pi-heading-row"><div><span className="pi-overline">DOCUMENTS / {pad(data?.documents.length ?? 0)} FILES</span><h2>The paper trail, made clear.</h2><p>Status and context for every record. Document review is not a legal title guarantee.</p></div></div>
    {error && <p className="v0-alert" role="alert">{error}</p>}
    {data && <section className="document-health"><div><span className="pi-overline">USUALLY NEEDED FOR A RESALE PURCHASE</span><strong>{data.missing.length === 0 ? 'All received' : `${data.missing.length} not received`}</strong><p>{data.missing.length ? data.missing.map((m) => m.type).join(', ') : 'Every document we usually expect has been received.'}</p></div><div className="document-health-note"><ShieldCheck /> <span>Source-checked documents can support report findings.</span></div></section>}
    {!sample && own && <UploadForm propertyId={id} onDone={() => void load()} />}
    <div className="pi-section-heading"><div><span className="pi-overline">DOCUMENT LIBRARY</span><h3>All property records</h3></div></div>
    {data && data.documents.length === 0 && <div className="v0-empty"><strong>No documents yet</strong>Upload the sale deed, encumbrance certificate and other records you have.</div>}
    <div id="documents" className="document-list">{data?.documents.map((d) => <article className="document-card" key={d.id}><div className="document-icon"><FileText /></div><div className="document-copy"><h3>{d.type}</h3><p>{d.source} <i /> Extraction: {d.extraction.toLowerCase()}{d.note ? ` · ${d.note}` : ''}</p><Status value={d.status} />{d.aiSummary && <AiDocumentSummary summary={d.aiSummary} />}</div><div className="document-date"><span>DATED</span><b>{d.documentDate ?? 'Not dated'}</b></div></article>)}</div>
    {data && data.missing.length > 0 && <section className="document-timeline"><span className="pi-overline">STILL TO COLLECT</span><div className="document-events">{data.missing.map((m) => <span key={m.type}><strong>{m.type}</strong><small>{m.why}</small></span>)}</div></section>}
  </section></div></main>
}

function UploadForm({ propertyId, onDone }: { propertyId: string; onDone: () => void }) {
  const [type, setType] = useState<DocumentType>('Sale deed')
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const uploadsOn = useSite()?.features.documentUploads ?? true
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const f = file.current?.files?.[0]
    if (!f) return setMessage({ ok: false, text: 'Choose a PDF, JPG or PNG file.' })
    setBusy(true)
    setMessage(null)
    try {
      await customerApi.uploadDocument(propertyId, type, f, date || null)
      setMessage({ ok: true, text: `${type} uploaded. Our team reviews it next.` })
      if (file.current) file.current.value = ''
      onDone()
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) })
    } finally {
      setBusy(false)
    }
  }
  if (!uploadsOn) return <p className="v0-ok" role="status">Document uploads are paused for now. Please try again later.</p>
  return <form className="v0-upload" onSubmit={(e) => void submit(e)}><span className="pi-overline">ADD A DOCUMENT</span><label>Type<select value={type} onChange={(e) => setType(e.target.value as DocumentType)}>{DOCUMENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label><label>Document date (optional)<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><label>File (PDF, JPG or PNG, up to 25 MB)<input ref={file} type="file" accept="application/pdf,image/jpeg,image/png" required /></label><button className="pi-light-button" disabled={busy}><Upload /> {busy ? 'Uploading…' : 'Upload'}</button>{message && <p className={message.ok ? 'v0-ok' : 'v0-alert'} role="status">{message.text}</p>}</form>
}
