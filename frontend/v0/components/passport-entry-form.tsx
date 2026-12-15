'use client'

import { useState, type FormEvent } from 'react'
import { OWNER_ENTRY_KINDS, ownerEntryProblems, type OwnerEntryInput, type OwnerEntryKind } from '@pi/domain/passport-entries'
import type { PassportEvent, PropertyDocument } from '@pi/domain/property'
import { formatDate } from '@pi/domain/format'
import { customerApi, errorText } from '@/lib/api'

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
const blank = (): OwnerEntryInput => ({ date: today(), kind: 'Repair', title: '', provider: null, actualCost: null, warranty: null, documentIds: [] })

/** The owner adds work done to the property; it shows as owner reported until our team checks a document. */
export function PassportEntryForm({ propertyId, documents, ownEntries, onChanged }: { propertyId: string; documents: PropertyDocument[]; ownEntries: PassportEvent[]; onChanged: () => void }) {
  const [entry, setEntry] = useState<OwnerEntryInput>(blank)
  const [cost, setCost] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const input: OwnerEntryInput = { ...entry, actualCost: cost.trim() ? Number(cost.replace(/[,₹\s]/g, '')) : null }
  const problems = entry.title ? ownerEntryProblems(input, today(), documents.map((d) => d.id)) : []
  const set = <K extends keyof OwnerEntryInput>(key: K, value: OwnerEntryInput[K]) => setEntry({ ...entry, [key]: value })

  const run = async (work: () => Promise<unknown>, ok: string | null) => {
    setBusy(true)
    setMessage(null)
    try {
      await work()
      if (ok) setMessage({ ok: true, text: ok })
      onChanged()
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      await customerApi.addPassportEntry(propertyId, input)
      setEntry(blank())
      setCost('')
    }, 'Added as owner reported. We mark it as document recorded once we have checked an attached document.')
  }

  return <section className="v0-passport-add" aria-labelledby="v0-passport-add-title">
    <span className="pi-overline">ADD TO THE RECORD</span>
    <h3 id="v0-passport-add-title">Work done to the property</h3>
    <p>Repairs, renovations, maintenance and warranties. Attach the invoice or warranty card if you uploaded it under Documents.</p>
    <form onSubmit={submit}>
      <div className="v0-passport-add-grid">
        <label><span>What was done</span><input value={entry.title} maxLength={160} onChange={(e) => set('title', e.target.value)} /></label>
        <label><span>Kind</span><select value={entry.kind} onChange={(e) => set('kind', e.target.value as OwnerEntryKind)}>{OWNER_ENTRY_KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
        <label><span>Date</span><input type="date" value={entry.date} max={today()} onChange={(e) => set('date', e.target.value)} /></label>
        <label><span>Done by (optional)</span><input value={entry.provider ?? ''} maxLength={120} onChange={(e) => set('provider', e.target.value || null)} /></label>
        <label><span>Amount paid, ₹ (optional)</span><input inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value)} /></label>
        <label><span>Warranty (optional)</span><input value={entry.warranty ?? ''} maxLength={300} onChange={(e) => set('warranty', e.target.value || null)} /></label>
      </div>
      {documents.length > 0 && <fieldset><legend>Supporting documents</legend>{documents.map((d) => <label key={d.id} className="v0-passport-check"><input type="checkbox" checked={entry.documentIds.includes(d.id)} onChange={(e) => set('documentIds', e.target.checked ? [...entry.documentIds, d.id] : entry.documentIds.filter((x) => x !== d.id))} /> {d.type}{d.documentDate ? ` · ${formatDate(d.documentDate)}` : ''} · {d.source}</label>)}</fieldset>}
      {problems.length > 0 && <ul className="v0-passport-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {message && <p role="status" className={message.ok ? 'v0-ok' : 'v0-alert'}>{message.text}</p>}
      <button type="submit" className="pi-light-button" disabled={busy || !entry.title || problems.length > 0}>Add to the Passport</button>
    </form>
    {ownEntries.length > 0 && <div className="v0-passport-own"><strong>Your entries</strong><ul>{ownEntries.map((e) => <li key={e.id}><span>{formatDate(e.date)} · {e.title}</span><button type="button" className="pi-outline-button" disabled={busy} onClick={() => void run(() => customerApi.withdrawPassportEntry(propertyId, e.id), null)}>Withdraw</button></li>)}</ul></div>}
  </section>
}
