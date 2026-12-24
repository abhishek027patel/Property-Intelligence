'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { PropertyWorkspace } from '@pi/domain/property'
import { formatDate } from '@pi/domain/format'
import { formatInrRange } from '@pi/domain/trust'
import { actualCostInr, CATEGORIES_FOR_SYSTEM, formatRupees, MAX_SHARED_PHOTOS, PROJECT_STATUS_LABELS, QUOTE_REQUEST_STATUS_LABELS, VENDOR_STATE_LABELS, type CustomerQuote, type CustomerQuoteRequest, type Project, type ProjectAction, type ServiceCategory, type VendorStates } from '@pi/domain/vendors'
import { sampleQuoteRequest } from '@pi/domain/sample-quotes'
import { customerApi, errorText } from '@/lib/api'

const paidText = (p: Project) => {
  const paid = actualCostInr(p)
  return paid === null ? 'nothing yet' : formatRupees(paid)
}

type Say = (text: string, ok: boolean) => void

const AGAINST: Record<NonNullable<CustomerQuote['againstEstimate']>, string> = { below: 'Below the platform estimate', within: 'Within the platform estimate', above: 'Above the platform estimate' }
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)

/** The five vendor states, each separate (SSOT 37). */
function States({ s }: { s: VendorStates | null }) {
  if (!s) return null
  const rows: [string, string][] = [
    [VENDOR_STATE_LABELS.registered, 'Yes'],
    [VENDOR_STATE_LABELS.verified, s.verified.yes ? 'Business checked by staff' : 'Not checked yet'],
    [VENDOR_STATE_LABELS.licensed, s.licensed.categories.join(', ') || 'No licence on record'],
    [VENDOR_STATE_LABELS.platformApproved, s.platformApproved.yes ? 'Yes' : 'No'],
    [VENDOR_STATE_LABELS.historicallyVerified, `${s.historicallyVerified.confirmedCompletions} of ${s.historicallyVerified.needed} confirmed jobs`],
  ]
  return <dl className="vq-states">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}

function Request({ r, live, say }: { r: CustomerQuoteRequest; live: boolean; say: Say }) {
  const open = r.status === 'OPEN'
  const accept = async (q: CustomerQuote) => {
    if (!window.confirm(`Accept ${q.vendorName}'s quote of ${formatRupees(q.totalInr)}? They will receive your name and the phone number and e-mail you booked with. The other quotes are declined.`)) return
    try { await customerApi.acceptQuote(r.id, q.id); say(`You accepted ${q.vendorName}'s quote. They can now contact you.`, true) } catch (e) { say(errorText(e), false) }
  }
  const close = async () => {
    try { await customerApi.closeQuoteRequest(r.id, ''); say('Request closed.', true) } catch (e) { say(errorText(e), false) }
  }
  return <article className="cost-panel vq-panel">
    <div className="panel-title"><div><span className="pi-overline">{r.id} · {r.category}{r.findingId ? ` · ${r.findingId}` : ''}</span><h3>{r.title}</h3></div>{!live && <span className="v0-sample-tag">SAMPLE DATA</span>}</div>
    <p className="panel-text">{QUOTE_REQUEST_STATUS_LABELS[r.status]} · {r.invitedCount} vendors invited · {open ? `open until ${formatDate(r.expiresAt)}` : `asked ${formatDate(r.createdAt)}`}{r.estimate ? ` · platform estimate ${formatInrRange(r.estimate)}` : ''}</p>
    <div className="review-callout"><div><strong>How to read these quotes</strong><span>{r.disclosure}</span></div></div>
    {r.quotes.length === 0 ? <p className="panel-text">No quotes yet.</p> : <div className="vq-grid">{r.quotes.map((q) => <div className="vq-quote" key={q.id}>
      <div className="panel-title"><div><span className="pi-overline">Vendor quote · v{q.version}</span><h3>{q.vendorName}</h3></div><strong className="estimate-range">{formatRupees(q.totalInr)}</strong></div>
      <p className="panel-text">{q.gstIncluded ? 'Including GST' : 'GST extra'}{q.againstEstimate && r.estimate ? ` · ${AGAINST[q.againstEstimate]}` : ''} · starts within {q.startWithinDays} days · about {q.durationDays} days · valid until {formatDate(q.validUntil)} · {q.warrantyMonths > 0 ? `${q.warrantyMonths}-month warranty: ${q.warrantyTerms}` : 'no warranty offered'}</p>
      {q.lines.map((l) => <div className="ownership-row vq-line" key={l.description}><span /><strong>{l.description}</strong><b>{formatRupees(l.amountInr)}</b></div>)}
      <States s={q.vendorStates} />
      {q.status === 'ACCEPTED' && <p className="v0-ok">You accepted this quote.</p>}
      {live && open && q.status === 'SUBMITTED' && !q.vendorStates?.platformApproved.yes && <p className="panel-text">This vendor cannot take on work through us right now.</p>}
      {live && open && q.status === 'SUBMITTED' && q.vendorStates?.platformApproved.yes && <button type="button" className="pi-outline-button" onClick={() => void accept(q)}>Accept this quote</button>}
    </div>)}</div>}
    {live && open && <button type="button" className="pi-outline-button" onClick={() => void close()}>Close this request</button>}
  </article>
}

function Ask({ w, taken, say }: { w: PropertyWorkspace; taken: Set<string>; say: Say }) {
  const eligible = w.report.findings.filter((f) => CATEGORIES_FOR_SYSTEM[f.system].length > 0 && !taken.has(f.id))
  const [id, setId] = useState(eligible[0]?.id ?? '')
  const f = eligible.find((x) => x.id === id) ?? null
  const [category, setCategory] = useState<ServiceCategory | ''>(f ? CATEGORIES_FOR_SYSTEM[f.system][0] ?? '' : '')
  const [scope, setScope] = useState(f ? `${f.summary} ${f.recommendation}.` : '')
  const [photos, setPhotos] = useState<string[]>([])
  const [consent, setConsent] = useState(false)
  if (!f) return null
  const pick = (next: string) => {
    const x = eligible.find((e) => e.id === next)
    setId(next); setCategory(x ? CATEGORIES_FOR_SYSTEM[x.system][0] ?? '' : ''); setScope(x ? `${x.summary} ${x.recommendation}.` : ''); setPhotos([])
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!category) return
    try { const r = await customerApi.requestQuotes(w.property.id, { findingId: f.id, category, title: f.title, scope, sharedEvidenceIds: photos, consent }); say(`Sent to ${r.invitedCount} approved vendors.`, true) } catch (err) { say(errorText(err), false) }
  }
  return <form className="cost-panel vq-form" onSubmit={(e) => void submit(e)}>
    <div className="panel-title"><div><span className="pi-overline">Ask for quotes</span><h3>Get quotes from approved vendors</h3></div></div>
    <label>Finding<select value={id} onChange={(e) => pick(e.target.value)}>{eligible.map((x) => <option key={x.id} value={x.id}>{x.id} · {x.title}</option>)}</select></label>
    <label>Kind of work<select value={category} onChange={(e) => setCategory(e.target.value as ServiceCategory)}>{CATEGORIES_FOR_SYSTEM[f.system].map((c) => <option key={c}>{c}</option>)}</select></label>
    <label>What needs doing<textarea rows={4} value={scope} maxLength={2400} onChange={(e) => setScope(e.target.value)} /></label>
    <p className="panel-text">Do not add your name, phone number or address: vendors receive them only from the quote you accept.</p>
    {f.evidence.some((ev) => ev.kind === 'PHOTO') && <fieldset><legend>Photos to share (up to {MAX_SHARED_PHOTOS})</legend>{f.evidence.filter((ev) => ev.kind === 'PHOTO').map((ev) => <label key={ev.id} className="vq-check"><input type="checkbox" checked={photos.includes(ev.id)} disabled={!photos.includes(ev.id) && photos.length >= MAX_SHARED_PHOTOS} onChange={(e) => setPhotos((p) => e.target.checked ? [...p, ev.id] : p.filter((x) => x !== ev.id))} />{ev.id} · {ev.caption}</label>)}</fieldset>}
    <label className="vq-check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />Share this description, the city, the property type and the chosen photos with up to five approved vendors. The platform estimate is not shown to them.</label>
    <button type="submit" className="pi-outline-button" disabled={!consent || !category}>Ask for quotes</button>
  </form>
}

function ProjectPanel({ p, say }: { p: Project; say: Say }) {
  const [reason, setReason] = useState('')
  const run = async (a: ProjectAction, done: string) => {
    try { await customerApi.projectAction(p.id, a); setReason(''); say(done, true) } catch (e) { say(errorText(e), false) }
  }
  const openFile = async (fileId: string) => {
    try { window.open(URL.createObjectURL(await customerApi.file(`/v1/partner-files/${encodeURIComponent(fileId)}/content`)), '_blank', 'noopener') } catch (e) { say(errorText(e), false) }
  }
  const canDispute = p.status === 'IN_PROGRESS' || p.status === 'COMPLETED'
  return <article className="cost-panel vq-panel">
    <div className="panel-title"><div><span className="pi-overline">{p.id} · {p.vendorName}</span><h3>{p.title}</h3></div><span className="panel-count">{PROJECT_STATUS_LABELS[p.status]}</span></div>
    <p className="panel-text">Agreed price {formatRupees(p.contractInr)} (the accepted quote) · paid so far {paidText(p)} with GST, from invoices you marked paid. Payments go directly to the vendor.</p>
    {p.milestones.map((m) => <div className="ownership-row vq-line" key={m.id}><span className="ownership-index">{m.status === 'CONFIRMED' ? '✓' : '·'}</span><div><strong>{m.title}</strong><small>{formatRupees(m.amountInr)} · due {formatDate(m.dueOn)} · {m.status === 'PLANNED' ? 'planned' : m.status === 'DONE' ? 'vendor says done' : 'you confirmed'}</small></div>{m.status === 'DONE' ? <button type="button" className="pi-outline-button" onClick={() => void run({ type: 'CONFIRM_MILESTONE', milestoneId: m.id }, `${m.title}: confirmed.`)}>Confirm</button> : <span />}</div>)}
    {p.invoices.map((i) => <div className="ownership-row vq-line" key={i.id}><span className="ownership-index">₹</span><div><strong>Invoice {i.number}</strong><small>{formatRupees(i.amountInr)} + GST {formatRupees(i.gstInr)} · {i.status === 'PAID' ? 'paid' : i.status === 'DISPUTED' ? 'disputed' : 'not paid yet'}{i.fileId ? ' · file attached' : ''}</small></div><span className="vq-actions">{i.fileId && <button type="button" className="pi-outline-button" onClick={() => void openFile(i.fileId ?? '')}>Open</button>}{i.status === 'ISSUED' && <><button type="button" className="pi-outline-button" onClick={() => void run({ type: 'MARK_INVOICE_PAID', invoiceId: i.id, paidOn: today() }, `Invoice ${i.number} marked paid.`)}>I paid this</button><button type="button" className="pi-outline-button" disabled={reason.trim().length < 5} onClick={() => void run({ type: 'DISPUTE_INVOICE', invoiceId: i.id, reason }, `Invoice ${i.number} disputed.`)}>Dispute</button></>}</span></div>)}
    {p.completion.map((c) => <div className="ownership-row vq-line" key={c.fileId}><span className="ownership-index">▣</span><div><strong>Completion evidence</strong><small>{c.note || c.fileName}</small></div><button type="button" className="pi-outline-button" onClick={() => void openFile(c.fileId)}>Open</button></div>)}
    {p.warranty && <p className="panel-text">Warranty: {p.warranty.months} months, {formatDate(p.warranty.startsOn)} to {formatDate(p.warranty.endsOn)}. {p.warranty.terms}</p>}
    {p.status === 'COMPLETED' && <button type="button" className="pi-outline-button" onClick={() => void run({ type: 'CONFIRM_COMPLETION' }, 'Completion confirmed. It is now in your Property Passport as owner reported.')}>Confirm the work is complete</button>}
    {(canDispute || p.invoices.some((i) => i.status === 'ISSUED')) && <div className="vq-form"><label>If something is wrong, say what<textarea rows={2} maxLength={600} value={reason} onChange={(e) => setReason(e.target.value)} /></label>{canDispute && <button type="button" className="pi-outline-button" disabled={reason.trim().length < 5} onClick={() => void run({ type: 'DISPUTE', reason }, 'Dispute raised. Our team will look at both sides.')}>Raise a dispute about the work</button>}</div>}
  </article>
}

/** Vendor quotes and projects for one property (SSOT 37). The sample property shows a labelled, read-only example. */
export function PropertyQuotes({ w }: { w: PropertyWorkspace }) {
  const [requests, setRequests] = useState<CustomerQuoteRequest[] | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const id = w.property.id
  const load = useCallback(() => {
    if (w.isSample) return
    Promise.all([customerApi.quoteRequests(id), customerApi.myProjects()])
      .then(([r, p]) => { setRequests(r); setProjects(p.filter((x) => x.propertyId === id)) })
      .catch((e: unknown) => setMsg({ text: errorText(e), ok: false }))
  }, [id, w.isSample])
  useEffect(load, [load])
  const say: Say = (text, ok) => { setMsg({ text, ok }); if (ok) load() }
  const taken = new Set((requests ?? []).filter((r) => r.status === 'OPEN' && r.findingId).map((r) => r.findingId ?? ''))
  return <div className="vq">
    <p className="panel-text">Quotes are compared with the platform estimate. An estimate is not a quote, and a quote is not the actual cost until the work is done and paid.</p>
    {msg && <p className={msg.ok ? 'v0-ok' : 'v0-alert'} role="status">{msg.text}</p>}
    {w.isSample ? <Request r={sampleQuoteRequest} live={false} say={say} /> : <>
      {projects.map((p) => <ProjectPanel key={p.id} p={p} say={say} />)}
      {(requests ?? []).map((r) => <Request key={r.id} r={r} live say={say} />)}
      {requests && <Ask key={[...taken].join(',')} w={w} taken={taken} say={say} />}
    </>}
  </div>
}
