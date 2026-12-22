"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DESIGN_LIMITS, templateById } from "@pi/domain/design";
import { readDesignBrief } from "@pi/domain/design-requests";
import { designs, errorMessage, leaveNote, type DesignListItem } from "@/lib/designs";
import { signIn, useWho } from "@/lib/session";
import { replyNotes } from "@/lib/reply";
import Composer from "./composer";
import Top, { SampleNotice } from "./top";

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
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // A brief written before signing in comes back afterwards. Private windows may refuse storage.
    try {
      const saved = sessionStorage.getItem(DRAFT);
      if (saved) setDraft(saved);
      sessionStorage.removeItem(DRAFT);
    } catch {
      /* no storage */
    }
  }, []);
  useEffect(() => {
    if (!who.signedIn) return;
    let live = true;
    designs.list().then((d) => live && setHistory(d), (e: unknown) => live && setHistoryError(errorMessage(e)));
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
      const brief = readDesignBrief(text, (id) => templateById(id)!.data);
      const made = await designs.create({ title: brief.title, template: brief.templateId, request: text, patch: brief.result.ops, summary: brief.result.done.join(" ").slice(0, 400) });
      const note = [brief.templateNote, replyNotes(brief.result)].filter(Boolean).join("\n");
      if (note) leaveNote(made.design.id, note);
      router.push(`/d/${made.design.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  let group = "";
  return (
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
          <Composer ref={box} value={draft} onChange={setDraft} onSubmit={start} busy={busy} big label="Describe the home you want" placeholder="A calm, modern 2BHK in light oak. Keep our dining table." button={busy ? "Starting…" : "Start designing"} maxLength={DESIGN_LIMITS.requestChars} />
          {error && <p className="st-error" role="alert">{error}</p>}
          <div className="st-chips" role="group" aria-label="Examples">
            {EXAMPLES.map((x) => (
              <button key={x.label} type="button" className="st-chip" onClick={() => { setDraft(x.text); box.current?.focus(); }}>
                {x.label}
              </button>
            ))}
          </div>
          <SampleNotice />
        </main>
      </div>
    </div>
  );
}
