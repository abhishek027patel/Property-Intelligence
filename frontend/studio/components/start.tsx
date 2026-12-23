"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { DESIGN_LIMITS } from "@pi/domain/design";
import { AI_NOTICE, designs, errorMessage, leaveNote, type DesignListItem, type ReportOffer } from "@/lib/designs";
import { usingApi } from "@/lib/config";
import { signIn, useWho } from "@/lib/session";
import Composer from "./composer";
import Top, { SampleNotice } from "./top";

/** Loaded after the page itself: it starts below the first screen. */
const Story = lazy(() => import("./story"));
const Trace = lazy(() => import("./trace"));
const EXAMPLES = [
  { label: "Calm 2BHK in light oak", text: "A calm, modern 2BHK in light oak. Keep our dining table." },
  { label: "Bright 1BHK with a study desk", text: "A bright, minimal 1BHK in white, with a study desk." },
  { label: "Warm walnut, more storage", text: "A 2BHK in warm walnut, with more storage in both bedrooms." },
];
const DRAFT = "studio-draft";

function groupOf(iso: string): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(new Date(iso))) / 86_400_000);
  return days <= 0 ? "Today" : days < 7 ? "This week" : "Earlier";
}

/** The front door: one prompt box, with every past design beside it (SSOT 137.1: chat first). */
export default function Start() {
  const router = useRouter();
  const who = useWho();
  const [history, setHistory] = useState<DesignListItem[] | null>(null);
  const [ai, setAi] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offers, setOffers] = useState<ReportOffer[]>([]);
  /** The report being offered, and whether the customer agreed to use it (SSOT 137.6: consent first). */
  const [report, setReport] = useState<{ offer: ReportOffer; agreed: boolean } | null>(null);
  const [tracing, setTracing] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // A brief written before signing in comes back afterwards. Private windows may refuse storage.
    try {
      const saved = sessionStorage.getItem(DRAFT);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- on this device only: read after the server's HTML is taken over
      if (saved) setDraft(saved);
      sessionStorage.removeItem(DRAFT);
    } catch {
      /* no storage */
    }
  }, []);
  useEffect(() => {
    if (!who.signedIn) return;
    let live = true;
    designs.list().then((d) => { if (live) { setHistory(d.designs); setAi(d.ai); } }, (e: unknown) => live && setHistoryError(errorMessage(e)));
    // Without it the Studio still works: a report is an extra.
    designs.reports().then((r) => live && setOffers(r), () => undefined);
    return () => {
      live = false;
    };
  }, [who.signedIn]);

  async function start(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy || who.loading) return;
    if (!who.signedIn) {
      try {
        sessionStorage.setItem(DRAFT, text);
      } catch {
        /* no storage */
      }
      return void signIn("/");
    }
    setBusy(true);
    setError(null);
    try {
      const { view, notes } = await designs.start(text, report?.agreed ? report.offer.propertyId : null);
      if (notes) leaveNote(view!.design.id, notes);
      router.push(`/d/${view!.design.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  if (tracing) return (
    <div className="st-start">
      <Top returnTo="/" />
      <Suspense fallback={<p className="st-message" role="status">Loading…</p>}>
        <Trace onCancel={() => setTracing(false)} onSave={async (patch, summary) => {
          const view = await designs.create("Home from my floor plan", patch, summary);
          leaveNote(view.design.id, "The rooms are empty. Ask for furniture, or add a photo of a style you like. Room sizes come from your drawing, so check them on site.");
          router.push(`/d/${view.design.id}`);
        }} />
      </Suspense>
    </div>
  );
  let group = "";
  // For people who have not designed anything yet. Everyone else came to work.
  const story = !who.loading && (!usingApi || !who.signedIn || history?.length === 0);
  return (
    <>
    <div className="st-start">
      <div className="st-glow" aria-hidden="true" />
      <Top returnTo="/" />
      <div className="st-startbody">
        <nav className="st-history" aria-label="Your designs">
          <h2>Your designs</h2>
          {!who.signedIn && !who.loading && <p className="st-muted">Sign in to see your saved designs.</p>}
          {historyError && <p className="st-error" role="alert">{historyError}</p>}
          {who.signedIn && !history && !historyError && <p className="st-muted" role="status">Loading…</p>}
          {history?.length === 0 && <p className="st-muted">Nothing here yet. Your first design starts with one message.</p>}
          <ul>
            {history?.map((d) => {
              const g = groupOf(d.updatedAt), first = g !== group;
              group = g;
              return (
                <li key={d.id}>
                  {first && <h3>{g}</h3>}
                  <Link href={`/d/${d.id}`}>
                    <strong>{d.title}</strong>
                    <span>{d.latestVersion} version{d.latestVersion === 1 ? "" : "s"}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <main className="st-hero">
          <h1>What home shall we design?</h1>
          <p className="st-lede">Say it the way you would to a designer. You get a plan with real sizes that you can keep changing in a chat.</p>
          <Composer ref={box} value={draft} onChange={setDraft} onSubmit={start} busy={busy} big label="Describe the home you want" placeholder="A calm, modern 2BHK in light oak. Keep our dining table." button={busy ? "Designing…" : "Start designing"} maxLength={DESIGN_LIMITS.requestChars} />
          {ai && <p className="st-muted st-fine st-center">{AI_NOTICE}</p>}
          {report?.agreed && (
            <p className="st-about">Using the report of <strong>{report.offer.title}</strong>, {report.offer.location}
              <button type="button" className="st-link" onClick={() => setReport(null)}>Remove</button>
            </p>
          )}
          {report && !report.agreed && (
            <section className="st-consent" aria-labelledby="consent-title">
              <h2 id="consent-title">Use the report of {report.offer.title}, {report.offer.location}?</h2>
              <ul>
                <li>{report.offer.measuredRooms ? `The plan starts from the ${report.offer.measuredRooms} room sizes your inspector measured. How the rooms connect was not recorded.` : "The inspection did not record room sizes, so the plan starts from estimates."}</li>
                <li>{report.offer.openFindings ? `${report.offer.openFindings} open finding${report.offer.openFindings === 1 ? "" : "s"} from the report will show next to the design, with what each means for it.` : "The report has no open findings."}</li>
                <li>Only you see this. You can stop using the report at any time.</li>
              </ul>
              <div className="st-chips">
                <button type="button" className="st-button" onClick={() => { setReport({ ...report, agreed: true }); box.current?.focus(); }}>I agree, use it</button>
                <button type="button" className="st-link" onClick={() => setReport(null)}>Not now</button>
              </div>
            </section>
          )}
          {error && <p className="st-error" role="alert">{error}</p>}
          <div className="st-chips" role="group" aria-label="Examples">
            {!report && offers.slice(0, 3).map((o) => (
              <button key={o.propertyId} type="button" className="st-chip st-chip-report" onClick={() => setReport({ offer: o, agreed: false })}>
                Use the report of {o.title}, {o.location}
              </button>
            ))}
            <button type="button" className="st-chip st-chip-report" disabled={who.loading} onClick={() => (who.signedIn ? setTracing(true) : void signIn("/"))}>Start from my floor plan</button>
            {EXAMPLES.map((x) => (
              <button key={x.label} type="button" className="st-chip" onClick={() => { setDraft(x.text); box.current?.focus(); }}>
                {x.label}
              </button>
            ))}
          </div>
          <SampleNotice />
          {story && (
            <a className="st-cue" href="#story">See a home take shape
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
            </a>
          )}
        </main>
      </div>
    </div>
    {story && <Suspense fallback={null}><Story onStart={() => { window.scrollTo({ top: 0 }); box.current?.focus({ preventScroll: true }); }} /></Suspense>}
    </>
  );
}
