"use client";

import Link from "next/link";
import { useState } from "react";
import type { OpsJob } from "@pi/domain/operations";
import { paymentLabel, statusLabel } from "@pi/domain/operations";
import type { StoredDocument } from "@pi/domain/documents";
import { documentStatusLabel } from "@pi/domain/documents";
import type { SupportCase } from "@pi/domain/support";
import { formatDate, formatDateTime } from "@pi/domain/format";
import { act, useApi, usingApi } from "@/lib/api/use-api";
import { useStaffRole } from "@/lib/auth/roles";
import NeedsApi from "@/components/shell/needs-api";

type Detail = {
  property: { id: string; title: string; location: string; type: string; source: string; intent: string; createdBy: string; createdAt: string; mergedInto?: string | null };
  customerName: string | null;
  reportPublished: boolean;
  jobs: Pick<OpsJob, "id" | "product" | "status" | "payment" | "requestedAt">[];
  documents: Pick<StoredDocument, "id" | "type" | "status" | "reviewer">[];
  cases: Pick<SupportCase, "id" | "subject" | "kind" | "status">[];
  duplicates: { id: string; score: number; property?: { title: string; source: string; createdBy: string } }[];
};

/** One property's full record for staff: jobs, documents, cases, likely duplicates and merge. */
export default function PropertyRecord({ propertyId }: { propertyId: string }) {
  const { data, error, reload } = useApi<Detail>(`/v1/admin/properties/${encodeURIComponent(propertyId)}`);
  const { can } = useStaffRole();
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  if (!usingApi) return <NeedsApi title="Property record" />;
  if (error) return <main className="ops-page"><p className="ops-message ops-message--bad" role="alert">{error}</p></main>;
  if (!data) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;
  const p = data.property;

  const merge = async (fromId: string) => {
    if (!window.confirm(`Merge ${fromId} into ${p.id}? Its jobs, documents and cases move here. This cannot be undone.`)) return;
    const r = await act(`/v1/admin/properties/${encodeURIComponent(fromId)}/merge`, "POST", { into: p.id });
    setMessage(r.ok ? { tone: "ok", text: `${fromId} merged into ${p.id}.` } : { tone: "bad", text: r.message });
    if (r.ok) reload();
  };

  return (
    <main className="ops-page">
      <Link href="/customers" className="ops-back">← Properties</Link>
      <header className="ops-head">
        <div>
          <p className="ops-kicker">{p.id}{p.mergedInto ? ` · MERGED INTO ${p.mergedInto}` : ""}</p>
          <h1>{p.title} · {p.location}</h1>
          <p className="ops-muted">{data.customerName ?? "Customer"} · {p.intent} · added {formatDate(p.createdAt)} · {data.reportPublished ? "report delivered" : "no report yet"}</p>
        </div>
      </header>
      {message && <p className={`ops-message ops-message--${message.tone}`} role="status">{message.text}</p>}
      <div className="ops-detail">
        <div className="ops-main">
          <section className="ops-panel">
            <h2>Jobs ({data.jobs.length})</h2>
            {data.jobs.length === 0 ? <p className="ops-muted">No inspections booked.</p> : (
              <ul className="ops-queue">
                {data.jobs.map((j) => <li key={j.id}><Link href={`/ops/jobs/${j.id}`}><span className="ops-card-id">{j.id}</span> {j.product}</Link><small>{statusLabel[j.status]} · {paymentLabel[j.payment]} · requested {formatDateTime(j.requestedAt)}</small></li>)}
              </ul>
            )}
          </section>
          <section className="ops-panel">
            <h2>Documents ({data.documents.length})</h2>
            {data.documents.length === 0 ? <p className="ops-muted">None uploaded.</p> : (
              <ul className="ops-queue">{data.documents.map((d) => <li key={d.id}><span>{d.type}</span><small>{documentStatusLabel[d.status]}{d.reviewer ? ` · ${d.reviewer}` : ""}</small></li>)}</ul>
            )}
            <Link href="/documents">Open documents queue →</Link>
          </section>
          <section className="ops-panel">
            <h2>Support cases ({data.cases.length})</h2>
            {data.cases.length === 0 ? <p className="ops-muted">None.</p> : (
              <ul className="ops-queue">{data.cases.map((c) => <li key={c.id}><Link href={`/support/${c.id}`}><span className="ops-card-id">{c.id}</span> {c.subject}</Link><small>{c.kind} · {c.status}</small></li>)}</ul>
            )}
          </section>
        </div>
        <aside className="ops-side">
          <section className="ops-panel">
            <h2>Address / listing</h2>
            <p>{p.source}</p>
          </section>
          <section className="ops-panel">
            <h2>Possible duplicates</h2>
            {data.duplicates.length === 0 ? <p className="ops-muted">None found.</p> : (
              <ul className="ops-queue">
                {data.duplicates.map((d) => (
                  <li key={d.id}>
                    <Link href={`/customers/${d.id}`}><span className="ops-card-id">{d.id}</span> {d.property?.title}</Link>
                    <small>{d.property?.source} · similarity {Math.round(d.score * 100)}%</small>
                    {d.property && d.property.createdBy !== p.createdBy && <small>Added by another customer. Each buyer keeps their own record and report.</small>}
                    {can("properties.merge") && !p.mergedInto && d.property?.createdBy === p.createdBy && <button type="button" className="ops-button ops-button--small ops-button--ghost" onClick={() => void merge(d.id)}>Merge into this record</button>}
                  </li>
                ))}
              </ul>
            )}
            <p className="ops-muted">Merging is only possible for the same customer&apos;s records.</p>
          </section>
        </aside>
      </div>
    </main>
  );
}
