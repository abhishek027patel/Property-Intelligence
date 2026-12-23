"use client";

import { useState } from "react";
import { formatDate, formatDateTime } from "@pi/domain/format";
import { formatInrRange } from "@pi/domain/trust";
import { actualCostInr, formatRupees, PROJECT_STATUS_LABELS, QUOTE_REQUEST_STATUS_LABELS, type Project, type ProjectStatus, type QuoteRequest } from "@pi/domain/vendors";
import { act, useApi, usingApi } from "@/lib/api/use-api";
import { useStaffRole } from "@/lib/auth/roles";
import NeedsApi from "@/components/shell/needs-api";
import { TableScroll } from "@/components/shell/table-scroll";

const paidText = (p: Project) => {
  const paid = actualCostInr(p);
  return paid === null ? "nothing yet" : formatRupees(paid);
};

type Tab = "projects" | "requests";
type Outcome = "CONTINUE" | "CONFIRM_COMPLETION" | "CANCEL";

const OUTCOMES: Record<Outcome, string> = {
  CONTINUE: "Work continues",
  CONFIRM_COMPLETION: "Confirm the work is complete",
  CANCEL: "Cancel the project",
};

/** A disputed project: what each side said, and the staff decision. */
function Resolve({ p, onDone }: { p: Project; onDone: (text: string, ok: boolean) => void }) {
  const [outcome, setOutcome] = useState<Outcome>("CONTINUE");
  const [note, setNote] = useState("");
  const submit = async () => {
    const r = await act(`/v1/admin/vendor-projects/${encodeURIComponent(p.id)}/actions`, "POST", { type: "RESOLVE_DISPUTE", outcome, note });
    onDone(r.ok ? `${p.id}: ${OUTCOMES[outcome].toLowerCase()}.` : r.message, r.ok);
    if (r.ok) setNote("");
  };
  return (
    <div className="ops-form">
      <label className="ops-field"><span>Decision</span>
        <select className="ops-input" value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>
          {(Object.keys(OUTCOMES) as Outcome[]).map((o) => <option key={o} value={o}>{OUTCOMES[o]}</option>)}
        </select>
      </label>
      <label className="ops-field"><span>What you found (both sides see this)</span>
        <textarea className="ops-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="ops-actions"><button type="button" className="ops-button" onClick={() => void submit()} disabled={note.trim().length < 5}>Record the decision</button></div>
    </div>
  );
}

function Projects() {
  const { can } = useStaffRole();
  const [status, setStatus] = useState<ProjectStatus | "">("DISPUTED");
  const { data, error, reload } = useApi<Project[]>(`/v1/admin/vendor-projects?limit=200${status ? `&status=${status}` : ""}`);
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  return (
    <>
      <div className="ops-filters">
        <label className="ops-field"><span>Status</span>
          <select className="ops-input" value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus | "")}>
            {(Object.keys(PROJECT_STATUS_LABELS) as ProjectStatus[]).map((s) => <option key={s} value={s}>{PROJECT_STATUS_LABELS[s]}</option>)}
            <option value="">All</option>
          </select>
        </label>
      </div>
      {message && <p className={`ops-message ops-message--${message.tone}`} role="status">{message.text}</p>}
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <TableScroll label="Vendor projects"><table className="ops-table">
        <thead><tr><th>Project</th><th>Vendor</th><th>Status</th><th>Agreed price</th><th>Paid so far</th><th>Started</th><th><span className="sr-only">Details</span></th></tr></thead>
        <tbody>
          {data?.length === 0 && <tr><td colSpan={7} className="ops-muted">No projects here.</td></tr>}
          {data?.map((p) => (
            <tr key={p.id}>
              <td><span className="ops-card-id">{p.id}</span><br />{p.title} · {p.propertyId ?? "from a design"}</td>
              <td>{p.vendorName}</td>
              <td>{PROJECT_STATUS_LABELS[p.status]}{p.disputeReason ? <><br /><small>{p.disputeReason}</small></> : null}</td>
              <td>{formatRupees(p.contractInr)}</td>
              <td>{paidText(p)}</td>
              <td>{formatDate(p.createdAt)}</td>
              <td><button type="button" className="ops-button ops-button--small ops-button--ghost" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? "Hide" : "Details"}</button></td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
      {data?.filter((p) => p.id === open).map((p) => (
        <section key={p.id} className="ops-panel">
          <h2>{p.id} · {p.title}</h2>
          <p className="ops-muted">The agreed price is the accepted quote, not an actual cost. Paid so far counts invoices the customer marked paid (with GST).</p>
          <h3>Milestones</h3>
          <ul className="ops-queue">{p.milestones.map((m) => <li key={m.id}><span>{m.title} · {formatRupees(m.amountInr)}</span><small>{m.status.toLowerCase()} · due {formatDate(m.dueOn)}</small></li>)}</ul>
          <h3>Invoices</h3>
          {p.invoices.length === 0 ? <p className="ops-muted">None.</p> : <ul className="ops-queue">{p.invoices.map((i) => <li key={i.id}><span>{i.number} · {formatRupees(i.amountInr)} + GST {formatRupees(i.gstInr)}</span><small>{i.status.toLowerCase()} · issued {formatDate(i.issuedOn)}</small></li>)}</ul>}
          <h3>History</h3>
          <ul className="ops-queue">{p.history.map((h, n) => <li key={n}><span>{h.action}</span><small>{h.by} · {formatDateTime(h.at)}</small></li>)}</ul>
          {p.status === "DISPUTED" && can("vendor_projects.resolve") && (
            <>
              <h3>Settle the dispute</h3>
              <Resolve p={p} onDone={(text, ok) => { setMessage({ tone: ok ? "ok" : "bad", text }); if (ok) { setOpen(null); reload(); } }} />
            </>
          )}
        </section>
      ))}
    </>
  );
}

function Requests() {
  const { data, error } = useApi<QuoteRequest[]>("/v1/admin/quote-requests?limit=200");
  return (
    <>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <TableScroll label="Quote requests"><table className="ops-table">
        <thead><tr><th>Request</th><th>Work</th><th>City</th><th>Platform estimate</th><th>Vendors invited</th><th>Status</th><th>Closes</th></tr></thead>
        <tbody>
          {data?.length === 0 && <tr><td colSpan={7} className="ops-muted">No quote requests yet.</td></tr>}
          {data?.map((r) => (
            <tr key={r.id}>
              <td><span className="ops-card-id">{r.id}</span><br />{r.title} · {r.propertyId ?? "from a design"}{r.startedBy === "staff" ? " · started by staff" : ""}</td>
              <td>{r.category}</td>
              <td>{r.city}</td>
              <td>{r.estimate ? formatInrRange(r.estimate) : "—"}</td>
              <td>{r.invitedVendorIds.length}</td>
              <td>{QUOTE_REQUEST_STATUS_LABELS[r.status]}</td>
              <td>{formatDate(r.expiresAt)}</td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
    </>
  );
}

/** Vendor work (SSOT 37): quote requests and the projects that came from them, with dispute settlement. */
export default function VendorWork() {
  const { can } = useStaffRole();
  const [tab, setTab] = useState<Tab>("projects");
  if (!usingApi) return <NeedsApi title="Vendor work" />;
  const showRequests = can("quotes.manage");
  return (
    <main className="ops-page">
      <header className="ops-head"><div><p className="ops-kicker">PARTNERS</p><h1>Vendor work</h1></div></header>
      <p className="ops-muted">Vendors are invited in a neutral order. Estimates, quotes and actual costs are kept apart.</p>
      {showRequests && (
        <div className="ops-tabs" role="group" aria-label="Show">
          <button type="button" aria-pressed={tab === "projects"} className={tab === "projects" ? "is-active" : ""} onClick={() => setTab("projects")}>Projects</button>
          <button type="button" aria-pressed={tab === "requests"} className={tab === "requests" ? "is-active" : ""} onClick={() => setTab("requests")}>Quote requests</button>
        </div>
      )}
      {tab === "requests" && showRequests ? <Requests /> : <Projects />}
    </main>
  );
}
