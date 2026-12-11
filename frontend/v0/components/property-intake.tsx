'use client'

import Link from 'next/link'
import { useCallback, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, FileText, Image as ImageIcon, Link2, MapPin, X, Zap } from 'lucide-react'

const steps = ['Property', 'Information', 'Documents', 'Photos', 'Review', 'Intelligence']
const mockProperty = { address: '14 Rosewood Lane, Koregaon Park', city: 'Pune, Maharashtra 411001', id: 'PI-02481' }

type UploadItem = { id: string; file: File; progress: number; status: 'uploading' | 'complete' | 'error' }

function StepLabel({ children }: { children: React.ReactNode }) { return <span className="intake-label">{children}</span> }

export function PropertyIntake() {
  const [step, setStep] = useState(0)
  const [propertyUrl, setPropertyUrl] = useState('')
  const [address, setAddress] = useState('')
  const [propertyId, setPropertyId] = useState('')
  const [files, setFiles] = useState<UploadItem[]>([])
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const addFiles = useCallback((incoming: FileList | File[]) => {
    const accepted = Array.from(incoming).filter(file => file.size <= 25 * 1024 * 1024)
    const items = accepted.map(file => ({ id: `${file.name}-${file.lastModified}-${Math.random()}`, file, progress: 0, status: 'uploading' as const }))
    setFiles(current => [...current, ...items])
    items.forEach(item => {
      let progress = 0
      const timer = window.setInterval(() => {
        progress = Math.min(progress + 20, 100)
        setFiles(current => current.map(file => file.id === item.id ? { ...file, progress, status: progress === 100 ? 'complete' : 'uploading' } : file))
        if (progress === 100) window.clearInterval(timer)
      }, 120)
    })
  }, [])

  const removeFile = (id: string) => setFiles(current => current.filter(file => file.id !== id))
  const canContinue = step === 0 ? Boolean(propertyUrl || address || propertyId) : step === 2 || step === 3 ? files.length > 0 : true
  const completed = useMemo(() => files.filter(file => file.status === 'complete').length, [files])

  return (
    <main className="intake-shell">
      <header className="intake-nav">
        <Link className="brand" href="/"><span className="brand-mark"><span /></span><span>PROPERTY<br /><b>INTELLIGENCE</b></span></Link>
        <div className="intake-nav-meta"><span>NEW PROPERTY</span><span className="intake-save"><Check size={13} /> Auto-saved</span></div>
        <Link className="intake-exit" href="/">Exit <X size={15} /></Link>
      </header>

      <div className="intake-progress"><div className="intake-progress-fill" style={{ width: `${(step / (steps.length - 1)) * 100}%` }} /></div>
      <div className="intake-layout">
        <aside className="intake-sidebar">
          <StepLabel>PROPERTY INTAKE / 2026</StepLabel>
          <h1>Bring a property<br /><em>into focus.</em></h1>
          <p>Build a complete intelligence layer from the information and evidence you already have.</p>
          <nav className="step-list" aria-label="Intake steps">{steps.map((name, index) => <button key={name} className={step === index ? 'active' : index < step ? 'done' : ''} onClick={() => index <= step && setStep(index)}><span>{index < step ? <Check size={13} /> : `0${index + 1}`}</span>{name}<b>{index === step ? 'Current' : index < step ? 'Complete' : ''}</b></button>)}</nav>
          <div className="intake-note"><Zap size={15} /><span><b>Designed for clarity</b> Your information stays private and can be edited at any time.</span></div>
        </aside>

        <section className="intake-content">
          <div className="intake-mobile-step"><StepLabel>STEP 0{step + 1} / 06</StepLabel><span>{steps[step]}</span></div>
          {step === 0 && <PropertyStep propertyUrl={propertyUrl} setPropertyUrl={setPropertyUrl} address={address} setAddress={setAddress} propertyId={propertyId} setPropertyId={setPropertyId} />}
          {step === 1 && <InformationStep address={address || mockProperty.address} />}
          {(step === 2 || step === 3) && <UploadStep kind={step === 2 ? 'documents' : 'photos'} files={files} dragging={dragging} setDragging={setDragging} addFiles={addFiles} removeFile={removeFile} inputRef={inputRef} completed={completed} />}
          {step === 4 && <ReviewStep propertyUrl={propertyUrl} address={address || mockProperty.address} propertyId={propertyId || mockProperty.id} files={files} />}
          {step === 5 && <IntelligenceStep />}

          <div className="intake-actions">{step > 0 && <button className="intake-back" onClick={() => setStep(current => current - 1)}><ArrowLeft size={16} /> Back</button>}<button className="intake-next" disabled={!canContinue} onClick={() => setStep(current => Math.min(current + 1, steps.length - 1))}>{step === 5 ? 'Finish intake' : step === 4 ? 'Create intelligence layer' : 'Continue'} <ArrowRight size={16} /></button></div>
          {!canContinue && step === 0 && <p className="intake-validation">Add a URL, address, or Property ID to continue.</p>}
        </section>
      </div>
    </main>
  )
}

type Setter = (value: string) => void

function PropertyStep({ propertyUrl, setPropertyUrl, address, setAddress, propertyId, setPropertyId }: { propertyUrl: string; setPropertyUrl: Setter; address: string; setAddress: Setter; propertyId: string; setPropertyId: Setter }) {
  return <div className="intake-step"><StepLabel>STEP 01 / PROPERTY</StepLabel><h2>What property are<br /><em>we looking at?</em></h2><p className="intake-lead">Start with whatever you have. We&apos;ll enrich the record as you move through the intake.</p><div className="intake-fields"><label><span>Property URL <small>Optional</small></span><div className="intake-input"><Link2 size={17} /><input value={propertyUrl} onChange={e => setPropertyUrl(e.target.value)} placeholder="https://listing.example.com/property" /></div></label><div className="intake-or"><i />or<i /></div><label><span>Address <small>Recommended</small></span><div className="intake-input"><MapPin size={17} /><input value={address} onChange={e => setAddress(e.target.value)} placeholder="Enter the full property address" /></div></label><label><span>Property ID <small>Optional</small></span><div className="intake-input"><span className="input-prefix">PI—</span><input value={propertyId} onChange={e => setPropertyId(e.target.value)} placeholder="Internal reference number" /></div></label></div><div className="mock-hint"><span>TRY THE DEMO PROPERTY</span><button onClick={() => { setAddress(mockProperty.address); setPropertyId(mockProperty.id) }}>{mockProperty.address}<ArrowRight size={14} /></button></div></div>
}

function InformationStep({ address }: { address: string }) { return <div className="intake-step"><StepLabel>STEP 02 / INFORMATION</StepLabel><h2>Tell us a little<br /><em>more about it.</em></h2><p className="intake-lead">We&apos;ve found a starting point. Confirm the details below so the intelligence layer has useful context.</p><div className="info-card"><div><StepLabel>PROPERTY RECORD</StepLabel><h3>{address}</h3><p><MapPin size={14} /> Pune, Maharashtra 411001</p></div><span className="verified"><CheckCircle2 size={15} /> Location found</span></div><div className="intake-fields two-col"><label><span>Property type</span><select defaultValue="Independent house"><option>Independent house</option><option>Apartment</option><option>Villa</option><option>Plot / land</option></select></label><label><span>Approximate area <small>Optional</small></span><div className="intake-input"><input placeholder="e.g. 2,400" /><span className="input-suffix">sq ft</span></div></label><label><span>Year built <small>Optional</small></span><div className="intake-input"><input placeholder="e.g. 2018" /></div></label><label><span>Your role</span><select defaultValue="Buyer"><option>Buyer</option><option>Seller</option><option>Advisor</option><option>Owner</option></select></label></div></div> }

function UploadStep({ kind, files, dragging, setDragging, addFiles, removeFile, inputRef, completed }: { kind: 'documents' | 'photos'; files: UploadItem[]; dragging: boolean; setDragging: (value: boolean) => void; addFiles: (incoming: FileList | File[]) => void; removeFile: (id: string) => void; inputRef: React.RefObject<HTMLInputElement | null>; completed: number }) {
  return <div className="intake-step"><StepLabel>STEP 0{kind === 'documents' ? 3 : 4} / {kind.toUpperCase()}</StepLabel><h2>Add your {kind === 'documents' ? 'property documents' : 'property photos'}.</h2><p className="intake-lead">{kind === 'documents' ? 'Inspection reports, plans, invoices, title documents — everything that helps explain the property.' : 'Show us the current state. Add room photos, exterior views, and any areas you want us to pay attention to.'}</p><div className={`drop-zone ${dragging ? 'dragging' : ''}`} onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files) }} onClick={() => inputRef.current?.click()} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }} role="button" tabIndex={0} aria-label={`Add ${kind}: drop files here or press Enter to browse`}><input ref={inputRef} type="file" multiple accept={kind === 'documents' ? '.pdf,.doc,.docx,.xls,.xlsx' : 'image/*'} onChange={e => e.target.files && addFiles(e.target.files)} /><div className="upload-icon">{kind === 'documents' ? <FileText /> : <ImageIcon />}</div><h3>Drop {kind} here or <u>browse files</u></h3><p>{kind === 'documents' ? 'PDF, DOCX, XLSX up to 25 MB each' : 'JPG, PNG, WEBP up to 25 MB each'}</p></div>{files.length > 0 && <div className="file-list"><div className="file-list-header"><span>{files.length} {kind} added</span><small>{completed} ready</small></div>{files.map((item: UploadItem) => <div className="file-row" key={item.id}><div className="file-type">{kind === 'documents' ? <FileText size={17} /> : <ImageIcon size={17} />}</div><div className="file-info"><b>{item.file.name}</b><span>{(item.file.size / 1024 / 1024).toFixed(2)} MB {item.status === 'complete' ? '· Ready' : '· Uploading'}</span>{item.status !== 'complete' && <div className="file-progress"><i style={{ width: `${item.progress}%` }} /></div>}</div>{item.status === 'complete' ? <CheckCircle2 className="file-ok" size={17} /> : <span className="file-percent">{item.progress}%</span>}<button className="remove-file" onClick={e => { e.stopPropagation(); removeFile(item.id) }} aria-label={`Remove ${item.file.name}`}><X size={15} /></button></div>)}</div>}</div>
}

function ReviewStep({ propertyUrl, address, propertyId, files }: { propertyUrl: string; address: string; propertyId: string; files: UploadItem[] }) { return <div className="intake-step"><StepLabel>STEP 05 / REVIEW</StepLabel><h2>Everything in<br /><em>one clear view.</em></h2><p className="intake-lead">Review your intake before we build the property intelligence layer.</p><div className="review-card"><ReviewRow label="Property" value={address} icon={<MapPin size={16} />} /><ReviewRow label="Property ID" value={propertyId} icon={<Link2 size={16} />} /><ReviewRow label="Source" value={propertyUrl || 'Manual property entry'} icon={<Zap size={16} />} /><ReviewRow label="Evidence" value={`${files.length} file${files.length === 1 ? '' : 's'} ready to analyze`} icon={<FileText size={16} />} /></div><div className="review-check"><CheckCircle2 size={17} /><span>Your data will be processed securely and linked to this property record.</span></div></div> }
function ReviewRow({ label, value, icon }: { label: string; value: React.ReactNode; icon: React.ReactNode }) { return <div className="review-row"><span className="review-icon">{icon}</span><span><StepLabel>{label}</StepLabel><b>{value}</b></span><ChevronDown size={16} /></div> }
function IntelligenceStep() { return <div className="intake-step success-step"><div className="success-orbit"><Check size={28} /></div><StepLabel>INTELLIGENCE LAYER READY</StepLabel><h2>Your property is<br /><em>coming into focus.</em></h2><p className="intake-lead">We&apos;ve created a working property record. The next step is to connect the evidence and generate your first Property Health Report.</p><div className="success-grid"><div><StepLabel>PROPERTY ID</StepLabel><b>{mockProperty.id}</b></div><div><StepLabel>STATUS</StepLabel><b><i /> Ready to analyze</b></div><div><StepLabel>NEXT</StepLabel><b>Property Health Report</b></div></div><button className="intake-report"><Zap size={16} /> Open property workspace <ArrowRight size={16} /></button></div> }
