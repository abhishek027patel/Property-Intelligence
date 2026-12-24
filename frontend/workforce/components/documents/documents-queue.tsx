"use client";

import Link from "next/link";
import { useState } from "react";
import type { StoredDocument } from "@pi/domain/documents";
import { documentStatusLabel } from "@pi/domain/documents";
import type { DocumentStatus } from "@pi/domain/property";
import { formatDateTime } from "@pi/domain/format";
import { api } from "@/lib/api/client";
import { act, usingApi, useApiList } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import AiReviewPanel from "@/components/documents/ai-review-panel";
import PassportEntriesQueue from "@/components/documents/passport-entries-queue";
import PassportCorrectionsQueue from "@/components/documents/passport-corrections-queue";
import { TableScroll } from "@/components/shell/table-scroll";

type Row = StoredDocument & { propertyTitle: string };
const statuses = Object.keys(documentStatusLabel) as DocumentStatus[];

/** Documents queue (SSOT 21, 140.4): review status, professional review, notes. Not a title guarantee. */
export default function DocumentsQueue() {
  const [filter, setFilter] = useState<DocumentStatus | "">("UPLOADED");
  const { data, error, reload } = useApiList<Row>(`/v1/admin/documents${filter ? `?status=${filter}` : ""}`);
  const [open, setOpen] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  if (!usingApi) return <NeedsApi title="Documents queue" />;

  const view = async (d: Row) => {
    const { data: blob } = await api<Blob>(`/v1/documents/${encodeURIComponent(d.id)}/content`, { as: "blob" });
    window.open(URL.createObjectURL(blob), "_blank", "noopener");
  };

  return (
    <main className="ops-page">
      <header className="ops-head"><div><p className="ops-kicker">DOCUMENTS</p><h1>Documents queue</h1></div></header>
      <p className="ops-muted">Review is evidence intelligence, not a title guarantee. “Professionally reviewed” needs the reviewer&apos;s name.</p>
      <div className="ops-filters">
        <label className="ops-field"><span>Status</span>
          <select className="ops-input" value={filter} onChange={(e) => setFilter(e.target.value as DocumentStatus | "")}>
            <option value="">All</option>
            {statuses.map((s) => <option key={s} value={s}>{documentStatusLabel[s]}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      {message && <p className={`ops-message ops-message--${message.tone}`} role="status">{message.text}</p>}
      <TableScroll label="Documents"><table className="ops-table">
        <thead><tr><th>Document</th><th>Property</th><th>Status</th><th>Reviewer</th><th>Uploaded</th><th /></tr></thead>
        <tbody>
          {data?.length === 0 && <tr><td colSpan={6} className="ops-muted">Nothing in this status.</td></tr>}
          {data?.map((d) => (
            <tr key={d.id}>
              <td>{d.type}<br /><small className="ops-muted">{d.fileName}{d.documentDate ? ` · dated ${d.documentDate}` : ""}</small></td>
              <td><Link href={`/customers/${d.propertyId}`}>{d.propertyTitle}</Link></td>
              <td>{documentStatusLabel[d.status]}</td>
              <td>{d.reviewer ?? "—"}</td>
              <td>{formatDateTime(d.uploadedAt)}</td>
              <td>
                <button type="button" className="ops-button ops-button--small ops-button--ghost" onClick={() => void view(d)}>Open file</button>{" "}
                <button type="button" className="ops-button ops-button--small" onClick={() => setOpen(open === d.id ? null : d.id)}>Review</button>{" "}
                <button type="button" className="ops-button ops-button--small ops-button--ghost" aria-expanded={aiOpen === d.id} onClick={() => setAiOpen(aiOpen === d.id ? null : d.id)}>
                  AI summary{d.aiReview?.state === "AI_SUGGESTED" ? " · to check" : d.aiReview?.state === "REVIEWED" ? " · accepted" : ""}
                </button>
                {aiOpen === d.id && <AiReviewPanel key={`${d.id}-${d.aiReview?.createdAt ?? "none"}-${d.aiReview?.state ?? ""}`} doc={d} onDone={(ok, text) => { setMessage({ tone: ok ? "ok" : "bad", text }); if (ok) reload(); }} />}
                {open === d.id && <ReviewForm doc={d} onDone={(ok, text) => { setMessage({ tone: ok ? "ok" : "bad", text }); if (ok) { setOpen(null); reload(); } }} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
      <PassportEntriesQueue />
      <PassportCorrectionsQueue />
    </main>
  );
}

function ReviewForm({ doc, onDone }: { doc: Row; onDone: (ok: boolean, text: string) => void }) {
  const [status, setStatus] = useState<DocumentStatus>(doc.status === "UPLOADED" ? "SOURCE_CHECKED" : doc.status);
  const [note, setNote] = useState("");
  const [reviewer, setReviewer] = useState(doc.reviewer ?? "");
  return (
    <form className="ops-form" onSubmit={(e) => { e.preventDefault(); void act(`/v1/admin/documents/${encodeURIComponent(doc.id)}/status`, "PUT", { status, note, reviewer: reviewer.trim() || null }).then((r) => onDone(r.ok, r.ok ? "Status updated." : r.message)); }}>
      <label><span>New status</span>
        <select className="ops-input" value={status} onChange={(e) => setStatus(e.target.value as DocumentStatus)}>
          {statuses.map((s) => <option key={s} value={s}>{documentStatusLabel[s]}</option>)}
        </select>
      </label>
      <label><span>Professional reviewer (name)</span><input className="ops-input" value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="For example: Adv. R. Mehta" /></label>
      <label><span>Note (shown to the customer)</span><textarea className="ops-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <button type="submit" className="ops-button">Save</button>
    </form>
  );
}
