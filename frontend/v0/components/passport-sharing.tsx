'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { correctionProblems, correctionStatusLabel, NEVER_SHARED, SHARE_DURATIONS_DAYS, SHARE_RELATIONSHIPS, SHARE_SCOPES, shareInputProblems, shareScopeDetail, shareScopeLabel, shareStatusLabel, type OwnerShareView, type PassportCorrection, type ShareDuration, type ShareInput, type ShareRelationship } from '@pi/domain/passport-sharing'
import type { PassportEvent, PropertyDocument } from '@pi/domain/property'
import { formatDate, formatDateTime } from '@pi/domain/format'
import { customerApi, errorText } from '@/lib/api'

const blank = (): ShareInput => ({ recipientName: '', relationship: 'Buyer', scope: 'PASSPORT', includeDocuments: false, days: 7, consent: false })

/** Share the Passport with one named person for a set time; see each view; withdraw (SSOT 130.11). */
export function PassportShares({ propertyId }: { propertyId: string }) {
  const [shares, setShares] = useState<OwnerShareView[] | null>(null)
  const [input, setInput] = useState<ShareInput>(blank)
  const [created, setCreated] = useState<{ url: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const load = useCallback(() => { customerApi.passportShares(propertyId).then(setShares).catch((e: unknown) => setMessage({ ok: false, text: errorText(e) })) }, [propertyId])
  useEffect(load, [load])
  const problems = input.recipientName ? shareInputProblems(input) : []
  const set = <K extends keyof ShareInput>(k: K, v: ShareInput[K]) => setInput((i) => ({ ...i, [k]: v }))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      const { url } = await customerApi.createPassportShare(propertyId, { ...input, recipientName: input.recipientName.trim() })
      setCreated({ url, name: input.recipientName.trim() })
      setInput(blank())
      load()
    } catch (err) { setMessage({ ok: false, text: errorText(err) }) } finally { setBusy(false) }
  }
  const revoke = async (s: OwnerShareView) => {
    try { await customerApi.revokePassportShare(propertyId, s.id); setMessage({ ok: true, text: `The link for ${s.recipientName} no longer works.` }); load() } catch (err) { setMessage({ ok: false, text: errorText(err) }) }
  }
  return <form className="v0-passport-add" onSubmit={(e) => void submit(e)} aria-labelledby="v0-share-title">
    <span className="pi-overline">SHARE / CONSENT-BASED</span>
    <h3 id="v0-share-title">Share this Passport</h3>
    <p>One person, read-only, through a private link for a set time. You see each time it is opened and can withdraw it.</p>
    <div className="v0-passport-add-grid">
      <label>Who it is for<input value={input.recipientName} maxLength={80} autoComplete="off" onChange={(e) => set('recipientName', e.target.value)} /></label>
      <label>They are your<select value={input.relationship} onChange={(e) => set('relationship', e.target.value as ShareRelationship)}>{SHARE_RELATIONSHIPS.map((r) => <option key={r}>{r}</option>)}</select></label>
      <label>Link works for<select value={input.days} onChange={(e) => set('days', Number(e.target.value) as ShareDuration)}>{SHARE_DURATIONS_DAYS.map((d) => <option key={d} value={d}>{d === 1 ? '1 day' : `${d} days`}</option>)}</select></label>
    </div>
    <fieldset><legend>What to share</legend>
      {SHARE_SCOPES.map((s) => <label key={s} className="v0-passport-check"><input type="radio" name="v0-share-scope" checked={input.scope === s} onChange={() => set('scope', s)} /> <span><b>{shareScopeLabel[s]}</b> · {shareScopeDetail[s]}</span></label>)}
      <label className="v0-passport-check"><input type="checkbox" checked={input.includeDocuments} onChange={(e) => set('includeDocuments', e.target.checked)} /> <span>Also show the names and status of my documents (not the files)</span></label>
    </fieldset>
    <p>Never shared: {NEVER_SHARED.join('; ')}.</p>
    <label className="v0-passport-check"><input type="checkbox" checked={input.consent} onChange={(e) => set('consent', e.target.checked)} /> <span>I want to share this with {input.recipientName.trim() || 'this person'}. Anyone with the link can open it until it expires or I withdraw it.</span></label>
    {problems.length > 0 && <ul className="v0-passport-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
    {message && <p role="status">{message.text}</p>}
    <button type="submit" className="pi-outline-button" disabled={busy || !input.recipientName || problems.length > 0}>{busy ? 'Creating…' : 'Create the link'}</button>
    {created && <div role="status" className="v0-share-link"><p>Link for {created.name}. Copy it now: we cannot show it again.</p><input readOnly value={created.url} aria-label={`Link for ${created.name}`} onFocus={(e) => e.currentTarget.select()} /><button type="button" className="pi-light-button" onClick={() => void navigator.clipboard.writeText(created.url).catch(() => undefined)}>Copy the link</button></div>}
    {shares && shares.length > 0 && <div className="v0-passport-own"><span className="pi-overline">YOUR LINKS</span><ul>{shares.map((s) => <li key={s.id}><span><b>{s.recipientName}</b> ({s.relationship}) · {shareScopeLabel[s.scope]}{s.includeDocuments ? ' + document list' : ''} · {shareStatusLabel[s.shareStatus]}{s.shareStatus === 'ACTIVE' ? ` until ${formatDateTime(s.expiresAt)}` : ''} · opened {s.viewCount === 0 ? 'not yet' : `${s.viewCount}×, last ${formatDateTime(s.views[0] ?? s.createdAt)}`}</span>{s.shareStatus === 'ACTIVE' && <button type="button" className="pi-light-button" onClick={() => void revoke(s)}>Withdraw</button>}</li>)}</ul></div>}
  </form>
}

/** Ask for a published record to be corrected; staff decide; an accepted note shows on the record. */
export function PassportCorrections({ propertyId, events, documents, onChanged }: { propertyId: string; events: PassportEvent[]; documents: PropertyDocument[]; onChanged: () => void }) {
  const correctable = events.filter((e) => !e.ownerEntry)
  const [list, setList] = useState<PassportCorrection[] | null>(null)
  const [eventId, setEventId] = useState(correctable[0]?.id ?? '')
  const [text, setText] = useState('')
  const [docs, setDocs] = useState<string[]>([])
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const load = useCallback(() => { customerApi.passportCorrections(propertyId).then(setList).catch((e: unknown) => setMessage({ ok: false, text: errorText(e) })) }, [propertyId, setMessage])
  useEffect(load, [load])
  if (!correctable.length) return null
  const input = { eventId, text: text.trim(), documentIds: docs }
  const problems = text ? correctionProblems(input, events, documents.map((d) => d.id)) : []
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try { await customerApi.requestPassportCorrection(propertyId, input); setText(''); setDocs([]); setMessage({ ok: true, text: 'Sent. Our team checks the record and replies here.' }); load(); onChanged() } catch (err) { setMessage({ ok: false, text: errorText(err) }) }
  }
  return <form className="v0-passport-add" onSubmit={(e) => void submit(e)} aria-labelledby="v0-correct-title">
    <span className="pi-overline">CORRECTION REQUEST</span>
    <h3 id="v0-correct-title">Something wrong in the Passport?</h3>
    <p>If we agree, the correction is shown on the record with the date; the original is kept.</p>
    <label>Record<select value={eventId} onChange={(e) => setEventId(e.target.value)}>{correctable.map((e) => <option key={e.id} value={e.id}>{formatDate(e.date)} · {e.title}</option>)}</select></label>
    <label>What is wrong, and what it should say<textarea value={text} maxLength={1200} rows={4} onChange={(e) => setText(e.target.value)} /></label>
    {documents.length > 0 && <fieldset><legend>Supporting documents (optional)</legend>{documents.map((d) => <label key={d.id} className="v0-passport-check"><input type="checkbox" checked={docs.includes(d.id)} onChange={(e) => setDocs((cur) => (e.target.checked ? [...cur, d.id].slice(0, 5) : cur.filter((x) => x !== d.id)))} /> <span>{d.type}</span></label>)}</fieldset>}
    {problems.length > 0 && <ul className="v0-passport-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
    {message && <p role="status">{message.text}</p>}
    <button type="submit" className="pi-outline-button" disabled={!text || problems.length > 0}>Send the request</button>
    {list && list.length > 0 && <div className="v0-passport-own"><span className="pi-overline">YOUR REQUESTS</span><ul>{list.map((c) => <li key={c.id}><span><b>{c.eventTitle}</b> · {correctionStatusLabel[c.status]} · {c.text}{c.staffNote ? ` · Our reply: ${c.staffNote}` : ''}</span>{c.status === 'OPEN' && <button type="button" className="pi-light-button" onClick={() => void customerApi.withdrawPassportCorrection(propertyId, c.id).then(load).catch((e: unknown) => setMessage({ ok: false, text: errorText(e) }))}>Withdraw</button>}</li>)}</ul></div>}
  </form>
}
