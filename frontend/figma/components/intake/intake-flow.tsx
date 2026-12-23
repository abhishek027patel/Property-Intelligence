"use client";

/**
 * Property intake — 6-step flow (SSOT Phase 3), ported almost verbatim from the Figma prototype
 * (reference/figma-make/src/App.tsx). With customer accounts configured, the last step creates the property
 * record (POST /v1/properties) and offers inspection booking; otherwise it stays a preview on this device.
 * Document and photo uploads still stay in this tab (customer uploads are not connected yet).
 * Next: split into components, add per-step validation and a typed intake service.
 */
import React, { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { customerAuth, useCustomer } from "@/lib/customer/auth";
import { customerApi, errorText } from "@/lib/customer/api";
import BookInspection from "@/components/account/book-inspection";
import { INTAKE_CONSENT, INTAKE_INTENTS, INTAKE_PROPERTY_TYPES } from "@pi/domain/intake";

type SourceMode = "url" | "address" | "id";
type UploadedFile = { name: string; size: string; type: string; url?: string };
type IntakeDraft = {
  step: number;
  sourceMode: SourceMode;
  propertySource: string;
  propertyType: string;
  intent: string;
  bedrooms: string;
  area: string;
  city?: string;
};
const INTAKE_DRAFT_KEY = "pi.intake.draft";

const steps = [
  { number: "01", label: "Property", detail: "Identify the property" },
  { number: "02", label: "Information", detail: "Add what you know" },
  { number: "03", label: "Documents", detail: "Build context" },
  { number: "04", label: "Photos", detail: "Show the property" },
  { number: "05", label: "Review", detail: "Check and confirm" },
  { number: "06", label: "Start Intelligence", detail: "Create the record" },
];

const docSuggestions = [
  ["Sale agreement", "Ownership and transaction context"],
  ["Floor plan", "Layout, area and room mapping"],
  ["Tax receipt", "Property identity and status"],
  ["Society documents", "Building and maintenance context"],
];

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function Button({
  children,
  secondary,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  secondary?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button className={`button ${secondary ? "button--secondary" : ""}`} disabled={disabled} onClick={onClick}>
      <span>{children}</span>
      {!secondary && <i>→</i>}
    </button>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <span className="eyebrow"><i />{children}</span>;
}

function Field({
  label,
  value,
  placeholder,
  onChange,
  prefix,
  hint,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  prefix?: string;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <div className="field__control">
        {prefix && <b>{prefix}</b>}
        <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
        {value && <em>Ready</em>}
      </div>
      {hint && <small>{hint}</small>}
    </label>
  );
}

function PropertyModel({ active }: { active: boolean }) {
  return (
    <div className={`property-model ${active ? "is-scanning" : ""}`}>
      <div className="model-grid" />
      <div className="model-meta"><span>PROPERTY / INTAKE</span><span>{active ? "SOURCE ENTERED" : "AWAITING SOURCE"}</span></div>
      <div className="model-building">
        <div className="model-tower model-tower--rear">{Array.from({ length: 5 }, (_, index) => <i key={index} />)}</div>
        <div className="model-tower model-tower--front">{Array.from({ length: 7 }, (_, index) => <i key={index} />)}</div>
        <span className="model-target" />
        <span className="dimension dimension--h">PROPERTY WIDTH / UNKNOWN</span>
        <span className="dimension dimension--v">LEVEL DATA / PENDING</span>
      </div>
      <div className="scan-line" />
      <div className="model-status"><i /><span>{active ? "Ready to continue" : "Bring any property into focus"}</span></div>
    </div>
  );
}

function Dropzone({
  kind,
  onFiles,
}: {
  kind: "documents" | "photos";
  onFiles: (files: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const accept = kind === "photos" ? "image/*" : ".pdf,.doc,.docx,.jpg,.jpeg,.png";
  return (
    <div
      className={`dropzone ${dragging ? "is-dragging" : ""}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        onFiles(Array.from(event.dataTransfer.files));
      }}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          inputRef.current?.click();
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`Add ${kind}: drop files here or press Enter to browse`}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        onChange={(event) => onFiles(Array.from(event.target.files ?? []))}
      />
      <div className="upload-mark"><i /><i /></div>
      <strong>Drop {kind} here</strong>
      <span>or click to browse from your device</span>
      <small>{kind === "photos" ? "JPG, PNG, HEIC · Up to 20 MB each" : "PDF, DOC, JPG, PNG · Up to 25 MB each"}</small>
    </div>
  );
}

function StepHeader({
  index,
  title,
  body,
}: {
  index: string;
  title: string;
  body: string;
}) {
  return (
    <header className="step-header">
      <Eyebrow>Step {index} of 06</Eyebrow>
      <h1>{title}</h1>
      <p>{body}</p>
    </header>
  );
}

export function IntakeApp({ initialSource = "" }: { initialSource?: string }) {
  const [step, setStep] = useState(0);
  const [sourceMode, setSourceMode] = useState<SourceMode>("url");
  const [propertySource, setPropertySource] = useState(initialSource);
  const [propertyType, setPropertyType] = useState("Apartment");
  const [intent, setIntent] = useState("Considering purchase");
  const [bedrooms, setBedrooms] = useState("");
  const [area, setArea] = useState("");
  const [city, setCity] = useState("");
  const customer = useCustomer();
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [documents, setDocuments] = useState<UploadedFile[]>([]);
  const [photos, setPhotos] = useState<UploadedFile[]>([]);
  const [documentPreview, setDocumentPreview] = useState<UploadedFile | null>(null);
  useEffect(() => {
    if (!documentPreview) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setDocumentPreview(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [documentPreview]);
  const [started, setStarted] = useState(false);

  const addDocuments = (files: File[]) => {
    setDocuments((current) => [
      ...current,
      ...files.map((file) => ({
        name: file.name,
        size: formatSize(file.size),
        type: file.name.split(".").pop()?.toUpperCase() || "FILE",
      })),
    ]);
  };

  const addPhotos = (files: File[]) => {
    setPhotos((current) => [
      ...current,
      ...files
        .filter((file) => file.type.startsWith("image/"))
        .map((file) => ({
          name: file.name,
          size: formatSize(file.size),
          type: "PHOTO",
          url: URL.createObjectURL(file),
        })),
    ]);
  };

  // Save typed details on this device so the user can leave and continue later (SSOT 130.6).
  // Files are not saved: they stay in this tab until intake is connected to the platform.
  const [restored, setRestored] = useState(false);
  /* eslint-disable react-hooks/set-state-in-effect -- the saved draft is on this device: it can be read only after the server's HTML is taken over */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(INTAKE_DRAFT_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<IntakeDraft>;
        if (saved.step !== undefined) setStep(Math.min(Math.max(saved.step, 0), 4));
        if (saved.sourceMode) setSourceMode(saved.sourceMode);
        if (!initialSource && saved.propertySource) setPropertySource(saved.propertySource);
        if (saved.propertyType) setPropertyType(saved.propertyType);
        if (saved.intent) setIntent(saved.intent);
        if (saved.bedrooms) setBedrooms(saved.bedrooms);
        if (saved.area) setArea(saved.area);
        if (saved.city) setCity(saved.city);
      }
    } catch {
      /* ignore unreadable drafts */
    }
    setRestored(true);
  }, [initialSource]);
  /* eslint-enable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!restored) return;
    const draft: IntakeDraft = { step, sourceMode, propertySource, propertyType, intent, bedrooms, area, city };
    try {
      window.localStorage.setItem(INTAKE_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* storage unavailable: progress is not saved */
    }
  }, [restored, step, sourceMode, propertySource, propertyType, intent, bedrooms, area, city]);

  /** Creates the property record. Needs sign-in; the draft stays on this device across the sign-in redirect. */
  const startIntelligence = async () => {
    if (!CUSTOMER_ACCOUNTS) {
      setStarted(true);
      return;
    }
    if (!customer.signedIn) {
      void customerAuth.signIn("/properties/new");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await customerApi.createProperty({
        sourceMode,
        source: propertySource.trim(),
        propertyType,
        intent,
        ...(city.trim() ? { city: city.trim() } : {}),
        ...(bedrooms.trim() ? { bedrooms: bedrooms.trim() } : {}),
        ...(area.trim() ? { area: area.trim() } : {}),
        consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() },
      });
      setCreatedId(created.id);
      setStarted(true);
      try {
        window.localStorage.removeItem(INTAKE_DRAFT_KEY);
      } catch {
        /* nothing to clear */
      }
    } catch (e) {
      setSubmitError(errorText(e));
    } finally {
      setSubmitting(false);
    }
  };

  const canContinue = step !== 0 || propertySource.trim().length > 2;
  const next = () => setStep((current) => Math.min(5, current + 1));
  const back = () => setStep((current) => Math.max(0, current - 1));

  return (
    <div className="intake-app">
      <header className="topbar">
        <Link className="brand" href="/"><span>PI</span><strong>PROPERTY<br />INTELLIGENCE</strong></Link>
        <div className="topbar__centre"><i /><span>{CUSTOMER_ACCOUNTS ? "Add a property" : "Property intake · preview"}</span></div>
        <Link className="save-link" href="/">Save and exit</Link>
      </header>

      <div className="mobile-progress">
        <div><span>0{step + 1}</span><strong>{steps[step]?.label}</strong><small>{Math.round(((step + 1) / 6) * 100)}% complete</small></div>
        <div className="mobile-progress__track"><i style={{ transform: `scaleX(${(step + 1) / 6})` }} /></div>
      </div>

      <aside className="stepper">
        <div className="stepper__intro"><Eyebrow>New property</Eyebrow><h2>Start with<br />a property.</h2><p>You can begin with whatever you have. Add more context as you go.</p></div>
        <nav style={{ "--progress": step / (steps.length - 1) } as CSSProperties}>
          {steps.map((item, index) => (
            <button
              key={item.number}
              className={`${index === step ? "is-active" : ""} ${index < step ? "is-complete" : ""}`}
              onClick={() => index <= step && setStep(index)}
            >
              <span>{index < step ? "✓" : item.number}</span>
              <div><strong>{item.label}</strong><small>{item.detail}</small></div>
              {index === step && <i />}
            </button>
          ))}
        </nav>
        <div className="stepper__trust">{CUSTOMER_ACCOUNTS ? <><span>SAVED ON THIS DEVICE UNTIL YOU SUBMIT</span><p>Details are sent only when you create the property record in the last step. Files stay in this tab.</p></> : <><span>ON THIS DEVICE ONLY</span><p>Nothing you enter is sent anywhere yet. Details are saved in this browser; files stay in this tab.</p></>}</div>
      </aside>

      <main className="workspace">
        <div className="workspace__content">
          {step === 0 && (
            <section className="step-view">
              <StepHeader index="01" title="Which property?" body="Bring any property into the platform. Start with the source that is easiest for you." />
              <div className="source-tabs">
                {[
                  ["url", "Property URL", "Paste any listing or shared link"],
                  ["address", "Address", "Search for a known property"],
                  ["id", "Property ID", "Open an existing PI record"],
                ].map(([id, label, detail]) => (
                  <button key={id} className={sourceMode === id ? "is-active" : ""} onClick={() => { setSourceMode(id as SourceMode); setPropertySource(""); }}>
                    <span>{id === "url" ? "↗" : id === "address" ? "⌖" : "#"}</span><strong>{label}</strong><small>{detail}</small>
                  </button>
                ))}
              </div>
              <div className="source-input">
                {sourceMode === "url" && <Field label="Property URL" prefix="URL" value={propertySource} onChange={setPropertySource} placeholder="Paste a listing or property link" hint="Paste the link for reference. Reading listing pages automatically is not available yet, so add the key details in the next step." />}
                {sourceMode === "address" && <Field label="Property address" prefix="IN" value={propertySource} onChange={setPropertySource} placeholder="Start typing an address or project name" hint="An approximate address is enough to begin." />}
                {sourceMode === "id" && <Field label="Property Intelligence ID" prefix="PI" value={propertySource} onChange={setPropertySource} placeholder="For example: BLR-00421" hint="Property IDs appear on reports, passports and shared records." />}
              </div>
              <div className="reassurance"><i /><div><strong>Don’t have a link or full address?</strong><p>Enter the project, neighbourhood or any detail you know. We’ll help identify the property later.</p></div></div>
              <div className="step-one-visual"><PropertyModel active={propertySource.length > 2} /></div>
            </section>
          )}

          {step === 1 && (
            <section className="step-view">
              <StepHeader index="02" title="Add what you know." body="A few simple details help us prepare the right intelligence. Nothing here needs to be exact." />
              <div className="selection-block">
                <span className="selection-label" id="intake-property-type">What kind of property is this?</span>
                <div className="choice-grid" role="group" aria-labelledby="intake-property-type">
                  {INTAKE_PROPERTY_TYPES.map((item) => (
                    <button key={item} className={propertyType === item ? "is-selected" : ""} onClick={() => setPropertyType(item)}><span className="choice-shape" /><strong>{item}</strong>{propertyType === item && <i>✓</i>}</button>
                  ))}
                </div>
              </div>
              <div className="selection-block">
                <span className="selection-label" id="intake-intent">What are you doing with this property?</span>
                <div className="intent-grid" role="group" aria-labelledby="intake-intent">
                  {INTAKE_INTENTS.map((item) => (
                    <button key={item} className={intent === item ? "is-selected" : ""} onClick={() => setIntent(item)}><i /><span>{item}</span></button>
                  ))}
                </div>
              </div>
              <div className="optional-block">
                <div><strong>A little more context</strong><span>Optional</span></div>
                <div className="field-row">
                  <Field label="City" value={city} onChange={setCity} placeholder="For example: Indore" />
                  <Field label="Bedrooms" value={bedrooms} onChange={setBedrooms} placeholder="For example: 3" />
                  <Field label="Approximate area" value={area} onChange={setArea} placeholder="For example: 1,850 sq ft" />
                </div>
              </div>
              <p className="skip-note">You can skip optional details. Intelligence improves as information is added over time.</p>
            </section>
          )}

          {step === 2 && (
            <section className="step-view">
              <StepHeader index="03" title="Add property documents." body="Upload anything you have. We’ll identify, organize and extract the useful property information." />
              <Dropzone kind="documents" onFiles={addDocuments} />
              {documents.length > 0 ? (
                <div className="file-section">
                  <div className="file-section__head"><strong>Uploaded documents</strong><span>{documents.length} {documents.length === 1 ? "file" : "files"}</span></div>
                  <div className="file-list">
                    {documents.map((file, index) => (
                      <div key={`${file.name}-${index}`} className={documentPreview === file ? "is-previewing" : ""}>
                        <span className="file-icon">{file.type}</span>
                        <button onClick={() => setDocumentPreview(file)}><strong>{file.name}</strong><small>{file.size} · Ready for analysis</small></button>
                        <i className="file-status">✓</i>
                        <button className="remove" onClick={() => setDocuments(documents.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="suggestion-grid">
                  {docSuggestions.map(([title, detail]) => <div key={title}><span>+</span><strong>{title}</strong><p>{detail}</p></div>)}
                </div>
              )}
              <div className="privacy-note"><i /><span><strong>Documents stay in this browser for now.</strong> Once intake is connected, they are organised for review. Uploading is not a title check.</span></div>
            </section>
          )}

          {step === 3 && (
            <section className="step-view">
              <StepHeader index="04" title="Show us the property." body="Photos help establish visible condition and prepare a smarter inspection. Add what you already have." />
              <Dropzone kind="photos" onFiles={addPhotos} />
              {photos.length > 0 ? (
                <div className="photo-section">
                  <div className="file-section__head"><strong>Property photographs</strong><span>{photos.length} uploaded</span></div>
                  <div className="photo-grid">
                    {photos.map((photo, index) => (
                      <div key={`${photo.name}-${index}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- local preview of a file the user picked (blob URL); next/image cannot optimise it */}
                        <img src={photo.url} alt={photo.name} />
                        <span><strong>{index === 0 ? "Primary photo" : `Photo ${String(index + 1).padStart(2, "0")}`}</strong><small>{photo.name}</small></span>
                        <button onClick={() => setPhotos(photos.filter((_, itemIndex) => itemIndex !== index))}>×</button>
                        {index === 0 && <i>PRIMARY</i>}
                      </div>
                    ))}
                    <button className="add-photo" onClick={() => document.querySelector<HTMLInputElement>(".dropzone input")?.click()}><span>+</span>Add more</button>
                  </div>
                </div>
              ) : (
                <div className="photo-guidance">
                  <span>Helpful, not required</span>
                  <div>{["Building exterior", "Living spaces", "Kitchen & bathrooms", "Areas of concern"].map((item, index) => <p key={item}><i>0{index + 1}</i>{item}</p>)}</div>
                </div>
              )}
            </section>
          )}

          {step === 4 && (
            <section className="step-view">
              <StepHeader index="05" title="Review your property." body="Check the starting information. You can always add, correct or verify details after creating the property." />
              <div className="review-property">
                <div className="review-property__visual"><PropertyModel active /></div>
                <div className="review-property__info">
                  <div><span>PROPERTY SOURCE</span><button onClick={() => setStep(0)}>Edit</button></div>
                  <h2>{sourceMode === "id" ? `PI-${propertySource}` : propertySource}</h2>
                  <p>{propertyType} · {intent}</p>
                  <div className="review-tags"><span>{sourceMode === "url" ? "URL captured" : sourceMode === "address" ? "Address entered" : "Property ID"}</span>{bedrooms && <span>{bedrooms} bedrooms</span>}{area && <span>{area}</span>}</div>
                </div>
              </div>
              <div className="review-sections">
                <div><span className="review-icon">D</span><div><strong>Documents</strong><p>{documents.length ? `${documents.length} files added` : "No documents added yet"}</p></div><button onClick={() => setStep(2)}>{documents.length ? "Review" : "Add"}</button><i className={documents.length ? "complete" : ""}>{documents.length ? "✓" : "Optional"}</i></div>
                <div><span className="review-icon">P</span><div><strong>Property photos</strong><p>{photos.length ? `${photos.length} photographs uploaded` : "No photographs added yet"}</p></div><button onClick={() => setStep(3)}>{photos.length ? "Review" : "Add"}</button><i className={photos.length ? "complete" : ""}>{photos.length ? "✓" : "Optional"}</i></div>
                <div><span className="review-icon">I</span><div><strong>Starting intelligence</strong><p>Property identity, context and source readiness</p></div><span className="included">Included</span><i className="complete">✓</i></div>
              </div>
              <div className="review-readiness">
                <div className="readiness-ring"><strong>{documents.length || photos.length ? "72" : "48"}</strong><span>%</span></div>
                <div><span>INTELLIGENCE READINESS</span><strong>{documents.length || photos.length ? "Strong starting point" : "Ready to begin"}</strong><p>More evidence can be added at any time. You don’t need everything now.</p></div>
              </div>
            </section>
          )}

          {step === 5 && (
            <section className={`step-view confirmation ${started ? "is-started" : ""}`}>
              {!started ? (
                <>
                  <StepHeader index="06" title="Ready to start intelligence." body="We’ll create the property record and begin organizing what is known, what is missing and what to do next." />
                  <div className="start-card">
                    <div className="start-card__signal"><div><i /><i /><i /><i /><i /><i /></div><span>PI / READY</span></div>
                    <div className="start-card__content">
                      <span>NEW PROPERTY RECORD</span>
                      <h2>{propertyType}</h2>
                      <p>{sourceMode === "id" ? `Property ID: ${propertySource}` : propertySource}</p>
                      <div><span><small>Documents</small><strong>{documents.length || "—"}</strong></span><span><small>Photos</small><strong>{photos.length || "—"}</strong></span><span><small>Starting confidence</small><strong>Low — not inspected yet</strong></span></div>
                    </div>
                  </div>
                  <div className="what-next"><strong>What happens next</strong><div><span>01</span><p><b>Establish identity</b>Match the exact property and surrounding context.</p></div><div><span>02</span><p><b>Analyze inputs</b>Organize documents, photos and known information.</p></div><div><span>03</span><p><b>Show next actions</b>Reveal gaps, early signals and inspection options.</p></div></div>
                  {submitError && <p className="acct-alert" role="alert">{submitError}</p>}
                  <button className="start-intelligence" disabled={submitting} onClick={() => void startIntelligence()}>
                    <span>
                      <small>{CUSTOMER_ACCOUNTS && !customer.signedIn ? "SIGN IN TO CREATE" : "CREATE PROPERTY"}</small>
                      {submitting ? "Creating the property record…" : CUSTOMER_ACCOUNTS && !customer.signedIn ? "Sign in and create the property" : "Start Property Intelligence"}
                    </span>
                    <i>→</i>
                  </button>
                  <p className="consent">{INTAKE_CONSENT}</p>
                </>
              ) : createdId ? (
                <div className="success-view">
                  <div className="success-mark"><i>✓</i><span /><span /></div>
                  <Eyebrow>Property record created</Eyebrow>
                  <h1>Your property<br />is on record.</h1>
                  <div className="property-id"><span>PROPERTY ID</span><strong>{createdId}</strong></div>
                  <p>Next, book an inspection. Uploaded documents and photos stayed on this device; you can share them with our team after booking.</p>
                  <BookInspection propertyId={createdId} />
                  <Link className="button" href="/account"><span>Go to my properties</span><i>→</i></Link>
                </div>
              ) : (
                <div className="success-view">
                  <div className="success-mark"><i>✓</i><span /><span /></div>
                  <Eyebrow>Intake preview complete</Eyebrow>
                  <h1>Your property<br />is ready to submit.</h1>
                  <p>This preview does not create a record yet. When intake is connected, this step creates the property record and starts the Health Report process.</p>
                  <div className="property-id"><span>PROPERTY ID</span><strong>Assigned on submission</strong></div>
                  <div className="analysis-progress"><div><span>Platform connection</span><b>Not connected yet</b></div><small>Your details are saved on this device and will be here when you come back.</small></div>
                  <Link className="button" href="/properties/PI-IND-2026-000184/report"><span>See a sample report</span><i>→</i></Link>
                </div>
              )}
            </section>
          )}
        </div>

        {step < 5 && (
          <footer className="workspace__footer">
            <button className="back-button" onClick={back} disabled={step === 0}>← <span>Back</span></button>
            <span className="footer-note">{step === 2 || step === 3 ? "Uploads are optional. You can add them later." : "Details are saved on this device."}</span>
            <Button onClick={next} disabled={!canContinue}>{step === 4 ? "Confirm property" : step === 2 || step === 3 ? `Continue${(step === 2 ? documents : photos).length ? "" : " without upload"}` : "Continue"}</Button>
          </footer>
        )}
        {step === 5 && !started && (
          <footer className="workspace__footer workspace__footer--back"><button className="back-button" onClick={back}>← <span>Back to review</span></button></footer>
        )}
      </main>

      {documentPreview && (
        <div className="preview-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDocumentPreview(null); }}>
          <aside className="document-preview" role="dialog" aria-modal="true" aria-label={`Preview of ${documentPreview.name}`}>
            <header><div><span>DOCUMENT PREVIEW</span><strong>{documentPreview.name}</strong></div><button onClick={() => setDocumentPreview(null)}>×</button></header>
            <div className="document-sheet"><div className="sheet-mark">PI</div><span>PROPERTY DOCUMENT</span><h2>{documentPreview.name}</h2><p>Preview in this browser</p>{Array.from({ length: 9 }, (_, index) => <i key={index} className={index % 3 === 0 ? "short" : ""} />)}<div className="sheet-scan" /></div>
            <footer><span><i />Ready for analysis</span><strong>{documentPreview.type} · {documentPreview.size}</strong></footer>
          </aside>
        </div>
      )}
    </div>
  );
}
