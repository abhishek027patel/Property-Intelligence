"use client";

import { useState, type FormEvent } from "react";
import type { ArchivedPerson } from "@pi/domain/accounts";
import { formatDate, formatDateTime } from "@pi/domain/format";
import { formatInr } from "@pi/domain/trust";
import { api, ApiError } from "@/lib/api/client";
import { useApiList } from "@/lib/api/use-api";
import { TableScroll } from "@/components/shell/table-scroll";

type Row = { id: string; requestId: string; createdAt: string; detailsUntil: string | null; billingUntil: string | null; views: ArchivedPerson["views"] };

/** What is kept of deleted customers. privacy.archive only; opening one needs a reason, and every view is recorded. */
export default function LockedArchive() {
  const { data, error, reload } = useApiList<Row>("/v1/admin/privacy/archive");
  const [id, setId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [person, setPerson] = useState<ArchivedPerson | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const choose = (next: string | null) => { setId(next); setReason(""); setPerson(null); setProblem(null); };
  const open = async (e: FormEvent) => {
    e.preventDefault();
    setProblem(null);
    try {
      setPerson((await api<ArchivedPerson>(`/v1/admin/privacy/archive/${encodeURIComponent(id!)}/open`, { method: "POST", body: { reason: reason.trim() } })).data);
      reload();
    } catch (x) {
      setProblem(x instanceof ApiError ? [x.message, ...x.problems].join(" ") : "Could not open it.");
    }
  };

  return (
    <section className="ops-panel" aria-labelledby="archive-title">
      <h2 id="archive-title">Locked archive</h2>
      <p className="ops-muted">What must be kept of deleted customers and vendors. Each part is erased by itself on its date. Opening one records your name and your reason.</p>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <TableScroll label="Locked archive"><table className="ops-table">
        <thead><tr><th>Request</th><th>Deleted</th><th>Contact details until</th><th>Billing until</th><th>Opened</th><th /></tr></thead>
        <tbody>
          {data?.map((a) => (
            <tr key={a.id}>
              <td className="ops-mono">{a.requestId}</td>
              <td>{formatDate(a.createdAt)}</td>
              <td>{a.detailsUntil ? formatDate(a.detailsUntil) : "Erased"}</td>
              <td>{a.billingUntil ? formatDate(a.billingUntil) : "None"}</td>
              <td>{a.views.length ? `${a.views.length}×, last by ${a.views[a.views.length - 1]!.by}` : "Never"}</td>
              <td><button type="button" className="ops-button ops-button--ghost" aria-expanded={id === a.id} onClick={() => choose(id === a.id ? null : a.id)}>{id === a.id ? "Close" : "Open"}</button></td>
            </tr>
          ))}
          {data?.length === 0 && <tr><td colSpan={6} className="ops-muted">The archive is empty.</td></tr>}
        </tbody>
      </table></TableScroll>
      {id && !person && (
        <form className="ops-fieldset" onSubmit={(e) => void open(e)}>
          <label className="ops-field"><span>Why do you need to see it?</span><input className="ops-input" value={reason} minLength={10} maxLength={500} required onChange={(e) => setReason(e.target.value)} /></label>
          <button type="submit" className="ops-button">Open and record my view</button>
        </form>
      )}
      {problem && <p className="ops-message ops-message--bad" role="alert">{problem}</p>}
      {person && (
        <div>
          {person.details ? (
            <>
              <h3>{person.details.name}</h3>
              <ul>
                {person.details.emails.map((x) => <li key={x}>{x}</li>)}
                {person.details.phones.map((x) => <li key={x}>{x}</li>)}
                {person.details.business && <li>{[person.details.business.name, person.details.business.gstin, person.details.business.cities.join(", ")].filter(Boolean).join(", ")} ({person.details.business.vendorId})</li>}
                {person.details.properties.map((p) => <li key={p.id}>{p.address} ({p.id})</li>)}
              </ul>
            </>
          ) : <p className="ops-muted">Contact details are erased.</p>}
          {person.billing && (
            <>
              <h3>Billing</h3>
              <ul>
                {person.billing.contacts.map((c) => <li key={`${c.name}|${c.email}|${c.phone}`}>{[c.name, c.email, c.phone].filter(Boolean).join(", ")}</li>)}
                {person.billing.payments.map((p) => <li key={`${p.jobId}|${p.recordedAt}|${p.kind}`}>{p.kind === "PAYMENT" ? "Payment" : "Refund"} of {formatInr(p.amountInr)} on {formatDateTime(p.recordedAt)} for {p.jobId}</li>)}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
