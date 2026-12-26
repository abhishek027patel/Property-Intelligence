'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { DOCUMENT_TYPES, type DocumentType } from '@pi/domain/documents'
import type { ProductSetting } from '@pi/domain/settings'
import { PRODUCTS } from '@pi/domain/operations'
import { todayInIndia } from '@pi/domain/format'
import { formatInr } from '@pi/domain/trust'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, FileText, Link2, MapPin, X } from 'lucide-react'
import { CUSTOMER_ACCOUNTS } from '@/lib/config'
import { customerAuth, useCustomer } from '@/lib/auth'
import { customerApi, errorText } from '@/lib/api'
import { quoteAll, type BookingQuote } from '@pi/web-auth/customer'
import { INTAKE_INTENTS, INTAKE_PROPERTY_TYPES } from '@pi/domain/intake'

const steps = ['Property', 'Details', 'Documents', 'Review', 'Book'] as const
// Shared with the Figma site, the customer app and the API (@pi/domain/intake).
const TYPES = INTAKE_PROPERTY_TYPES
const INTENTS = INTAKE_INTENTS
const DRAFT_KEY = 'pi.v0.intake'

type Draft = { url: string; address: string; propertyId: string; city: string; type: (typeof TYPES)[number]; intent: (typeof INTENTS)[number]; bedrooms: string; area: string }
type PendingDoc = { id: string; file: File; type: DocumentType }
const empty: Draft = { url: '', address: '', propertyId: '', city: '', type: 'Apartment', intent: 'Considering purchase', bedrooms: '', area: '' }

function StepLabel({ children }: { children: React.ReactNode }) { return <span className="intake-label">{children}</span> }

/** Add a property and book an inspection (SSOT 84). Uploading a document is not a title check. */
export function PropertyIntake() {
  const { signedIn } = useCustomer()
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<Draft>(empty)
  const [docs, setDocs] = useState<PendingDoc[]>([])
  const [consent, setConsent] = useState(false)
  const [created, setCreated] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uploadNote, setUploadNote] = useState<string | null>(null)

  /* eslint-disable react-hooks/set-state-in-effect -- the address and the saved draft are known only in the browser, after the server's HTML is taken over */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const book = params.get('book')
    if (book) { setCreated(book); setStep(4); return }
    const from = params.get('source')?.trim()
    if (from) { setDraft((d) => (/^https?:\/\//i.test(from) ? { ...d, url: from } : { ...d, address: from })); return }
    try { const saved = sessionStorage.getItem(DRAFT_KEY); if (saved) { setDraft({ ...empty, ...(JSON.parse(saved) as Partial<Draft>) }); setStep(3) } } catch { /* storage unavailable */ }
  }, [])
  /* eslint-enable react-hooks/set-state-in-effect */

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const source = draft.url.trim() || draft.address.trim() || draft.propertyId.trim()
  const sourceMode: 'url' | 'address' | 'id' = draft.url.trim() ? 'url' : draft.address.trim() ? 'address' : 'id'
  const canContinue = step === 0 ? source.length >= 3 : step === 1 ? draft.city.trim().length >= 2 : step === 3 ? consent : true

  const create = async () => {
    if (!signedIn) {
      try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)) } catch { /* ignore */ }
      void customerAuth.signIn('/properties/new')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const p = await customerApi.createProperty({ sourceMode, source, propertyType: draft.type, intent: draft.intent, city: draft.city.trim(), ...(draft.bedrooms.trim() ? { bedrooms: draft.bedrooms.trim() } : {}), ...(draft.area.trim() ? { area: draft.area.trim() } : {}), consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } })
      try { sessionStorage.removeItem(DRAFT_KEY) } catch { /* ignore */ }
      const failed: string[] = []
      for (const d of docs) { try { await customerApi.uploadDocument(p.id, d.type, d.file, null) } catch { failed.push(d.file.name) } }
      setUploadNote(docs.length ? (failed.length ? `Some documents did not upload (${failed.join(', ')}). You can add them from the property's Documents page.` : `${docs.length} document${docs.length === 1 ? '' : 's'} uploaded.`) : null)
      setCreated(p.id)
      setStep(4)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="intake-shell">
      <header className="intake-nav">
        <Link className="brand" href="/"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link>
        <div className="intake-nav-meta"><span>NEW PROPERTY</span></div>
        <Link className="intake-exit" href="/dashboard">Exit <X size={15} /></Link>
      </header>
      <div className="intake-progress"><div className="intake-progress-fill" style={{ transform: `scaleX(${step / (steps.length - 1)})` }} /></div>
      <div className="intake-layout">
        <aside className="intake-sidebar">
          <StepLabel>PROPERTY INTAKE</StepLabel>
          <h1>Bring a property<br /><em>into focus.</em></h1>
          <p>Tell us about the property, add any documents you have, then book an independent inspection.</p>
          <nav className="step-list" aria-label="Intake steps">{steps.map((name, index) => <button key={name} className={step === index ? 'active' : index < step ? 'done' : ''} aria-current={step === index ? 'step' : undefined} disabled={created !== null || index > step} onClick={() => setStep(index)}><span>{index < step ? <Check size={13} /> : `0${index + 1}`}</span>{name}<b>{index === step ? 'Current' : index < step ? 'Complete' : ''}</b></button>)}</nav>
        </aside>
        <section className="intake-content">
          <div className="intake-mobile-step"><StepLabel>{`STEP 0${step + 1} / 0${steps.length}`}</StepLabel><span>{steps[step]}</span></div>
          {step === 0 && <div className="intake-step"><StepLabel>STEP 01 / PROPERTY</StepLabel><h2>What property are<br /><em>we looking at?</em></h2><p className="intake-lead">A listing link, an address, or a reference you already have.</p><div className="intake-fields"><label><span>Listing URL <small>Optional</small></span><div className="intake-input"><Link2 size={17} /><input value={draft.url} onChange={(e) => set('url', e.target.value)} placeholder="https://listing.example.com/property" inputMode="url" /></div></label><div className="intake-or"><i />or<i /></div><label><span>Address <small>Recommended</small></span><div className="intake-input"><MapPin size={17} /><input value={draft.address} onChange={(e) => set('address', e.target.value)} placeholder="Flat, building, locality" autoComplete="street-address" /></div></label><label><span>Reference <small>Optional</small></span><div className="intake-input"><input value={draft.propertyId} onChange={(e) => set('propertyId', e.target.value)} placeholder="A listing or society reference" /></div></label></div></div>}
          {step === 1 && <div className="intake-step"><StepLabel>STEP 02 / DETAILS</StepLabel><h2>Tell us a little<br /><em>more about it.</em></h2><p className="intake-lead">Nothing here needs to be exact.</p><div className="intake-fields two-col"><label><span>City</span><div className="intake-input"><input value={draft.city} onChange={(e) => set('city', e.target.value)} placeholder="e.g. Indore" required /></div></label><label><span>Property type</span><select value={draft.type} onChange={(e) => set('type', e.target.value as Draft['type'])}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label><label><span>Bedrooms <small>Optional</small></span><div className="intake-input"><input value={draft.bedrooms} onChange={(e) => set('bedrooms', e.target.value)} placeholder="e.g. 2" inputMode="numeric" maxLength={10} /></div></label><label><span>Approximate area <small>Optional</small></span><div className="intake-input"><input value={draft.area} onChange={(e) => set('area', e.target.value)} placeholder="e.g. 1,100" maxLength={40} /><span className="input-suffix">sq ft</span></div></label><label><span>What are you doing with it?</span><select value={draft.intent} onChange={(e) => set('intent', e.target.value as Draft['intent'])}>{INTENTS.map((t) => <option key={t}>{t}</option>)}</select></label></div></div>}
          {step === 2 && <DocumentsStep docs={docs} setDocs={setDocs} />}
          {step === 3 && <div className="intake-step"><StepLabel>STEP 04 / REVIEW</StepLabel><h2>Everything in<br /><em>one clear view.</em></h2><div className="review-card"><Row label="Property" value={source} /><Row label="Details" value={`${draft.type} · ${draft.city}${draft.bedrooms ? ` · ${draft.bedrooms} bedrooms` : ''}${draft.area ? ` · ${draft.area} sq ft` : ''}`} /><Row label="Purpose" value={draft.intent} /><Row label="Documents" value={docs.length ? `${docs.length} to upload` : 'None now — you can add them later'} /></div><label className="review-check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>I am authorised to share this information and these documents.</span></label>{!signedIn && <p className="intake-validation">{CUSTOMER_ACCOUNTS ? 'You will sign in (or create an account) next; your answers are kept.' : 'Accounts are not open yet, so the property cannot be saved.'}</p>}{error && <p className="v0-alert" role="alert">{error}</p>}</div>}
          {step === 4 && created && <BookStep propertyId={created} uploadNote={uploadNote} />}
          {step < 4 && <div className="intake-actions">{step > 0 && <button className="intake-back" onClick={() => setStep((s) => s - 1)}><ArrowLeft size={16} /> Back</button>}{step < 3 ? <button className="intake-next" disabled={!canContinue} onClick={() => setStep((s) => s + 1)}>Continue <ArrowRight size={16} /></button> : <button className="intake-next" disabled={!canContinue || busy || !CUSTOMER_ACCOUNTS} onClick={() => void create()}>{busy ? 'Saving…' : signedIn ? 'Save property' : 'Sign in to save'} <ArrowRight size={16} /></button>}</div>}
          {!canContinue && step === 0 && <p className="intake-validation">Add a link, an address or a reference to continue.</p>}
          {!canContinue && step === 1 && <p className="intake-validation">Add the city to continue.</p>}
        </section>
      </div>
    </main>
  )
}

function Row({ label, value }: { label: string; value: string }) { return <div className="review-row"><span><StepLabel>{label}</StepLabel><b>{value}</b></span></div> }

function DocumentsStep({ docs, setDocs }: { docs: PendingDoc[]; setDocs: (d: PendingDoc[]) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const add = (files: FileList | File[]) => setDocs([...docs, ...Array.from(files).filter((f) => f.size <= 25 * 1024 * 1024 && /^(application\/pdf|image\/jpeg|image\/png)$/.test(f.type)).map((file) => ({ id: `${file.name}-${file.lastModified}-${Math.random()}`, file, type: 'Other' as DocumentType }))])
  return <div className="intake-step"><StepLabel>STEP 03 / DOCUMENTS</StepLabel><h2>Add your<br /><em>property documents.</em></h2><p className="intake-lead">Sale deed, encumbrance certificate, approvals. Optional now; you can add more later. Uploading a document is not a title check.</p><div className={`drop-zone ${dragging ? 'dragging' : ''}`} onDragOver={(e) => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(e) => { e.preventDefault(); setDragging(false); add(e.dataTransfer.files) }} onClick={() => input.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click() } }} role="button" tabIndex={0} aria-label="Add documents: drop files here or press Enter to browse"><input ref={input} type="file" multiple accept="application/pdf,image/jpeg,image/png" onChange={(e) => e.target.files && add(e.target.files)} /><div className="upload-icon"><FileText /></div><h3>Drop documents here or <u>browse files</u></h3><p>PDF, JPG or PNG up to 25 MB each</p></div>{docs.length > 0 && <div className="file-list"><div className="file-list-header"><span>{docs.length} document{docs.length === 1 ? '' : 's'} added</span><small>Uploaded when you save the property</small></div>{docs.map((d) => <div className="file-row" key={d.id}><div className="file-type"><FileText size={17} /></div><div className="file-info"><b>{d.file.name}</b><span>{(d.file.size / 1024 / 1024).toFixed(2)} MB</span></div><select aria-label={`Type of ${d.file.name}`} value={d.type} onChange={(e) => setDocs(docs.map((x) => (x.id === d.id ? { ...x, type: e.target.value as DocumentType } : x)))}>{DOCUMENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select><button className="remove-file" onClick={() => setDocs(docs.filter((x) => x.id !== d.id))} aria-label={`Remove ${d.file.name}`}><X size={15} /></button></div>)}</div>}</div>
}

const fallback: ProductSetting[] = Object.entries(PRODUCTS).filter(([, p]) => p.available).map(([name, p]) => ({ name, ...p, cityPrices: [] }))

function BookStep({ propertyId, uploadNote }: { propertyId: string; uploadNote: string | null }) {
  const [products, setProducts] = useState<ProductSetting[]>(fallback)
  const [product, setProduct] = useState<string>(fallback[0]!.name)
  const [quotes, setQuotes] = useState<Record<string, BookingQuote>>({})
  const [couponInput, setCouponInput] = useState('')
  const [coupon, setCoupon] = useState<string | null>(null)
  const [couponNote, setCouponNote] = useState<string | null>(null)
  const [date, setDate] = useState('')
  const [access, setAccess] = useState('')
  const [notes, setNotes] = useState('')
  const [phone, setPhone] = useState('')
  const [whatsapp, setWhatsapp] = useState(false)
  const [policies, setPolicies] = useState<{ needed: boolean; version: string; draft: boolean } | null>(null)
  const [accept, setAccept] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<number | null>(null)
  useEffect(() => {
    customerApi.products().then(async (list) => {
      if (!list.length) return
      setProducts(list)
      setProduct((p) => (list.some((x) => x.name === p) ? p : list[0]!.name))
      setQuotes(await quoteAll(customerApi, propertyId, list.map((x) => x.name)))
    }).catch(() => undefined)
    customerApi.privacy().then((p) => setPolicies({ needed: p.needsAcceptance, version: p.policies.termsVersion, draft: !p.policies.reviewedByCounsel })).catch(() => setPolicies(null))
  }, [propertyId])
  const selected = products.find((p) => p.name === product) ?? products[0]!
  const q = quotes[product]
  const anyQuote = Object.values(quotes)[0]
  const blocked = anyQuote && !anyQuote.bookingsOpen ? 'New bookings are paused for now. Please try again later.'
    : anyQuote && !anyQuote.cityServed ? `We do not inspect in ${anyQuote.city} yet. We will let you know when we do.` : null
  // The coupon is sent only once the API has accepted it, so the price shown is the price booked.
  const applyCoupon = async (code: string, forProduct: string) => {
    setCouponNote(null)
    try {
      const result = await customerApi.quote(propertyId, forProduct, code)
      if (result.couponProblem) {
        setCoupon(null)
        setCouponNote(result.couponProblem)
        setQuotes((all) => ({ ...all, [forProduct]: { ...result, couponProblem: null } }))
        return
      }
      setCoupon(code)
      setQuotes((all) => ({ ...all, [forProduct]: result }))
      setCouponNote(`${result.offer?.label ?? 'Code'} applied.`)
    } catch (err) {
      setCouponNote(errorText(err))
    }
  }
  const choose = (name: string) => { setProduct(name); if (coupon) void applyCoupon(coupon, name) }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const job = await customerApi.bookInspection(propertyId, { product, ...(coupon ? { coupon } : {}), notes, accessContact: selected.siteVisit ? access : '', preferredDates: selected.siteVisit && date ? [date] : [], ...(phone.trim() ? { phone: phone.trim() } : {}), whatsappOptIn: whatsapp && phone.trim() !== '', ...(policies?.needed ? { acceptPolicies: accept } : {}) })
      setDone(job.priceInr)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  const today = todayInIndia()
  if (done !== null) return <div className="intake-step success-step"><div className="success-orbit"><CheckCircle2 size={28} /></div><StepLabel>INSPECTION REQUESTED</StepLabel><h2>Your property is<br /><em>coming into focus.</em></h2><p className="intake-lead">We confirm payment and an inspection time with you. You can pay online from your dashboard when online payment is available.</p><div className="success-grid"><div><StepLabel>PROPERTY ID</StepLabel><b>{propertyId}</b></div><div><StepLabel>PRODUCT</StepLabel><b>{product} · {formatInr(done)}</b></div></div><Link className="intake-report" href="/dashboard">Go to your properties <ArrowRight size={16} /></Link></div>
  return (
    <form className="intake-step" onSubmit={(e) => void submit(e)}>
      <StepLabel>STEP 05 / BOOK</StepLabel>
      <h2>Book an<br /><em>independent inspection.</em></h2>
      {uploadNote && <p className="v0-ok" role="status">{uploadNote}</p>}
      <p className="intake-lead">Property {propertyId} is saved.</p>
      {blocked && <p className="v0-alert" role="alert">{blocked}</p>}
      <div className="intake-products" role="radiogroup" aria-label="Product">
        {products.map((p) => {
          const pq = quotes[p.name]
          return (
            <button type="button" role="radio" aria-checked={product === p.name} key={p.name} className={product === p.name ? 'active' : ''} onClick={() => choose(p.name)}>
              <b>{p.name}</b><span>{p.description}</span>
              {pq && pq.discountInr > 0
                ? <strong><s aria-label={`was ${formatInr(pq.listPriceInr)}`}>{formatInr(pq.listPriceInr)}</s> {formatInr(pq.priceInr)} · {pq.offer?.label}</strong>
                : <strong>{formatInr(pq ? pq.priceInr : p.priceInr)}</strong>}
            </button>
          )
        })}
      </div>
      <div className="intake-fields two-col">
        <label><span>Coupon code <small>Optional</small></span><div className="intake-input"><input value={couponInput} maxLength={20} autoCapitalize="characters" onChange={(e) => setCouponInput(e.target.value.toUpperCase())} /></div></label>
        <div className="intake-coupon-actions">
          <button type="button" className="intake-secondary" disabled={!couponInput.trim()} onClick={() => void applyCoupon(couponInput.trim(), product)}>Apply code</button>
          {coupon && <button type="button" className="intake-secondary" onClick={() => { setCoupon(null); setCouponInput(''); setCouponNote(null); void quoteAll(customerApi, propertyId, [product]).then((r) => setQuotes((all) => ({ ...all, ...r }))) }}>Remove code</button>}
        </div>
      </div>
      {couponNote && <p className="intake-lead" role="status">{couponNote}</p>}
      <div className="intake-fields two-col">
        {selected.siteVisit && <><label><span>Preferred date <small>Optional</small></span><div className="intake-input"><input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} /></div></label><label><span>Who gives the inspector access? <small>Optional</small></span><div className="intake-input"><input value={access} maxLength={200} onChange={(e) => setAccess(e.target.value)} placeholder="Seller's agent, society office" /></div></label></>}
        <label><span>Mobile number <small>Optional</small></span><div className="intake-input"><input type="tel" inputMode="tel" autoComplete="tel" value={phone} maxLength={16} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit Indian mobile" /></div></label>
        <label><span>Anything to look at closely? <small>Optional</small></span><div className="intake-input"><input value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} /></div></label>
      </div>
      <label className="review-check"><input type="checkbox" checked={whatsapp} disabled={phone.trim() === ''} onChange={(e) => setWhatsapp(e.target.checked)} /><span>Send me updates about this inspection on WhatsApp. You can ask us to stop at any time.</span></label>
      {policies?.needed && <label className="review-check"><input type="checkbox" required checked={accept} onChange={(e) => setAccept(e.target.checked)} /><span>I accept the terms and privacy notice (version {policies.version}{policies.draft ? ', draft pending legal review' : ''}).</span></label>}
      {error && <p className="v0-alert" role="alert">{error}</p>}
      {q && <p className="intake-lead" role="status">You pay <b>{formatInr(q.priceInr)}</b>{q.discountInr > 0 && <> ({formatInr(q.listPriceInr)} − {formatInr(q.discountInr)}, {q.offer?.label})</>}, including taxes.</p>}
      <div className="intake-actions"><button className="intake-next" disabled={busy || blocked !== null}>{busy ? 'Sending…' : 'Request inspection'} <ArrowRight size={16} /></button></div>
    </form>
  )
}
