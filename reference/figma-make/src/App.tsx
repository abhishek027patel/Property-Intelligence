import { useEffect, useRef, useState } from "react";

type SourceMode = "url" | "address" | "id";
type UploadedFile = { name: string; size: string; type: string; url?: string };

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
      <div className="model-meta"><span>PROPERTY / INTAKE</span><span>{active ? "SOURCE DETECTED" : "AWAITING SOURCE"}</span></div>
      <div className="model-building">
        <div className="model-tower model-tower--rear">{Array.from({ length: 5 }, (_, index) => <i key={index} />)}</div>
        <div className="model-tower model-tower--front">{Array.from({ length: 7 }, (_, index) => <i key={index} />)}</div>
        <span className="model-target" />
        <span className="dimension dimension--h">PROPERTY WIDTH / UNKNOWN</span>
        <span className="dimension dimension--v">LEVEL DATA / PENDING</span>
      </div>
      <div className="scan-line" />
      <div className="model-status"><i /><span>{active ? "Ready to establish identity" : "Bring any property into focus"}</span></div>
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

function IntakeApp() {
  const [step, setStep] = useState(0);
  const [sourceMode, setSourceMode] = useState<SourceMode>("url");
  const [propertySource, setPropertySource] = useState("");
  const [propertyType, setPropertyType] = useState("Apartment");
  const [intent, setIntent] = useState("Considering purchase");
  const [bedrooms, setBedrooms] = useState("");
  const [area, setArea] = useState("");
  const [documents, setDocuments] = useState<UploadedFile[]>([]);
  const [photos, setPhotos] = useState<UploadedFile[]>([]);
  const [documentPreview, setDocumentPreview] = useState<UploadedFile | null>(null);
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

  const canContinue = step !== 0 || propertySource.trim().length > 2;
  const next = () => setStep((current) => Math.min(5, current + 1));
  const back = () => setStep((current) => Math.max(0, current - 1));

  return (
    <div className="intake-app">
      <header className="topbar">
        <a className="brand" href="#"><span>PI</span><strong>PROPERTY<br />INTELLIGENCE</strong></a>
        <div className="topbar__centre"><i /><span>Secure property intake</span></div>
        <button className="save-link">Save and exit</button>
      </header>

      <div className="mobile-progress">
        <div><span>0{step + 1}</span><strong>{steps[step].label}</strong><small>{Math.round(((step + 1) / 6) * 100)}% complete</small></div>
        <div className="mobile-progress__track"><i style={{ width: `${((step + 1) / 6) * 100}%` }} /></div>
      </div>

      <aside className="stepper">
        <div className="stepper__intro"><Eyebrow>New property</Eyebrow><h2>Start with<br />a property.</h2><p>You can begin with whatever you have. Add more context as you go.</p></div>
        <nav>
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
        <div className="stepper__trust"><span>PRIVATE BY DEFAULT</span><p>Your property data is encrypted and never shared without permission.</p></div>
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
                {sourceMode === "url" && <Field label="Property URL" prefix="URL" value={propertySource} onChange={setPropertySource} placeholder="Paste a listing or property link" hint="Works with most property portals, broker pages and shared links." />}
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
                <label>What kind of property is this?</label>
                <div className="choice-grid">
                  {["Apartment", "Independent home", "Villa", "Plot / land"].map((item) => (
                    <button key={item} className={propertyType === item ? "is-selected" : ""} onClick={() => setPropertyType(item)}><span className="choice-shape" /><strong>{item}</strong>{propertyType === item && <i>✓</i>}</button>
                  ))}
                </div>
              </div>
              <div className="selection-block">
                <label>What are you doing with this property?</label>
                <div className="intent-grid">
                  {["Considering purchase", "Already own it", "Preparing to sell", "Advising a client"].map((item) => (
                    <button key={item} className={intent === item ? "is-selected" : ""} onClick={() => setIntent(item)}><i /><span>{item}</span></button>
                  ))}
                </div>
              </div>
              <div className="optional-block">
                <div><strong>A little more context</strong><span>Optional</span></div>
                <div className="field-row">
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
              <div className="privacy-note"><i /><span><strong>Documents stay private.</strong> They are used only to build intelligence for this property.</span></div>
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
                <div><span className="review-icon">D</span><div><strong>Documents</strong><p>{documents.length ? `${documents.length} files ready for analysis` : "No documents added yet"}</p></div><button onClick={() => setStep(2)}>{documents.length ? "Review" : "Add"}</button><i className={documents.length ? "complete" : ""}>{documents.length ? "✓" : "Optional"}</i></div>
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
                      <div><span><small>Documents</small><strong>{documents.length || "—"}</strong></span><span><small>Photos</small><strong>{photos.length || "—"}</strong></span><span><small>Starting confidence</small><strong>{documents.length || photos.length ? "72%" : "48%"}</strong></span></div>
                    </div>
                  </div>
                  <div className="what-next"><strong>What happens next</strong><div><span>01</span><p><b>Establish identity</b>Match the exact property and surrounding context.</p></div><div><span>02</span><p><b>Analyze inputs</b>Organize documents, photos and known information.</p></div><div><span>03</span><p><b>Show next actions</b>Reveal gaps, early signals and inspection options.</p></div></div>
                  <button className="start-intelligence" onClick={() => setStarted(true)}><span><small>CREATE PROPERTY</small>Start Property Intelligence</span><i>→</i></button>
                  <p className="consent">By continuing, you confirm you are authorized to upload the information provided.</p>
                </>
              ) : (
                <div className="success-view">
                  <div className="success-mark"><i>✓</i><span /><span /></div>
                  <Eyebrow>Property created</Eyebrow>
                  <h1>Your property is now<br />in intelligence.</h1>
                  <p>We’ve created the property record and started analyzing the information you provided.</p>
                  <div className="property-id"><span>PROPERTY ID</span><strong>PI-BLR-00421</strong><i>Copied</i></div>
                  <div className="analysis-progress"><div><span>Identity matching</span><b>Complete</b></div><i><span /></i><small>Initial intelligence typically takes less than two minutes.</small></div>
                  <Button>Open property workspace</Button>
                </div>
              )}
            </section>
          )}
        </div>

        {step < 5 && (
          <footer className="workspace__footer">
            <button className="back-button" onClick={back} disabled={step === 0}>← <span>Back</span></button>
            <span className="footer-note">{step === 2 || step === 3 ? "Uploads are optional. You can add them later." : "Your progress is saved automatically."}</span>
            <Button onClick={next} disabled={!canContinue}>{step === 4 ? "Confirm property" : step === 2 || step === 3 ? `Continue${(step === 2 ? documents : photos).length ? "" : " without upload"}` : "Continue"}</Button>
          </footer>
        )}
        {step === 5 && !started && (
          <footer className="workspace__footer workspace__footer--back"><button className="back-button" onClick={back}>← <span>Back to review</span></button></footer>
        )}
      </main>

      {documentPreview && (
        <div className="preview-overlay" onMouseDown={() => setDocumentPreview(null)}>
          <aside className="document-preview" onMouseDown={(event) => event.stopPropagation()}>
            <header><div><span>DOCUMENT PREVIEW</span><strong>{documentPreview.name}</strong></div><button onClick={() => setDocumentPreview(null)}>×</button></header>
            <div className="document-sheet"><div className="sheet-mark">PI</div><span>PROPERTY DOCUMENT</span><h2>{documentPreview.name}</h2><p>Preview generated securely</p>{Array.from({ length: 9 }, (_, index) => <i key={index} className={index % 3 === 0 ? "short" : ""} />)}<div className="sheet-scan" /></div>
            <footer><span><i />Ready for analysis</span><strong>{documentPreview.type} · {documentPreview.size}</strong></footer>
          </aside>
        </div>
      )}
    </div>
  );
}

const homeCapabilities = [
  ["Condition intelligence", "Understand structure, electrical, plumbing, finishes and safety through evidence-led assessment.", "84"],
  ["Document intelligence", "Extract facts, identify gaps and connect property records to what they mean for the decision.", "92%"],
  ["Cost intelligence", "Translate condition into repair ranges, ownership outlook and negotiation leverage.", "₹2.8L"],
  ["Property Passport", "Preserve inspections, documents, repairs, assets and maintenance as a living property record.", "ACTIVE"],
];

function goToIntake() {
  window.history.pushState({}, "", "/intake");
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function HomePage() {
  const [faq, setFaq] = useState(0);
  const [property, setProperty] = useState("");

  return (
    <div className="home">
      <nav className="home-nav">
        <a className="brand" href="/"><span>PI</span><strong>PROPERTY<br />INTELLIGENCE</strong></a>
        <div><a href="#platform">Platform</a><a href="#report">Health Report</a><a href="#passport">Passport</a><a href="/property/PI-IND-2026-000184">Demo property</a><a href="#pricing">Pricing</a></div>
        <button onClick={goToIntake}>Check a property <i>→</i></button>
      </nav>

      <main>
        <section className="home-hero">
          <div className="home-grid" />
          <div className="home-hero__copy">
            <Eyebrow>Property intelligence / India</Eyebrow>
            <h1>Know the property<br />before you commit.</h1>
            <p>AI-powered property intelligence that helps you understand condition, documents, costs, risks and possibilities before making one of the biggest decisions of your life.</p>
            <div><Button onClick={goToIntake}>Get a Property Health Report</Button><a href="#platform">Explore Property Intelligence <i>→</i></a></div>
            <footer><span><strong>142</strong>Evidence points</span><span><strong>91%</strong>Analysis confidence</span><span><strong>Independent</strong>Assessment</span></footer>
          </div>
          <div className="home-hero__model"><PropertyModel active /></div>
        </section>

        <section className="home-intake">
          <div><Eyebrow>Start with a property</Eyebrow><h2>What property are you considering?</h2></div>
          <div className="home-search"><span>01</span><input value={property} onChange={(event) => setProperty(event.target.value)} placeholder="Enter an address, project name or paste a property URL" /><button onClick={goToIntake}>Check property <i>→</i></button></div>
          <p>An address is enough to begin. Add documents or inspection later.</p>
        </section>

        <section className="home-statement"><span>01 / PURPOSE</span><h2>Real estate shows you the property.<br /><b>We show you what it means.</b></h2><p>Not another listing portal. An independent intelligence layer for the property itself—before, during and long after purchase.</p></section>

        <section className="home-section" id="platform">
          <header><Eyebrow>Property intelligence</Eyebrow><h2>One property.<br /><b>Every signal connected.</b></h2><p>Condition, evidence, documents and costs become one coherent decision system.</p></header>
          <div className="capability-grid">
            {homeCapabilities.map(([title, text, metric], index) => <article key={title}><span>0{index + 1}</span><strong>{metric}</strong><h3>{title}</h3><p>{text}</p><i>Explore →</i></article>)}
          </div>
        </section>

        <section className="home-section home-how">
          <header><Eyebrow>How it works</Eyebrow><h2>Clarity in<br />four movements.</h2></header>
          <div>{[["01","Bring the property","Begin with an address, listing, Property ID or document."],["02","Build the evidence","Add documents, photographs and professional inspection."],["03","Generate intelligence","Connect findings, risks, costs and property context."],["04","Decide and act","Proceed, negotiate, transform or preserve the history."]].map(([i,t,p])=><article key={i}><span>{i}</span><div className="home-diagram"><i/><i/><i/></div><h3>{t}</h3><p>{p}</p></article>)}</div>
        </section>

        <section className="home-section home-report" id="report">
          <header><Eyebrow>Property Health Report</Eyebrow><h2>A report built<br /><b>for a decision.</b></h2><p>Not a checklist. A clear, evidence-backed view of what matters, what it may cost and what you should do next.</p></header>
          <div className="report-demo"><div className="report-score"><span>PROPERTY HEALTH</span><strong>84</strong><small>GOOD, WITH CONDITIONS</small></div><div><span>EXECUTIVE ASSESSMENT / 01</span><h3>Proceed with two conditions.</h3><p>No structural concerns were observed. Resolve moisture ingress and validate electrical load before commitment.</p>{[["Critical","Moisture ingress","₹48k–₹72k"],["Attention","Electrical validation","₹8k–₹16k"]].map(x=><div className="report-finding" key={x[1]}><i/ ><b>{x[0]}</b><span>{x[1]}</span><strong>{x[2]}</strong></div>)}</div></div>
        </section>

        <section className="home-section home-evidence">
          <header><Eyebrow>Evidence system</Eyebrow><h2>Every conclusion<br /><b>has a source.</b></h2></header>
          <div className="evidence-demo"><div className="evidence-scan"><span /><i>EV-042 / NORTH WALL</i><b>28.4%<small>MOISTURE</small></b></div><div>{[["EV-042","Moisture reading","Verified"],["DOC-018","Society complaint","Corroborates"],["EV-049","Sealant fatigue","Verified"],["AI-012","Shared-cause analysis","Review"]].map(x=><p key={x[0]}><code>{x[0]}</code><strong>{x[1]}</strong><span>{x[2]}</span></p>)}</div></div>
        </section>

        <section className="home-section home-cost">
          <header><Eyebrow>Cost and ownership intelligence</Eyebrow><h2>The price is not<br /><b>the cost.</b></h2><p>See repairs, transaction expenses, expected upkeep and risk reserve before the property becomes yours.</p></header>
          <div className="cost-demo"><div><span>ESTIMATED REMEDIATION</span><strong>₹2.8L</strong><p>Likely range ₹2.4L – ₹3.3L</p></div><div>{[["Waterproofing","26%","₹72k"],["Electrical","17%","₹48k"],["Plumbing","31%","₹86k"],["Finishes","19%","₹54k"]].map(x=><p key={x[0]}><span>{x[0]}</span><i><b style={{width:x[1]}} /></i><strong>{x[2]}</strong></p>)}</div><aside><span>5-YEAR OWNERSHIP OUTLOOK</span><strong>₹1.48Cr</strong><p>Purchase + transaction + repair + expected upkeep</p></aside></div>
        </section>

        <section className="home-section home-negotiation">
          <header><Eyebrow>Negotiation intelligence</Eyebrow><h2>Turn findings into<br /><b>clear leverage.</b></h2></header>
          <div><aside><span>SUPPORTED ADJUSTMENT</span><strong>₹3.1L</strong><small>High evidence strength</small></aside><article><Eyebrow>Buyer brief</Eyebrow><h3>Request remediation before close or adjust consideration.</h3><p>Evidence supports two specific conditions with direct repair ranges and a limited disruption allowance.</p><button>Generate negotiation brief →</button></article></div>
        </section>

        <section className="home-section home-passport" id="passport">
          <header><Eyebrow>Property Passport</Eyebrow><h2>A permanent memory<br /><b>for the property.</b></h2><p>The intelligence becomes the foundation for ownership, maintenance, transformation and eventual transfer.</p></header>
          <div className="passport-demo"><div><header><span>PI</span><i>RECORD ACTIVE</i></header><section><small>PROPERTY PASSPORT</small><h3>PIP-BLR-00421</h3><p>12, HAL 2nd Stage · Bengaluru</p></section><footer><span><small>Created</small>12 JUN 2025</span><span><small>Evidence</small>142 ITEMS</span><span><small>Custodian</small>A. KHANNA</span></footer></div><aside>{[["2025","Property acquired"],["2025","Repairs completed"],["2026","HVAC serviced"],["2027","Condition review"]].map((x,i)=><p key={`${x[0]}${x[1]}`} className={i===3?"future":""}><span>{x[0]}</span><i/><strong>{x[1]}</strong></p>)}</aside></div>
        </section>

        <section className="home-section home-ai">
          <header><Eyebrow>AI intelligence</Eyebrow><h2>Intelligence that<br /><b>shows its work.</b></h2></header>
          <div><div className="ai-symbol">{Array.from({length:8},(_,i)=><i key={i}/>)}</div><article><span>AI SYNTHESIS / 86% CONFIDENCE</span><h3>Three observations may share one underlying cause.</h3><p>Moisture evidence, exterior sealant fatigue and a monsoon-timed complaint indicate likely facade ingress. Confirm with a controlled water test before repair.</p><footer><span><strong>03</strong>Evidence items</span><span><strong>02</strong>Document sources</span><span><strong>01</strong>Recommended test</span></footer></article></div>
        </section>

        <section className="home-audiences"><article><Eyebrow>For buyers</Eyebrow><h2>Make the decision<br />with your eyes open.</h2><p>Know the risks, true costs and negotiation position before you commit.</p><Button onClick={goToIntake}>Intelligence for buyers</Button></article><article><Eyebrow>For sellers</Eyebrow><h2>Turn transparency<br />into confidence.</h2><p>Build an evidence-backed record and resolve uncertainty early.</p><button>Intelligence for sellers →</button></article></section>

        <section className="home-section home-trust">
          <header><Eyebrow>Built for trust</Eyebrow><h2>Independent by design.<br /><b>Evidence by default.</b></h2></header>
          <div>{[["Source attribution","Every finding links to its evidence, author and date."],["Visible confidence","Certainty, gaps and assumptions stay explicit."],["Professional review","Consequential conclusions pass through human review."],["No transaction bias","Conclusions are independent of purchase outcome."],["Controlled access","Sensitive data follows consent and permissions."],["Permanent history","Changes form an auditable property record."]].map(([t,p],i)=><article key={t}><span>0{i+1}</span><i/><h3>{t}</h3><p>{p}</p></article>)}</div>
        </section>

        <section className="home-section home-pricing" id="pricing">
          <header><Eyebrow>Simple pricing</Eyebrow><h2>Choose the depth<br />your decision needs.</h2></header>
          <div>{[["Digital Review","₹4,900","Property context, document extraction and early risk signals."],["Inspection + Report","₹14,900","Professional inspection, evidence, costs and decision brief."],["Owner Passport","₹6,900 / year","Living record, maintenance and transformation history."]].map(([t,v,p],i)=><article className={i===1?"featured":""} key={t}>{i===1&&<em>MOST COMPLETE</em>}<span>PROPERTY / 0{i+1}</span><h3>{t}</h3><p>{p}</p><strong>{v}</strong><Button onClick={goToIntake}>{i===1?"Get Health Report":"Get started"}</Button></article>)}</div>
        </section>

        <section className="home-section home-faq">
          <header><Eyebrow>Questions / Answers</Eyebrow><h2>Understand<br /><b>before you begin.</b></h2></header>
          <div>{[["What is a Property Health Report?","A decision-ready assessment of condition, documents, risks, likely repair costs and evidence."],["Is this a home inspection service?","It includes inspection, but connects evidence to costs, decisions and a permanent Property Passport."],["Can I use it for a resale apartment?","Yes. Scopes adapt to resale and new apartments, villas and independent homes."],["What happens after I purchase?","Your report becomes the baseline for a living Property Passport."]].map(([q,a],i)=><article className={faq===i?"open":""} key={q}><button onClick={()=>setFaq(faq===i?-1:i)}><span>0{i+1}</span><strong>{q}</strong><i>{faq===i?"−":"+"}</i></button><p>{a}</p></article>)}</div>
        </section>

        <section className="home-final"><div className="home-grid"/><Eyebrow>Start with the property</Eyebrow><h2>Know more.<br /><b>Risk less.</b></h2><p>Bring your next property into focus before you make the decision.</p><Button onClick={goToIntake}>Get a Property Health Report</Button></section>
      </main>

      <footer className="home-footer"><div><a className="brand" href="/"><span>PI</span><strong>PROPERTY<br />INTELLIGENCE</strong></a><h3>Know the property<br />before you commit.</h3></div><nav><span>Platform</span><a href="#platform">Property Intelligence</a><a href="#report">Health Report</a><a href="#passport">Passport</a><a href="#pricing">Pricing</a></nav><nav><span>Company</span><a href="#">Methodology</a><a href="#">Trust centre</a><a href="#">Contact</a></nav><small>© 2025 Property Intelligence Platform</small></footer>
    </div>
  );
}

const propertyCategories = [
  ["Structure", 88, "Good", "No major concerns observed", "good"],
  ["Electrical", 74, "Attention", "2 items need professional review", "warn"],
  ["Plumbing", 79, "Monitor", "Moisture source is unconfirmed", "blue"],
  ["Interior", 85, "Good", "Minor finish wear observed", "good"],
  ["Exterior", 81, "Good", "Sealant maintenance is due", "good"],
  ["Documents", 76, "2 gaps", "Completion certificate pending", "blue"],
] as const;

const propertyFindings = [
  { id: "F-014", title: "Possible moisture intrusion", location: "Primary bedroom · North wall", severity: "Medium", confidence: "Medium", summary: "Elevated surface moisture and localized paint blistering may indicate seasonal facade ingress.", evidence: ["EV-042", "EV-043", "EV-044", "EV-051", "EV-052", "EV-061"], action: "Professional review recommended", estimate: "₹18k–₹34k", tone: "warn" },
  { id: "F-009", title: "Distribution board labeling incomplete", location: "Utility · Electrical panel", severity: "Medium", confidence: "High", summary: "Four circuits are unlabelled and load distribution could not be fully verified during inspection.", evidence: ["EV-028", "EV-029", "DOC-006"], action: "Electrician validation before occupancy", estimate: "₹3k–₹7k", tone: "warn" },
  { id: "F-021", title: "Balcony sealant deterioration", location: "Living room balcony", severity: "Low", confidence: "High", summary: "Perimeter sealant shows age-related cracking without current evidence of active leakage.", evidence: ["EV-072", "EV-073", "EV-074", "EV-075"], action: "Plan preventive maintenance", estimate: "₹8k–₹12k", tone: "blue" },
];

function HealthRing() {
  return (
    <div className="pi-health-ring">
      <svg viewBox="0 0 240 240" aria-hidden="true"><circle cx="120" cy="120" r="104" /><circle className="health-value" cx="120" cy="120" r="104" pathLength="100" />{[0,1,2,3,4,5].map(index => <line key={index} x1="120" y1="8" x2="120" y2="17" transform={`rotate(${index * 60} 120 120)`} />)}</svg>
      <div><strong>82</strong><span>PROPERTY HEALTH</span><small>Good, with attention</small></div>
    </div>
  );
}

function FlagshipProperty() {
  const [activeFinding, setActiveFinding] = useState(propertyFindings[0]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeLayer, setActiveLayer] = useState("Report");
  const [intelOpen, setIntelOpen] = useState(false);
  const [passportEvent, setPassportEvent] = useState("2026-report");
  const [transformPosition, setTransformPosition] = useState(52);
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiState, setAiState] = useState<"ready" | "loading" | "answer">("answer");
  const openEvidence = (finding: typeof propertyFindings[number]) => { setActiveFinding(finding); setDrawerOpen(true); };
  const layers = ["Report", "Evidence", "Documents", "Costs", "Passport", "Transform", "Ask PI"];
  const askPI = (question: string) => {
    setAiQuestion(question);
    setAiState("loading");
    window.setTimeout(() => setAiState("answer"), 700);
  };

  const SectionTitle = ({ index, title, note }: { index: string; title: string; note?: string }) => (
    <div className="report-section-title"><div><span>{index}</span><h2>{title}</h2></div>{note && <p>{note}</p>}</div>
  );

  const ReportView = () => (
    <>
      <section className="report-cover">
        <div className="report-cover__copy"><Eyebrow>Property Health Report / 24 Jan 2026</Eyebrow><h1>Clear enough<br />to act on.</h1><p>Independent condition, document and cost intelligence for this property. Every consequential claim is linked to inspectable evidence.</p><div className="report-stamp"><i /><span><b>PROFESSIONALLY REVIEWED</b>Ar. N. Deshmukh · Reg. CA/2014/68124</span></div></div>
        <div className="report-score-panel"><HealthRing /><div><span>REPORT CONFIDENCE</span><strong>Medium–High</strong><small>78% · 64 verified items</small></div></div>
      </section>
      <nav className="report-subnav" aria-label="Report sections">{["Summary","Health","Critical findings","Systems","Documents","Costs","Recommendations","Evidence","Review"].map(item=><a href={`#${item.toLowerCase().replace(" ","-")}`} key={item}>{item}</a>)}</nav>
      <section className="report-summary" id="summary">
        <SectionTitle index="01 / EXECUTIVE SUMMARY" title="Proceed with three conditions." note="Decision support, not a guarantee of future performance." />
        <div className="report-summary__grid"><article><span>WHAT WE KNOW</span><p>The apartment is in generally good condition with no visible structural distress. Three manageable issues require resolution or verification.</p></article><article><span>EVIDENCE STRENGTH</span><p><b>64 verified items</b> across inspection, photographs, measurements and property documents.</p></article><article className="report-next"><span>WHAT TO DO NEXT</span><p>Resolve moisture uncertainty, validate electrical distribution and obtain the completion certificate before commitment.</p><button onClick={()=>setActiveLayer("Ask PI")}>Discuss this decision →</button></article></div>
      </section>
      <section className="report-health-section" id="health">
        <SectionTitle index="02 / PROPERTY HEALTH" title="Six systems. One connected view." note="Scores reflect observed condition and evidence confidence—not market value." />
        <div className="pi-condition-grid">{propertyCategories.map(([name,score,status,note,tone])=><article key={name}><header><span>{name}</span><i className={`pi-tone pi-tone--${tone}`} /></header><strong>{score}<small>/100</small></strong><div className="pi-score-line"><i style={{width:`${score}%`}} /></div><footer><span>{status}</span><p>{note}</p></footer></article>)}</div>
      </section>
      <section className="report-findings-section" id="critical-findings">
        <SectionTitle index="03 / CRITICAL FINDINGS" title="What requires attention." note="Ordered by decision impact, urgency and confidence." />
        <div className="report-finding-cards">{propertyFindings.map((finding,index)=><article key={finding.id}>
          <header><span><i className={`pi-tone pi-tone--${finding.tone}`} />{finding.severity.toUpperCase()} SEVERITY</span><b>{finding.id}</b></header>
          <div className="report-finding-copy"><span>{finding.location}</span><h3>{finding.title}</h3><p>{finding.summary}</p></div>
          <dl><div><dt>Confidence</dt><dd>{finding.confidence} <i className={`confidence-bars confidence-${index}`} /></dd></div><div><dt>Estimated cost</dt><dd>{finding.estimate}</dd></div><div><dt>Professional review</dt><dd className={index===0?"review-needed":"reviewed"}>{index===0?"Review required":"Reviewed"}</dd></div></dl>
          <div className="report-recommendation"><span>RECOMMENDATION</span><p>{finding.action}</p></div>
          <button onClick={()=>openEvidence(finding)}><span>{finding.evidence.length} evidence references</span><i>Open evidence chain →</i></button>
        </article>)}</div>
      </section>
      <section className="report-recommendations-section" id="recommendations">
        <SectionTitle index="04 / RECOMMENDATIONS" title="A sequenced plan, not a checklist." />
        <div className="pi-action-list">{[["01","Moisture specialist review","Before commitment","Professional opinion"],["02","Electrical load validation","Before occupancy","Recommendation"],["03","Completion certificate review","During legal review","Professional opinion"],["04","Balcony sealant maintenance","Within 6 months","Platform estimate"]].map(([i,t,time,type])=><article key={i} className={i==="01"?"primary":""}><span>{i}</span><div><strong>{t}</strong><p>{type}</p></div><i>{time}</i><button>Plan action →</button></article>)}</div>
      </section>
      <footer className="report-disclaimer"><span>REPORT BASIS</span><p>This report reflects evidence available on 24 January 2026. Cost ranges are indicative and exclude concealed conditions, taxes and scope changes. Obtain qualified professional and legal advice before commitment.</p></footer>
    </>
  );

  const EvidenceView = () => (
    <section className="layer-page"><SectionTitle index="EVIDENCE EXPLORER / 64 VERIFIED" title="Every claim has a source." note="Inspection evidence is immutable; interpretations remain versioned." />
      <div className="evidence-toolbar"><div>{["All evidence 64","Photos 38","Measurements 12","Documents 11","History 3"].map((x,i)=><button className={i===0?"is-active":""} key={x}>{x}</button>)}</div><button>Filter / sort</button></div>
      <div className="evidence-feature"><div className="evidence-feature__visual"><span>EV-042</span><i /><b>28.4%<small>MOISTURE READING</small></b></div><article><span>PRIMARY EVIDENCE</span><h2>North wall moisture reading</h2><p>Captured during on-site inspection and connected to finding F-014.</p><dl><div><dt>Timestamp</dt><dd>18 Jan 2026 · 10:42</dd></div><div><dt>Location</dt><dd>Primary bedroom · North wall</dd></div><div><dt>Verifier</dt><dd>R. Malhotra · Inspector</dd></div><div><dt>Confidence</dt><dd>High · 91%</dd></div><div><dt>Related document</dt><dd>DOC-011 · Society complaint</dd></div><div><dt>History</dt><dd>Captured → Verified → Reviewed</dd></div></dl><button onClick={()=>openEvidence(propertyFindings[0])}>Open evidence detail →</button></article></div>
      <div className="evidence-gallery">{["EV-042","EV-043","EV-044","EV-051","EV-052","EV-061","EV-072","EV-073"].map((id,index)=><button key={id} onClick={()=>openEvidence(propertyFindings[index<6?0:2])}><div className={`pi-evidence-image evidence-image-${index%3}`}><span/><i>{id}</i><b>{index===4?"REVIEWED":"VERIFIED"}</b></div><footer><strong>{index%3===0?"Inspector photograph":index%3===1?"Surface measurement":"Exterior correlation"}</strong><span>18 Jan 2026 · Indore</span></footer></button>)}</div>
    </section>
  );

  const DocumentsView = () => (
    <section className="layer-page"><SectionTitle index="DOCUMENT INTELLIGENCE" title="17 documents analyzed." note="Facts are extracted, linked to events and preserved with source context." />
      <div className="document-metrics">{[["12","Verified","good"],["03","Review required","warn"],["02","Incomplete","bad"]].map(([v,l,t])=><article key={l}><i className={`status-${t}`} /><strong>{v}</strong><span>{l}</span></article>)}</div>
      <div className="document-intelligence-grid"><div className="document-cards">{[["DOC-001","Registered sale deed","Extraction complete","Verified","Owner upload","14 Mar 2021","Property acquired"],["DOC-004","Approved floor plan","Extraction complete","Verified","Municipal record","22 Jun 2018","Property built"],["DOC-011","Society complaint","Extraction complete","Review required","Society archive","18 Aug 2023","Waterproofing"],["DOC-014","Completion certificate","Partial extraction","Incomplete","Seller upload","09 Jan 2026","Due diligence"]].map(([id,type,extract,review,source,date,event])=><article key={id}><header><span>{id}</span><i>{review}</i></header><h3>{type}</h3><dl><div><dt>Extraction</dt><dd>{extract}</dd></div><div><dt>Source</dt><dd>{source}</dd></div><div><dt>Date</dt><dd>{date}</dd></div><div><dt>Related event</dt><dd>{event}</dd></div></dl><button>Inspect source →</button></article>)}</div>
      <aside className="document-timeline"><span>PROPERTY DOCUMENT TIMELINE</span>{[["2018","Approved plan","Verified"],["2021","Sale deed","Verified"],["2023","Waterproofing invoice","Review"],["2025","Electrical warranty","Verified"],["2026","Inspection record","Current"]].map(([y,t,s])=><div key={t}><b>{y}</b><i/><p><strong>{t}</strong><span>{s}</span></p></div>)}</aside></div>
    </section>
  );

  const CostsView = () => (
    <section className="layer-page"><SectionTitle index="COST + DECISION INTELLIGENCE" title="Understand the range, not a false precision." note="Platform estimates are indicative and should be validated by qualified vendors." />
      <div className="cost-hero"><article><span>IMMEDIATE REPAIR ESTIMATE</span><strong>₹4.2L – ₹6.1L</strong><p>Platform estimate · Medium–High confidence</p><div className="range-track"><i/><b/></div></article><div>{[["Electrical","₹0.6L–₹0.9L","18%"],["Plumbing","₹0.8L–₹1.1L","22%"],["Waterproofing","₹1.2L–₹1.8L","31%"],["Interior repairs","₹0.9L–₹1.3L","23%"],["Contingency","₹0.7L–₹1.0L","15%"]].map(([t,v,w])=><p key={t}><span>{t}</span><i><b style={{width:w}}/></i><strong>{v}</strong></p>)}</div></div>
      <div className="cost-source-legend">{[["Platform Estimate","blue"],["Vendor Quotes","cyan"],["Actual Cost","green"]].map(([t,c])=><span key={t}><i className={c}/>{t}</span>)}</div>
      <SectionTitle index="TOTAL COST OF OWNERSHIP / 5 YEARS" title="The purchase price is only the start." />
      <div className="ownership-grid">{[["Purchase","₹1.12Cr"],["Registration","₹7.5L"],["Immediate repairs","₹5.1L"],["Renovation","₹8.4L"],["Interiors","₹6.2L"],["Financing","₹18.6L"],["Insurance","₹0.8L"],["Maintenance","₹4.2L"]].map(([t,v],i)=><article key={t}><span>0{i+1}</span><p>{t}</p><strong>{v}</strong></article>)}</div>
      <div className="negotiation-card"><div><span>NEGOTIATION INTELLIGENCE</span><h2>Evidence supports a measured adjustment.</h2><p>Market evidence and repair scope suggest a fact-based negotiation—not a guaranteed discount.</p></div><dl><div><dt>Asking price</dt><dd>₹1.18Cr</dd></div><div><dt>Estimated work</dt><dd>₹4.2L–₹6.1L</dd></div><div><dt>Comparable evidence</dt><dd>6 transactions</dd></div><div><dt>Suggested range</dt><dd>₹1.10Cr–₹1.14Cr</dd></div><div><dt>Confidence</dt><dd>Medium · 72%</dd></div></dl></div>
      <p className="cost-disclaimer">Market Evidence = observed external data · Platform Estimate = modelled range · Professional Opinion = attributed expert review · Recommendation = suggested next action. None represent financial advice or certainty.</p>
    </section>
  );

  const PassportView = () => {
    const events = [["2018-built","2018","Property built"],["2021-kitchen","2021","Kitchen renovation"],["2023-water","2023","Waterproofing"],["2025-electric","2025","Electrical upgrade"],["2026-inspection","2026","Inspection"],["2026-report","2026","Property Health Report"]];
    return <section className="layer-page passport-page"><SectionTitle index="PROPERTY PASSPORT / ACTIVE" title="A living digital record of the property." note="One identity, preserved through every decision and change." />
      <div className="passport-identity"><header><span>PI</span><i>VERIFIED DIGITAL IDENTITY</i></header><div><span>PROPERTY PASSPORT</span><h2>PI-IND-2026-000184</h2><p>3 BHK Apartment · Indore, Madhya Pradesh</p></div><footer>{[["Health","82 / 100"],["Evidence","64 items"],["Documents","17 analyzed"],["Inspections","02"],["Projects","03"],["Warranties","04"]].map(([t,v])=><span key={t}><small>{t}</small><strong>{v}</strong></span>)}</footer></div>
      <div className="passport-timeline">{events.map(([id,year,title],index)=><button key={id} className={passportEvent===id?"is-active":""} onClick={()=>setPassportEvent(id)}><span>{year}</span><i/><div><small>EVENT / 0{index+1}</small><strong>{title}</strong>{passportEvent===id&&<section><p><b>Evidence</b>{index===5?"64 connected items":"4 connected items"}</p><p><b>Documents</b>{index===5?"Report + inspection record":"Invoice + scope"}</p><p><b>Cost</b>{index===0?"Original record":"₹48,000 verified"}</p><p><b>Provider</b>{index===5?"Property Intelligence":"Verified service partner"}</p><p><b>Verification</b>Source verified</p><p><b>Warranty</b>{index>1?"Active":"Not applicable"}</p></section>}</div></button>)}</div>
    </section>;
  };

  const TransformView = () => (
    <section className="layer-page"><SectionTitle index="PROPERTY TRANSFORMATION" title="See what this property could become." note="Aspirational previews grounded in condition, scope, budget and buildability." />
      <div className="transform-controls"><div><span>ROOM</span>{["Kitchen","Living room","Primary bedroom"].map((x,i)=><button className={i===0?"is-active":""} key={x}>{x}</button>)}</div><div><span>STYLE</span>{["Quiet modern","Minimal","Contemporary"].map((x,i)=><button className={i===0?"is-active":""} key={x}>{x}</button>)}</div><div><span>BUDGET</span>{["₹3L–₹5L","₹5L–₹8L"].map((x,i)=><button className={i===0?"is-active":""} key={x}>{x}</button>)}</div></div>
      <div className="transform-visual"><img src="/kitchen-transformation.jpg" alt="Current and potential kitchen renovation visualization" /><div className="transform-mask" style={{width:`${100-transformPosition}%`}}/><i style={{left:`${transformPosition}%`}}><b>↔</b></i><span className="transform-current">CURRENT</span><span className="transform-potential">POTENTIAL / AI VISUALIZATION</span><input aria-label="Compare current and potential kitchen" type="range" min="5" max="95" value={transformPosition} onChange={event=>setTransformPosition(Number(event.target.value))}/></div>
      <div className="transform-brief"><div><span>KITCHEN / RECOMMENDED SCOPE</span><h2>Improve workflow. Preserve service points.</h2><p>Retain plumbing and electrical locations to control cost. Replace cabinetry, counter, task lighting and high-wear finishes.</p></div><dl><div><dt>Estimated cost</dt><dd>₹3.2L–₹4.8L</dd></div><div><dt>Timeline</dt><dd>4–6 weeks</dd></div><div><dt>Scope confidence</dt><dd>Medium · site validation needed</dd></div></dl></div>
      <div className="transform-plan">{[["01","Condition-led scope","Resolve under-sink moisture before joinery."],["02","Design preview","Quiet modern · charcoal + pale stone."],["03","Vendor shortlist","3 verified kitchen specialists in Indore."],["04","Project timeline","Survey → design → fabrication → install."]].map(([i,t,p])=><article key={i}><span>{i}</span><h3>{t}</h3><p>{p}</p><button>Review →</button></article>)}</div>
    </section>
  );

  const AskView = () => (
    <section className="layer-page ai-page"><SectionTitle index="PROPERTY ANALYST / PI-IND-2026-000184" title="Ask this property." note="Answers use this property's evidence, documents, costs and inspection history." />
      <div className="ai-conversation"><div className="ai-question"><span>YOU</span><p>{aiQuestion || "Is this property worth buying?"}</p></div>
        <div className={`ai-answer ${aiState==="loading"?"is-loading":""}`}><header><div className="ai-mark">PI</div><span>PROPERTY ANALYST <i>{aiState==="loading"?"ANALYZING 64 SOURCES":"MEDIUM–HIGH CONFIDENCE"}</i></span></header>
          {aiState==="loading"?<div className="ai-stream"><i/><i/><i/></div>:<><h2>Worth considering—with three conditions.</h2><p>Based on available evidence, the property is in generally good condition. Before making an offer, investigate the moisture source, validate electrical distribution, and obtain the completion certificate.</p>
          <div className="ai-citations">{propertyFindings.slice(0,2).map(f=><button key={f.id} onClick={()=>openEvidence(f)}><span>{f.id}</span><strong>{f.title}</strong><i>{f.evidence.length} sources →</i></button>)}</div>
          <footer><span>Confidence 78% · Professionally reviewed conclusions are marked</span><button>Request human review</button></footer></>}</div></div>
      <div className="ai-suggestions"><span>SUGGESTED QUESTIONS</span>{["Show me the evidence","What should I negotiate?","What will this property cost me over 5 years?","What should I repair first?","Which documents need review?"].map(q=><button key={q} onClick={()=>askPI(q)}>{q}<i>→</i></button>)}</div>
      <form className="ai-input" onSubmit={event=>{event.preventDefault();if(aiQuestion.trim())askPI(aiQuestion)}}><input aria-label="Ask about this property" value={aiQuestion} onChange={event=>setAiQuestion(event.target.value)} placeholder="Ask a question about this property…" /><button type="submit">Analyze →</button></form>
    </section>
  );

  return (
    <div className="pi-os">
      <header className="pi-topbar">
        <a className="brand" href="/"><span>PI</span><strong>PROPERTY<br />INTELLIGENCE</strong></a>
        <div className="pi-property-switcher"><span>ACTIVE PROPERTY</span><strong>3 BHK Apartment · Indore</strong><i>⌄</i></div>
        <div className="pi-top-actions"><button>Share</button><button>Download report</button><span>AM</span></div>
      </header>

      <aside className="pi-rail">
        <div className="pi-rail__property"><span>PROPERTY / 01</span><strong>PI-IND-2026-000184</strong><small>Last updated today, 10:42</small></div>
        <nav>{layers.map((item,index)=><button key={item} className={activeLayer===item?"is-active":""} onClick={()=>setActiveLayer(item)}><span>0{index+1}</span><strong>{item}</strong>{item==="Evidence"&&<i>64</i>}{item==="Documents"&&<i>17</i>}</button>)}</nav>
        <div className="pi-rail__status"><i /><div><strong>Analysis current</strong><span>64 verified evidence items</span></div></div>
      </aside>

      <main className={`pi-workspace report-workspace layer-${activeLayer.toLowerCase().replace(" ","-")}`}>
        <div className="pi-mobile-context"><span>PI-IND-2026-000184</span><button onClick={()=>setIntelOpen(!intelOpen)}>Intelligence {intelOpen?"−":"+"}</button></div>
        <header className="pi-object-header">
          <div><Eyebrow>Active Property</Eyebrow><h1>3 BHK Apartment</h1><p>Indore, Madhya Pradesh · Report issued 24 Jan 2026</p></div>
          <div className="pi-object-id"><span>PROPERTY ID</span><strong>PI-IND-2026-000184</strong><i>VERIFIED OBJECT</i></div>
        </header>
        {activeLayer==="Report"&&<ReportView />}
        {activeLayer==="Evidence"&&<EvidenceView />}
        {activeLayer==="Documents"&&<DocumentsView />}
        {activeLayer==="Costs"&&<CostsView />}
        {activeLayer==="Passport"&&<PassportView />}
        {activeLayer==="Transform"&&<TransformView />}
        {activeLayer==="Ask PI"&&<AskView />}
      </main>

      <aside className={`pi-intelligence ${intelOpen?"is-open":""}`}>
        <header><div><span>PI / INTELLIGENCE</span><strong>Property brief</strong></div><i>LIVE</i></header>
        <section className="pi-intel-summary"><span>DECISION SIGNAL</span><h2>Proceed with<br />three conditions.</h2><p>The property is in generally good condition. Resolve the moisture uncertainty, validate electrical distribution and obtain the missing completion certificate.</p><div><span><i /> No structural concern</span><span><i /> Manageable remediation</span><span><i /> Two verification gaps</span></div></section>
        <section className="pi-intel-confidence"><header><span>INTELLIGENCE CONFIDENCE</span><strong>78%</strong></header><div><i /></div><p>Medium–High · supported by 64 verified evidence items across 6 sources.</p></section>
        <section className="pi-intel-cost"><span>ESTIMATED REMEDIATION</span><strong>₹29k–₹53k</strong><div><i /><b /></div><p>Includes three open findings. Excludes intrusive testing.</p></section>
        <section className="pi-intel-ai"><span>AI SYNTHESIS / 02</span><h3>Moisture evidence aligns with an exterior maintenance pattern.</h3><p>Four interior photos and two exterior observations indicate a shared source is plausible.</p><button onClick={()=>openEvidence(propertyFindings[0])}>View connected evidence →</button></section>
        <footer><button>Ask about this property</button><small>Answers cite property evidence.</small></footer>
      </aside>

      {drawerOpen&&<div className="pi-drawer-overlay" onMouseDown={()=>setDrawerOpen(false)}><aside className="pi-evidence-drawer" onMouseDown={event=>event.stopPropagation()}>
        <header><div><span>EVIDENCE DRAWER / {activeFinding.id}</span><strong>{activeFinding.title}</strong></div><button onClick={()=>setDrawerOpen(false)}>×</button></header>
        <div className="pi-drawer-context"><span>{activeFinding.location}</span><div><strong>{activeFinding.evidence.length} connected items</strong><i>{activeFinding.confidence} confidence</i></div></div>
        <div className="pi-evidence-grid">{activeFinding.evidence.map((id,index)=><article key={id}><div className={`pi-evidence-image evidence-image-${index%3}`}><span/><i>{id}</i><b>{index<activeFinding.evidence.length-1?"VERIFIED":"REVIEWED"}</b></div><footer><strong>{index%2===0?"Inspector photograph":"Condition detail"}</strong><span>18 Jan 2026 · 10:{42+index}</span></footer></article>)}</div>
        <section className="pi-evidence-chain"><span>CONCLUSION CHAIN</span><div><i>01</i><p><strong>Observation</strong>Surface moisture and paint blistering</p></div><div><i>02</i><p><strong>Correlation</strong>Exterior sealant wear at aligned location</p></div><div><i>03</i><p><strong>Finding</strong>Possible moisture intrusion</p></div></section>
        <footer><span><i /> Evidence chain complete</span><button>Download evidence set</button></footer>
      </aside></div>}
    </div>
  );
}

export default function App() {
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    const updatePath = () => setPath(window.location.pathname);
    window.addEventListener("popstate", updatePath);
    return () => window.removeEventListener("popstate", updatePath);
  }, []);

  if (path === "/intake") return <IntakeApp />;
  if (path.startsWith("/property/")) return <FlagshipProperty />;
  return <HomePage />;
}
