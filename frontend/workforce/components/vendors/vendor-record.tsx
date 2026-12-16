"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { formatDate, formatDateTime } from "@pi/domain/format";
import { formatRupees, LICENSED_CATEGORIES, PROJECT_STATUS_LABELS, type ProjectStatus, type ServiceCategory, type VendorDecision } from "@pi/domain/vendors";
import { api } from "@/lib/api/client";
import { act, useApi, usingApi } from "@/lib/api/use-api";
import { useStaffRole } from "@/lib/auth/roles";
import NeedsApi from "@/components/shell/needs-api";
import { stateSummary, type VendorRow } from "./vendor-types";

type Detail = VendorRow & { version: number; projects: { id: string; title: string; status: ProjectStatus; contractInr: number; createdAt: string }[] };

type Kind = VendorDecision["type"];

const KIND_LABELS: Record<Kind, string> = {
  VERIFY_BUSINESS: "Record the business check",
  ADD_LICENCE: "Record a professional licence",
  APPROVE: "Approve for leads",
  SUSPEND: "Suspend",
  REINSTATE: "Reinstate",
};

/** One vendor: profile, documents, the five states and staff decisions (SSOT 37). */
export default function VendorRecord({ vendorId }: { vendorId: string }) {
  const { can } = useStaffRole();
  const { data, error, reload } = useApi<Detail>(`/v1/admin/vendors/${encodeURIComponent(vendorId)}`);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [kind, setKind] = useState<Kind>("VERIFY_BUSINESS");
  const [note, setNote] = useState("");
  const [category, setCategory] = useState<ServiceCategory>(LICENSED_CATEGORIES[0] ?? "Electrical");
  const [number, setNumber] = useState("");
  const [authority, setAuthority] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  if (!usingApi) return <NeedsApi title="Vendor" />;
  if (error) return <main className="ops-page"><p className="ops-message ops-message--bad" role="alert">{error}</p></main>;
  if (!data) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;
  const v = data;

  const open = async (fileId: string) => {
    try {
      const { data: blob } = await api<Blob>(`/v1/partner-files/${encodeURIComponent(fileId)}/content`, { as: "blob" });
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
    } catch {
      setMessage({ tone: "bad", text: "That file could not be opened." });
    }
  };

  const decide = async (e: FormEvent) => {
    e.preventDefault();
    const decision: VendorDecision =
      kind === "SUSPEND" ? { type: kind, reason: note }
      : kind === "ADD_LICENCE" ? { type: kind, category, number, authority, expiresOn: expiresOn || null, note }
      : { type: kind, note };
    const r = await act(`/v1/admin/vendors/${encodeURIComponent(v.id)}/decisions`, "POST", decision);
    setMessage(r.ok ? { tone: "ok", text: `${KIND_LABELS[kind]}: recorded.` } : { tone: "bad", text: r.message });
    if (r.ok) {
      setNote("");
      setNumber("");
      setAuthority("");
      setExpiresOn("");
      reload();
    }
  };

  const available: Kind[] = v.suspended ? ["REINSTATE"] : ["VERIFY_BUSINESS", "ADD_LICENCE", ...(v.platformApproved ? [] : (["APPROVE"] as Kind[])), "SUSPEND"];
  const chosen: Kind = available.includes(kind) ? kind : (available[0] ?? "REINSTATE");

  return (
    <main className="ops-page">
      <Link href="/vendors" className="ops-back">← Vendors</Link>
      <header className="ops-head">
        <div>
          <p className="ops-kicker">{v.id}</p>
          <h1>{v.businessName}</h1>
          <p className="ops-muted">{v.contactName} · {v.phone}{v.email ? ` · ${v.email}` : ""} · registered {formatDate(v.createdAt)}</p>
        </div>
      </header>
      {message && <p className={`ops-message ops-message--${message.tone}`} role="status">{message.text}</p>}
      <div className="ops-detail">
        <div className="ops-main">
          <section className="ops-panel">
            <h2>States</h2>
            <p className="ops-muted">Five separate checks. None of them guarantees the quality of the vendor&apos;s work.</p>
            <dl className="ops-facts">
              {stateSummary(v.states).map((s) => (
                <div key={s.label}><dt>{s.label}</dt><dd><span className={`ops-pill ${s.ok ? "ops-pill--ok" : "ops-pill--warn"}`}>{s.value}</span></dd></div>
              ))}
            </dl>
            {v.businessVerified && <p className="ops-muted">Business checked by {v.businessVerified.by}, {formatDateTime(v.businessVerified.at)}: {v.businessVerified.note}</p>}
            {v.platformApproved && <p className="ops-muted">Approved by {v.platformApproved.by}, {formatDateTime(v.platformApproved.at)}: {v.platformApproved.note}</p>}
            {v.suspended && <p className="ops-message ops-message--bad">Suspended by {v.suspended.by}, {formatDateTime(v.suspended.at)}: {v.suspended.reason}</p>}
          </section>
          <section className="ops-panel">
            <h2>Licences ({v.licences.length})</h2>
            {v.licences.length === 0 ? <p className="ops-muted">None recorded.</p> : (
              <ul className="ops-queue">
                {v.licences.map((l) => <li key={`${l.category}-${l.number}`}><span>{l.category} · {l.number}</span><small>{l.authority} · {l.expiresOn ? `valid to ${formatDate(l.expiresOn)}` : "no expiry given"} · checked by {l.by}</small></li>)}
              </ul>
            )}
          </section>
          <section className="ops-panel">
            <h2>Projects ({v.projects.length})</h2>
            {v.projects.length === 0 ? <p className="ops-muted">No projects yet.</p> : (
              <ul className="ops-queue">
                {v.projects.map((p) => <li key={p.id}><span><span className="ops-card-id">{p.id}</span> {p.title}</span><small>{PROJECT_STATUS_LABELS[p.status]} · agreed {formatRupees(p.contractInr)} · {formatDate(p.createdAt)}</small></li>)}
              </ul>
            )}
          </section>
          {can("vendors.verify") && (
            <section className="ops-panel">
              <h2>Record a decision</h2>
              <form className="ops-form" onSubmit={(e) => void decide(e)}>
                <label className="ops-field"><span>Decision</span>
                  <select className="ops-input" value={chosen} onChange={(e) => setKind(e.target.value as Kind)}>
                    {available.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
                  </select>
                </label>
                {chosen === "ADD_LICENCE" && (
                  <>
                    <label className="ops-field"><span>Kind of work</span>
                      <select className="ops-input" value={category} onChange={(e) => setCategory(e.target.value as ServiceCategory)}>
                        {LICENSED_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </label>
                    <label className="ops-field"><span>Licence number</span><input className="ops-input" value={number} onChange={(e) => setNumber(e.target.value)} required /></label>
                    <label className="ops-field"><span>Issued by</span><input className="ops-input" value={authority} onChange={(e) => setAuthority(e.target.value)} required /></label>
                    <label className="ops-field"><span>Valid to (optional)</span><input className="ops-input" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} /></label>
                  </>
                )}
                <label className="ops-field"><span>{chosen === "SUSPEND" ? "Reason" : "What you checked"}</span>
                  <textarea className="ops-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} required minLength={5} />
                </label>
                <div className="ops-actions">
                  <button type="submit" className={`ops-button${chosen === "SUSPEND" ? " ops-button--danger" : ""}`}>{KIND_LABELS[chosen]}</button>
                </div>
              </form>
            </section>
          )}
        </div>
        <aside className="ops-side">
          <section className="ops-panel">
            <h2>Profile</h2>
            <dl className="ops-facts">
              <div><dt>Work</dt><dd>{v.categories.join(", ")}</dd></div>
              <div><dt>Cities</dt><dd>{v.cities.join(", ")}</dd></div>
              <div><dt>GSTIN</dt><dd className="ops-mono">{v.gstin ?? "Not given"}</dd></div>
              <div><dt>Years in business</dt><dd>{v.yearsInBusiness ?? "Not given"}</dd></div>
            </dl>
            {v.about && <p>{v.about}</p>}
          </section>
          <section className="ops-panel">
            <h2>Documents ({v.documents.length})</h2>
            {v.documents.length === 0 ? <p className="ops-muted">Nothing uploaded yet.</p> : (
              <ul className="ops-queue">
                {v.documents.map((d) => (
                  <li key={d.fileId}>
                    <button type="button" className="ops-link-button" onClick={() => void open(d.fileId)}>{d.fileName}</button>
                    <small>{d.kind} · uploaded {formatDate(d.uploadedAt)}</small>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
