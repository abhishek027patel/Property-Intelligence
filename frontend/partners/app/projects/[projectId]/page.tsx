"use client";

import { use, useState } from "react";
import { actualCostInr, gstWords, invoicedInr, type ProjectAction } from "@pi/domain/vendors";
import Chip from "@/components/chip";
import Registered from "@/components/registered";
import Shell from "@/components/shell";
import { act, openProtected, uploadFile, useApi } from "@/lib/api";
import { formatDate, formatDateTime, inr, projectStatusLabel, todayInIndia } from "@/lib/format";
import { SAMPLE_PROJECTS } from "@/lib/sample";
import type { ProjectView } from "@/lib/types";

type Run = (action: ProjectAction) => Promise<boolean>;

function Milestones({ p, run }: { p: ProjectView; run: Run }) {
  const [rows, setRows] = useState(p.milestones.length ? p.milestones.map((m) => ({ title: m.title, amount: String(m.amountInr), dueOn: m.dueOn })) : [{ title: "", amount: String(p.contractInr), dueOn: todayInIndia() }]);
  const sum = rows.reduce((n, r) => n + (Number(r.amount) || 0), 0);
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  if (p.status !== "AGREED") {
    return (
      <div className="pp-table-wrap" role="region" aria-label="Milestones" tabIndex={0}>
        <table className="pp-table">
          <thead>
            <tr>
              <th>Milestone</th>
              <th>Due</th>
              <th className="pp-num">Amount</th>
              <th>Status</th>
              <th>
                <span className="sr-only">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {p.milestones.map((m) => (
              <tr key={m.id}>
                <td>{m.title}</td>
                <td>{formatDate(m.dueOn)}</td>
                <td className="pp-num">{inr(m.amountInr)}</td>
                <td>{m.status === "PLANNED" ? "Planned" : m.status === "DONE" ? "Done, awaiting the customer" : "Confirmed by the customer"}</td>
                <td>
                  {p.status === "IN_PROGRESS" && m.status === "PLANNED" && (
                    <button type="button" className="pp-link" onClick={() => void run({ type: "MILESTONE_DONE", milestoneId: m.id })}>
                      Mark done
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="pp-form">
      <p className="pp-muted">Split the agreed price of {inr(p.contractInr)} into milestones the customer can follow. They must add up to the agreed price.</p>
      {rows.map((r, i) => (
        <div key={i} className="pp-two">
          <label className="pp-field">
            <span>Milestone {i + 1}</span>
            <input className="pp-input" value={r.title} onChange={(e) => set(i, { title: e.target.value })} />
          </label>
          <label className="pp-field">
            <span>Amount (₹)</span>
            <input className="pp-input" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} inputMode="numeric" />
          </label>
          <label className="pp-field">
            <span>Due</span>
            <input className="pp-input" type="date" value={r.dueOn} onChange={(e) => set(i, { dueOn: e.target.value })} />
          </label>
        </div>
      ))}
      <div className="pp-actions">
        <button type="button" className="pp-button is-quiet" onClick={() => setRows((rs) => [...rs, { title: "", amount: "", dueOn: todayInIndia() }])} disabled={rows.length >= 12}>
          Add a milestone
        </button>
        <span className="pp-money" aria-live="polite">
          {inr(sum)} of {inr(p.contractInr)}
        </span>
      </div>
      <div className="pp-actions">
        <button type="button" className="pp-button" onClick={() => void run({ type: "SET_MILESTONES", milestones: rows.map((r) => ({ title: r.title, amountInr: Number(r.amount), dueOn: r.dueOn })) })}>
          Save milestones
        </button>
        {p.milestones.length > 0 && (
          <button type="button" className="pp-button is-quiet" onClick={() => void run({ type: "START" })}>
            Start work
          </button>
        )}
      </div>
    </div>
  );
}

function Invoices({ p, run }: { p: ProjectView; run: Run }) {
  const [number, setNumber] = useState("");
  const [milestoneId, setMilestone] = useState("");
  const [amount, setAmount] = useState("");
  const [gst, setGst] = useState("0");
  const [issuedOn, setIssued] = useState(todayInIndia());
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const canAdd = p.status === "IN_PROGRESS" || p.status === "COMPLETED" || p.status === "COMPLETION_CONFIRMED";
  async function add() {
    let fileId: string | null = null;
    if (file) {
      const up = await uploadFile(file, "invoice");
      if (!up.ok) return setProblem(up.message);
      fileId = up.data.fileId;
    }
    setProblem(null);
    const ok = await run({ type: "ADD_INVOICE", number, milestoneId: milestoneId || null, amountInr: Number(amount), gstInr: Number(gst), issuedOn, fileId });
    if (ok) {
      setNumber("");
      setAmount("");
      setFile(null);
    }
  }
  const actual = actualCostInr({ ...p, customerId: "" });
  return (
    <>
      {p.invoices.length ? (
        <div className="pp-table-wrap" role="region" aria-label="Invoices" tabIndex={0}>
          <table className="pp-table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Date</th>
                <th className="pp-num">Amount</th>
                <th className="pp-num">GST</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {p.invoices.map((i) => (
                <tr key={i.id}>
                  <td>
                    {i.fileId ? (
                      <button type="button" className="pp-link" onClick={() => void openProtected(`/v1/partner-files/${i.fileId}/content`)}>
                        {i.number}
                      </button>
                    ) : (
                      i.number
                    )}
                  </td>
                  <td>{formatDate(i.issuedOn)}</td>
                  <td className="pp-num">{inr(i.amountInr)}</td>
                  <td className="pp-num">{inr(i.gstInr)}</td>
                  <td>{i.status === "PAID" ? `Paid on ${formatDate(i.paidOn ?? i.issuedOn)} (recorded by the customer)` : i.status === "DISPUTED" ? "Disputed by the customer" : "Issued"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="pp-empty">No invoices yet.</p>
      )}
      <p className="pp-muted" style={{ marginTop: 10 }}>
        Invoiced {inr(invoicedInr({ ...p, customerId: "" }))} of {inr(p.contractInr)} {gstWords(p)}.{actual !== null ? ` The customer recorded ${inr(actual)} as paid.` : ""} Payments are made directly
        to you; the platform does not handle them.
      </p>
      {canAdd && (
        <div className="pp-panel pp-form" style={{ marginTop: 16 }}>
          <h3>Add an invoice</h3>
          {problem && <p className="pp-alert" role="alert">{problem}</p>}
          <div className="pp-two">
            <label className="pp-field">
              <span>Invoice number</span>
              <input className="pp-input" value={number} onChange={(e) => setNumber(e.target.value)} />
            </label>
            <label className="pp-field">
              <span>For milestone (optional)</span>
              <select className="pp-input" value={milestoneId} onChange={(e) => setMilestone(e.target.value)}>
                <option value="">None</option>
                {p.milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="pp-field">
              <span>Amount before GST (₹)</span>
              <input className="pp-input" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" />
            </label>
            <label className="pp-field">
              <span>GST (₹)</span>
              <input className="pp-input" value={gst} onChange={(e) => setGst(e.target.value)} inputMode="numeric" />
            </label>
            <label className="pp-field">
              <span>Invoice date</span>
              <input className="pp-input" type="date" value={issuedOn} max={todayInIndia()} onChange={(e) => setIssued(e.target.value)} />
            </label>
            <label className="pp-field">
              <span>Invoice file (optional)</span>
              <input className="pp-input" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </div>
          <div className="pp-actions">
            <button type="button" className="pp-button" onClick={() => void add()}>
              Add invoice
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function Completion({ p, run }: { p: ProjectView; run: Run }) {
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [summary, setSummary] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const open = p.status === "IN_PROGRESS" || p.status === "COMPLETED";
  async function add() {
    if (!file) return setProblem("Choose a photo or document first.");
    const up = await uploadFile(file, "completion");
    if (!up.ok) return setProblem(up.message);
    setProblem(null);
    if (await run({ type: "ADD_COMPLETION_FILE", fileId: up.data.fileId, fileName: up.data.fileName, note })) {
      setFile(null);
      setNote("");
    }
  }
  return (
    <>
      {p.completion.length ? (
        <ul className="pp-list">
          {p.completion.map((c) => (
            <li key={c.fileId} className="pp-row">
              <div>
                <h3>{c.fileName}</h3>
                <p className="pp-small">
                  {c.note || "No note"} · {formatDateTime(c.uploadedAt)}
                </p>
              </div>
              <button type="button" className="pp-link" onClick={() => void openProtected(`/v1/partner-files/${c.fileId}/content`)}>
                Open
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pp-empty">No completion photos or documents yet. The customer checks the work against these.</p>
      )}
      {open && (
        <div className="pp-panel pp-form" style={{ marginTop: 16 }}>
          {problem && <p className="pp-alert" role="alert">{problem}</p>}
          <div className="pp-two">
            <label className="pp-field">
              <span>Photo or document</span>
              <input className="pp-input" type="file" accept="image/jpeg,image/png,application/pdf" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <label className="pp-field">
              <span>What it shows</span>
              <input className="pp-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Treated wall after repainting" />
            </label>
          </div>
          <div className="pp-actions">
            <button type="button" className="pp-button is-quiet" onClick={() => void add()}>
              Add to completion record
            </button>
          </div>
        </div>
      )}
      {p.status === "IN_PROGRESS" && (
        <div className="pp-panel pp-form" style={{ marginTop: 16 }}>
          <label className="pp-field">
            <span>Summary of the work done</span>
            <textarea className="pp-input" value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <div className="pp-actions">
            <button type="button" className="pp-button" onClick={() => void run({ type: "MARK_COMPLETED", note: summary })}>
              Mark work completed
            </button>
          </div>
          <p className="pp-hint">The customer then confirms the work. Their confirmation starts your warranty and counts towards your track record.</p>
        </div>
      )}
    </>
  );
}

function Project({ projectId }: { projectId: string }) {
  const project = useApi<ProjectView>(`/v1/partner/projects/${encodeURIComponent(projectId)}`, SAMPLE_PROJECTS[0] ?? null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  if (project.loading) return <p className="pp-muted" role="status">Loading the project…</p>;
  if (project.error || !project.data) return <p className="pp-alert" role="alert">{project.error?.message ?? "Project not found."}</p>;
  const p = project.data;
  const run: Run = async (action) => {
    const r = await act(`/v1/partner/projects/${p.id}/actions`, "POST", action);
    setMessage(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.message });
    if (r.ok) project.reload();
    return r.ok;
  };
  const [label, tone] = projectStatusLabel[p.status];
  return (
    <>
      <p className="pp-kicker">Project {p.id}</p>
      <h1 className="pp-title">{p.title}</h1>
      <div className="pp-meta" style={{ marginTop: 12 }}>
        <Chip label={label} tone={tone} />
        <span>Agreed price {inr(p.contractInr)} {gstWords(p)}</span>
        <span>{p.warrantyMonths ? `${p.warrantyMonths}-month warranty: ${p.warrantyTerms}` : "No warranty"}</span>
      </div>
      {message && (
        <p className={message.ok ? "pp-ok" : "pp-alert"} role={message.ok ? "status" : "alert"} style={{ marginTop: 16 }}>
          {message.text}
        </p>
      )}
      {p.status === "DISPUTED" && <p className="pp-note" style={{ marginTop: 16 }}>The customer raised a dispute: {p.disputeReason}. Our team will contact you both.</p>}
      {p.warranty && (
        <p className="pp-ok" style={{ marginTop: 16 }}>
          Completion confirmed. Warranty runs from {formatDate(p.warranty.startsOn)} to {formatDate(p.warranty.endsOn)}.
        </p>
      )}
      <section className="pp-section" aria-labelledby="contact">
        <h2 id="contact">Customer</h2>
        <div className="pp-panel">
          <p>{p.customerContact.name}</p>
          <p className="pp-small">
            {[p.customerContact.phone, p.customerContact.email].filter(Boolean).join(" · ") || "Contact details not given; use the phone number in your quote conversation."}
          </p>
          <p className="pp-muted" style={{ marginTop: 8 }}>
            Shared with you on {formatDate(p.customerContact.sharedAt)} when they chose your quote. Use it only for this work.
          </p>
        </div>
      </section>
      <section className="pp-section" aria-labelledby="ms">
        <h2 id="ms">Milestones</h2>
        <Milestones p={p} run={run} />
      </section>
      <section className="pp-section" aria-labelledby="inv">
        <h2 id="inv">Invoices</h2>
        <Invoices p={p} run={run} />
      </section>
      <section className="pp-section" aria-labelledby="done">
        <h2 id="done">Completion</h2>
        <Completion p={p} run={run} />
      </section>
      {p.status === "AGREED" && (
        <section className="pp-section" aria-labelledby="cancel">
          <h2 id="cancel">Cancel before starting</h2>
          <div className="pp-panel pp-form">
            <label className="pp-field">
              <span>Reason</span>
              <input className="pp-input" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            </label>
            <div className="pp-actions">
              <button type="button" className="pp-button is-danger" onClick={() => void run({ type: "CANCEL", reason: cancelReason })}>
                Cancel project
              </button>
            </div>
          </div>
        </section>
      )}
      <section className="pp-section" aria-labelledby="history">
        <h2 id="history">History</h2>
        <ul className="pp-list">
          {[...p.history].reverse().map((h, i) => (
            <li key={i} className="pp-small">
              {formatDateTime(h.at)} · {h.action}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  return (
    <Shell>
      <Registered>{() => <Project projectId={projectId} />}</Registered>
    </Shell>
  );
}
