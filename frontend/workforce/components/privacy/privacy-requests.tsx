"use client";

import { useState } from "react";
import type { DeletionPlan, DeletionRequest } from "@pi/domain/privacy";
import { formatDateTime } from "@pi/domain/format";
import { api, ApiError } from "@/lib/api/client";
import { useApi, usingApi, useApiList } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import { useStaffRole } from "@/lib/auth/roles";
import UnusedAccounts from "./unused-accounts";
import LockedArchive from "./locked-archive";
import { TableScroll } from "@/components/shell/table-scroll";

const statusText: Record<DeletionRequest["status"], string> = { RECEIVED: "To do", COMPLETED: "Completed", CANCELLED: "Cancelled by the customer" };

/** Account deletion requests (SSOT 59, DPDP Act). privacy.manage: platform and security admins. */
export default function PrivacyRequests() {
  const { can } = useStaffRole();
  const { data, error, reload } = useApiList<DeletionRequest>("/v1/admin/privacy/requests");
  const [openId, setOpenId] = useState<string | null>(null);
  if (!usingApi) return <NeedsApi title="Privacy requests" />;
  const todo = data?.filter((r) => r.status === "RECEIVED").length ?? 0;
  return (
    <main className="ops-page">
      <header className="ops-head">
        <div><p className="ops-kicker">PRIVACY REQUESTS</p><h1>Account deletion</h1><p className="ops-muted">{todo} to do. Customers download their own data from their account.</p></div>
      </header>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <TableScroll label="Privacy requests"><table className="ops-table">
        <thead><tr><th>Request</th><th>Customer</th><th>Requested</th><th>Status</th><th /></tr></thead>
        <tbody>
          {data?.map((r) => (
            <tr key={r.id}>
              <td className="ops-mono">{r.id}{r.source === "INACTIVITY" ? " (unused account)" : ""}</td>
              <td>{r.customerName}</td>
              <td>{formatDateTime(r.requestedAt)}</td>
              <td><span className={`ops-pill ${r.status === "RECEIVED" ? "ops-pill--warn" : "ops-pill--ok"}`}>{statusText[r.status]}</span></td>
              <td><button type="button" className="ops-button ops-button--ghost" aria-expanded={openId === r.id} onClick={() => setOpenId(openId === r.id ? null : r.id)}>{openId === r.id ? "Close" : "Open"}</button></td>
            </tr>
          ))}
          {data?.length === 0 && <tr><td colSpan={5} className="ops-muted">No requests yet.</td></tr>}
        </tbody>
      </table></TableScroll>
      {openId && <RequestDetail key={openId} id={openId} onDone={reload} />}
      <UnusedAccounts />
      {can("privacy.archive") && <LockedArchive />}
    </main>
  );
}

function RequestDetail({ id, onDone }: { id: string; onDone: () => void }) {
  const { data, error, reload } = useApi<{ request: DeletionRequest; plan: DeletionPlan | null }>(`/v1/admin/privacy/requests/${encodeURIComponent(id)}`);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const complete = async () => {
    setBusy(true);
    try {
      const { data: result } = await api<{ request: DeletionRequest; nextStep: string }>(`/v1/admin/privacy/requests/${encodeURIComponent(id)}/complete`, { method: "POST" });
      setMessage({ tone: "ok", text: `Done. Next: ${result.nextStep}` });
      reload();
      onDone();
    } catch (e) {
      setMessage({ tone: "bad", text: e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Could not complete." });
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  if (error) return <p className="ops-message ops-message--bad" role="alert">{error}</p>;
  if (!data) return <p className="ops-muted">Loading…</p>;
  const { request, plan } = data;
  return (
    <section className="ops-panel" aria-labelledby="privacy-detail">
      <h2 id="privacy-detail">{request.id} · {request.customerName}</h2>
      <p className="ops-muted">Requested {formatDateTime(request.requestedAt)}{request.reason ? ` · reason: “${request.reason}”` : ""}</p>
      {message && <p className={`ops-message ops-message--${message.tone}`} role="status">{message.text}</p>}
      {request.outcome && (
        <p className="ops-muted">
          Completed {request.closedAt ? formatDateTime(request.closedAt) : ""} by {request.closedBy}: {request.outcome.documentsErased} documents erased, {request.outcome.jobsAnonymised} bookings and {request.outcome.casesAnonymised} cases anonymised, {request.outcome.propertiesUnlinked} properties and {request.outcome.consentsUnlinked} consent records unlinked.
        </p>
      )}
      {plan && (
        <>
          {plan.holds.length > 0 ? (
            <div className="ops-message ops-message--bad" role="alert">
              <strong>Must wait:</strong>
              <ul>{plan.holds.map((h) => <li key={h}>{h}</li>)}</ul>
            </div>
          ) : (
            <p className="ops-message ops-message--ok">Nothing is open for this customer. The deletion can be carried out.</p>
          )}
          <div className="ops-grid-2">
            <div><h3>Erased</h3><ul>{plan.erase.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><h3>Anonymised</h3><ul>{plan.anonymise.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          <h3>Kept</h3>
          <ul>{plan.retain.map((r) => <li key={r.what}><strong>{r.what}.</strong> {r.why}</li>)}</ul>
          <p className="ops-muted">After this, delete the customer&apos;s sign-in account in Keycloak (realm pi-customers). The result shows the user id.</p>
          {confirm ? (
            <div className="ops-head-actions">
              <button type="button" className="ops-button ops-button--danger" disabled={busy} onClick={() => void complete()}>{busy ? "Deleting…" : "Yes, delete this customer's data"}</button>
              <button type="button" className="ops-button ops-button--ghost" onClick={() => setConfirm(false)}>Cancel</button>
            </div>
          ) : (
            <button type="button" className="ops-button" disabled={plan.holds.length > 0} onClick={() => setConfirm(true)}>Carry out deletion</button>
          )}
        </>
      )}
    </section>
  );
}
