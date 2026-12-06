"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { CaseKind, SupportCase } from "@pi/domain/support";
import { outcomeLabel, stageLabel } from "@pi/domain/support";
import { formatDateTime } from "@pi/domain/format";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { customerAuth, useCustomer } from "@/lib/customer/auth";
import { customerApi, errorText, type MyProperty } from "@/lib/customer/api";
import { AccountHeader } from "./my-properties";

const statusText: Record<SupportCase["status"], string> = { OPEN: "Open", WAITING_ON_CUSTOMER: "Waiting for your reply", IN_PROGRESS: "We are working on it", RESOLVED: "Resolved", CLOSED: "Closed" };

/** Help & requests (SSOT 90): questions, complaints and disputes about an inspection. */
export default function MyCases() {
  const { signedIn } = useCustomer();
  const [cases, setCases] = useState<SupportCase[] | null>(null);
  const [jobs, setJobs] = useState<{ id: string; label: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const load = () => customerApi.myCases().then(setCases).catch((e: unknown) => setError(errorText(e)));
  useEffect(() => {
    if (!CUSTOMER_ACCOUNTS || !signedIn) return;
    void load();
    customerApi.myProperties().then((ps: MyProperty[]) => setJobs(ps.flatMap((p) => p.jobs.map((j) => ({ id: j.id, label: `${j.id} · ${p.title}, ${p.location}` }))))).catch(() => undefined);
  }, [signedIn]);

  if (!CUSTOMER_ACCOUNTS || !signedIn) {
    return (
      <div className="acct-shell"><AccountHeader /><main className="acct-page acct-narrow">
        <h1>Help & requests</h1>
        {CUSTOMER_ACCOUNTS ? <button type="button" className="acct-button" onClick={() => void customerAuth.signIn("/account/support")}>Sign in</button> : <p className="acct-muted">Accounts are not open yet.</p>}
      </main></div>
    );
  }
  return (
    <div className="acct-shell">
      <AccountHeader />
      <main className="acct-page">
        <Link href="/account" className="acct-muted">← My properties</Link>
        <div className="acct-head"><div><p className="acct-kicker">HELP & REQUESTS</p><h1>Ask us or raise a concern</h1></div></div>
        {error && <p className="acct-alert" role="alert">{error}</p>}
        <NewCase jobs={jobs} onCreated={(c) => { setOpenId(c.id); void load(); }} />
        <ul className="acct-list">
          {cases?.map((c) => (
            <li key={c.id} className="acct-card acct-card--stack">
              <button type="button" className="acct-case-head" onClick={() => setOpenId(openId === c.id ? null : c.id)} aria-expanded={openId === c.id}>
                <span className="acct-id">{c.id}{c.jobId ? ` · ${c.jobId}` : ""}</span>
                <strong>{c.subject}</strong>
                <span className="acct-muted">{c.kind === "DISPUTE" && c.stage ? `Dispute · ${stageLabel[c.stage]}` : statusText[c.status]} · updated {formatDateTime(c.updatedAt)}</span>
              </button>
              {openId === c.id && <Thread c={c} onChange={() => void load()} />}
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

function NewCase({ jobs, onCreated }: { jobs: { id: string; label: string }[]; onCreated: (c: SupportCase) => void }) {
  const [kind, setKind] = useState<CaseKind>("QUESTION");
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [jobId, setJobId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const c = await customerApi.openCase({ kind, subject, text, jobId: jobId || null });
      setSubject("");
      setText("");
      onCreated(c);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="acct-form" onSubmit={(e) => void submit(e)}>
      <h2>New request</h2>
      <label>Type
        <select value={kind} onChange={(e) => setKind(e.target.value as CaseKind)}>
          <option value="QUESTION">A question</option>
          <option value="COMPLAINT">A complaint about our service</option>
          <option value="DISPUTE">I disagree with something in my report</option>
        </select>
      </label>
      {(kind === "DISPUTE" || jobs.length > 0) && (
        <label>Inspection {kind === "DISPUTE" ? "" : "(optional)"}
          <select value={jobId} onChange={(e) => setJobId(e.target.value)} required={kind === "DISPUTE"}>
            <option value="">{kind === "DISPUTE" ? "Choose the inspection" : "Not about a specific inspection"}</option>
            {jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}
          </select>
        </label>
      )}
      <label>Subject<input value={subject} maxLength={140} onChange={(e) => setSubject(e.target.value)} required minLength={3} /></label>
      <label>Details<textarea rows={4} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} required minLength={10} /></label>
      {kind === "DISPUTE" && <p className="acct-muted">We collect the evidence, ask the inspector to respond, review it, and if needed re-inspect. You will see each step here.</p>}
      {error && <p className="acct-alert" role="alert">{error}</p>}
      <button type="submit" className="acct-button" disabled={busy}>{busy ? "Sending…" : "Send"}</button>
    </form>
  );
}

function Thread({ c, onChange }: { c: SupportCase; onChange: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="acct-thread">
      {c.outcome && <p className="acct-ok">Decision: {outcomeLabel[c.outcome.kind]} — {c.outcome.note}</p>}
      <ol>
        {c.messages.map((m, i) => (
          <li key={i} className={m.from === "staff" ? "is-staff" : ""}>
            <small>{m.from === "staff" ? `Property Intelligence · ${m.author}` : "You"} · {formatDateTime(m.at)}</small>
            <p>{m.text}</p>
          </li>
        ))}
      </ol>
      {c.status !== "CLOSED" && (
        <form className="acct-form" onSubmit={(e) => { e.preventDefault(); customerApi.replyCase(c.id, text).then(() => { setText(""); onChange(); }).catch((err: unknown) => setError(errorText(err))); }}>
          <label>Reply<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} /></label>
          {error && <p className="acct-alert" role="alert">{error}</p>}
          <button type="submit" className="acct-button acct-button--ghost" disabled={!text.trim()}>Send reply</button>
        </form>
      )}
    </div>
  );
}
