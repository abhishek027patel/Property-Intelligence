"use client";

import Link from "next/link";
import { useState } from "react";
import type { CaseStatus, DisputeOutcome, DisputeStage, SupportCase } from "@pi/domain/support";
import { outcomeLabel, STAGE_ORDER, stageLabel } from "@pi/domain/support";
import { formatDateTime } from "@pi/domain/format";
import { act, useApi, usingApi } from "@/lib/api/use-api";
import { useStaffRole } from "@/lib/auth/roles";
import NeedsApi from "@/components/shell/needs-api";

/** One case: thread with internal notes, status, and (for disputes) stages and the outcome. */
export default function SupportCaseView({ caseId }: { caseId: string }) {
  const { data: c, error, reload } = useApi<SupportCase>(`/v1/admin/cases/${encodeURIComponent(caseId)}`);
  const { can } = useStaffRole();
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const [outcome, setOutcome] = useState<DisputeOutcome>("CORRECTION");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  if (!usingApi) return <NeedsApi title="Support case" />;
  if (error) return <main className="ops-page"><p className="ops-message ops-message--bad" role="alert">{error}</p></main>;
  if (!c) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;

  const run = async (path: string, method: "POST" | "PUT", body: unknown, ok: string) => {
    const r = await act(`/v1/admin/cases/${encodeURIComponent(c.id)}${path}`, method, body);
    setMessage(r.ok ? { tone: "ok", text: ok } : { tone: "bad", text: r.message });
    if (r.ok) reload();
    return r.ok;
  };
  const nextStages: DisputeStage[] = c.stage ? STAGE_ORDER.filter((s, i) => i === STAGE_ORDER.indexOf(c.stage!) + 1 || (c.stage === "PLATFORM_REVIEW" && s === "RESOLUTION")) : [];

  return (
    <main className="ops-page">
      <Link href="/support" className="ops-back">← Support</Link>
      <header className="ops-head">
        <div>
          <p className="ops-kicker">{c.id} · {c.kind}{c.jobId ? ` · ${c.jobId}` : ""}</p>
          <h1>{c.subject}</h1>
          <p className="ops-muted">{c.customerName} · opened {formatDateTime(c.createdAt)}</p>
        </div>
        {c.jobId && <Link className="ops-button ops-button--ghost ops-link-button" href={`/ops/jobs/${c.jobId}`}>Open job {c.jobId}</Link>}
      </header>
      {message && <p className={`ops-message ops-message--${message.tone}`} role={message.tone === "bad" ? "alert" : "status"}>{message.text}</p>}
      <div className="ops-detail">
        <div className="ops-main">
          <section className="ops-panel">
            <h2>Conversation</h2>
            <ol className="ops-thread">
              {c.messages.map((m, i) => (
                <li key={i} className={`ops-msg ops-msg--${m.from}${m.internal ? " ops-msg--internal" : ""}`}>
                  <small>{m.author} · {formatDateTime(m.at)}{m.internal ? " · internal note (customer cannot see)" : ""}</small>
                  <p>{m.text}</p>
                </li>
              ))}
            </ol>
            {c.status !== "CLOSED" && (
              <form className="ops-form" onSubmit={(e) => { e.preventDefault(); void run("/messages", "POST", { text, internal }, internal ? "Note added." : "Reply sent.").then((ok) => ok && setText("")); }}>
                <label><span>{internal ? "Internal note" : "Reply to the customer"}</span><textarea className="ops-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} /></label>
                <label className="ops-check"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note (not shown to the customer)</label>
                <button type="submit" className="ops-button" disabled={!text.trim()}>{internal ? "Add note" : "Send reply"}</button>
              </form>
            )}
          </section>
        </div>
        <aside className="ops-side">
          <section className="ops-panel">
            <h2>Status</h2>
            <select className="ops-input" value={c.status} disabled={c.status === "CLOSED"} onChange={(e) => void run("/status", "PUT", { status: e.target.value as CaseStatus }, "Status updated.")} aria-label="Case status">
              <option value="OPEN">Open</option><option value="IN_PROGRESS">In progress</option><option value="WAITING_ON_CUSTOMER">Waiting on customer</option><option value="RESOLVED">Resolved</option><option value="CLOSED">Closed</option>
            </select>
          </section>
          {c.kind === "DISPUTE" && c.stage && (
            <section className="ops-panel">
              <h2>Dispute (SSOT 90)</h2>
              <ol className="ops-stages">
                {STAGE_ORDER.map((s) => (
                  <li key={s} className={s === c.stage ? "is-current" : STAGE_ORDER.indexOf(s) < STAGE_ORDER.indexOf(c.stage!) ? "is-done" : ""}>{stageLabel[s]}</li>
                ))}
              </ol>
              {can("disputes.resolve") && nextStages.map((s) => (
                <button key={s} type="button" className="ops-button ops-button--ghost" onClick={() => void run("/stage", "PUT", { stage: s }, `Moved to ${stageLabel[s]}.`)}>Move to: {stageLabel[s]}</button>
              ))}
              {c.outcome ? (
                <p className="ops-message ops-message--ok">Outcome: {outcomeLabel[c.outcome.kind]} — {c.outcome.note} ({c.outcome.decidedBy})</p>
              ) : c.stage === "RESOLUTION" && can("disputes.resolve") ? (
                <form className="ops-form" onSubmit={(e) => { e.preventDefault(); void run("/outcome", "POST", { kind: outcome, note }, "Outcome recorded."); }}>
                  <label><span>Outcome</span>
                    <select className="ops-input" value={outcome} onChange={(e) => setOutcome(e.target.value as DisputeOutcome)}>
                      {Object.entries(outcomeLabel).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                    </select>
                  </label>
                  <label><span>Decision (shared with the customer)</span><textarea className="ops-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
                  {outcome === "REFUND" && <p className="ops-muted">A refund moves the job&apos;s payment to “refund pending”; record the payout in Payments.</p>}
                  <button type="submit" className="ops-button">Record outcome</button>
                </form>
              ) : null}
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
