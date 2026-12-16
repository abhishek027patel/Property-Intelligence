"use client";

import Link from "next/link";
import { useState } from "react";
import type { SupportCase } from "@pi/domain/support";
import { stageLabel } from "@pi/domain/support";
import { formatDateTime } from "@pi/domain/format";
import { useApi, usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import { TableScroll } from "@/components/shell/table-scroll";

const statusText: Record<SupportCase["status"], string> = { OPEN: "Open", WAITING_ON_CUSTOMER: "Waiting on customer", IN_PROGRESS: "In progress", RESOLVED: "Resolved", CLOSED: "Closed" };

/** Support & disputes queue (SSOT 90, 140.4). */
export default function SupportList() {
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}) }).toString();
  const { data, error } = useApi<SupportCase[]>(`/v1/admin/cases${qs ? `?${qs}` : ""}`);
  if (!usingApi) return <NeedsApi title="Support & disputes" />;
  return (
    <main className="ops-page">
      <header className="ops-head"><div><p className="ops-kicker">SUPPORT</p><h1>Customer requests and disputes</h1></div></header>
      <div className="ops-filters">
        <label className="ops-field"><span>Status</span>
          <select className="ops-input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {Object.entries(statusText).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
        <label className="ops-field"><span>Type</span>
          <select className="ops-input" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">All</option><option value="QUESTION">Questions</option><option value="COMPLAINT">Complaints</option><option value="DISPUTE">Disputes</option>
          </select>
        </label>
      </div>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <TableScroll label="Support cases"><table className="ops-table">
        <thead><tr><th>Case</th><th>Type</th><th>Subject</th><th>Customer</th><th>Status</th><th>Updated</th></tr></thead>
        <tbody>
          {data?.length === 0 && <tr><td colSpan={6} className="ops-muted">No cases.</td></tr>}
          {data?.map((c) => (
            <tr key={c.id}>
              <td><Link href={`/support/${c.id}`} className="ops-card-id">{c.id}</Link></td>
              <td>{c.kind === "DISPUTE" ? `Dispute · ${c.stage ? stageLabel[c.stage] : ""}` : c.kind === "COMPLAINT" ? "Complaint" : "Question"}</td>
              <td>{c.subject}</td>
              <td>{c.customerName}</td>
              <td>{statusText[c.status]}</td>
              <td>{formatDateTime(c.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
    </main>
  );
}
