"use client";

import { useState } from "react";
import { signInId, signInRealm, type DeletionPlan, type DeletionRequest } from "@pi/domain/privacy";
import { formatDateTime } from "@pi/domain/format";
import { api, ApiError } from "@/lib/api/client";
import { useApi, usingApi, useApiList } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import { useStaffRole } from "@/lib/auth/roles";
import UnusedAccounts from "./unused-accounts";
import LockedArchive from "./locked-archive";
import { TableScroll } from "@/components/shell/table-scroll";

const statusText: Record<DeletionRequest["status"], string> = { RECEIVED: "To do", COMPLETED: "Completed", CANCELLED: "Taken back" };

const signInLeft = (r: DeletionRequest) => r.status === "COMPLETED" && !r.signInRemovedAt;

/** Account deletion requests (SSOT 59, DPDP Act). privacy.manage: platform and security admins. */
export default function PrivacyRequests() {
  const { can } = useStaffRole();
  const { data, error, reload } = useApiList<DeletionRequest>("/v1/admin/privacy/requests");
  const [openId, setOpenId] = useState<string | null>(null);
  if (!usingApi) return <NeedsApi title="Privacy requests" />;
  const todo = data?.filter((r) => r.status === "RECEIVED" || signInLeft(r)).length ?? 0;
  return (
    <main className="ops-page">
      <header className="ops-head">
        <div><p className="ops-kicker">PRIVACY REQUESTS</p><h1>Account deletion</h1><p className="ops-muted">{todo} to do. Customers download their own data from their account.</p></div>
      </header>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <TableScroll label="Privacy requests"><table className="ops-table">
        <thead><tr><th>Request</th><th>Name</th><th>Requested</th><th>Status</th><th /></tr></thead>
        <tbody>
          {data?.map((r) => (
            <tr key={r.id}>
              <td className="ops-mono">{r.id}{r.source === "INACTIVITY" ? " (unused account)" : ""}</td>
              <td>{r.customerName}{r.audience === "vendor" ? " (vendor)" : ""}</td>
              <td>{formatDateTime(r.requestedAt)}</td>
              <td><span className={`ops-pill ${r.status === "RECEIVED" || signInLeft(r) ? "ops-pill--warn" : "ops-pill--ok"}`}>{signInLeft(r) ? "Sign-in left to remove" : statusText[r.status]}</span></td>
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
      setMessage({ tone: "ok", text: result.request.signInRemovedAt ? "Done. The sign-in account is removed too." : `Done. Next: ${result.nextStep}` });
      reload();
      onDone();
    } catch (e) {
      setMessage({ tone: "bad", text: e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Could not complete." });
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  const signInRemoved = async () => {
    setBusy(true);
    try {
      await api(`/v1/admin/privacy/requests/${encodeURIComponent(id)}/sign-in-removed`, { method: "POST" });
      setMessage({ tone: "ok", text: "Recorded. The sign-in account is removed." });
      reload();
      onDone();
    } catch (e) {
      setMessage({ tone: "bad", text: e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Could not record it." });
    } finally {
      setBusy(false);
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
      {request.outcome && request.audience === "vendor" && <p className="ops-muted">Completed {request.closedAt ? formatDateTime(request.closedAt) : ""} by {request.closedBy}: the business profile and {request.outcome.documentsErased} uploaded files erased.</p>}
      {request.outcome && request.audience !== "vendor" && (
        <p className="ops-muted">
          Completed {request.closedAt ? formatDateTime(request.closedAt) : ""} by {request.closedBy}: {request.outcome.documentsErased} documents erased, {request.outcome.jobsAnonymised} bookings and {request.outcome.casesAnonymised} cases anonymised, {request.outcome.propertiesUnlinked} properties and {request.outcome.consentsUnlinked} consent records unlinked.
        </p>
      )}
      {signInLeft(request) && (
        <div className="ops-message ops-message--bad">
          <p>The sign-in account is still in Keycloak: realm {signInRealm(request)}, user id <span className="ops-mono">{signInId(request)}</span>. If Keycloak is connected, it is tried again by itself every few hours. If not, delete it there first, then press the button.</p>
          <button type="button" className="ops-button" disabled={busy} onClick={() => void signInRemoved()}>Remove it, or record that I did</button>
        </div>
      )}
      {request.signInRemovedAt && <p className="ops-muted">Sign-in removed {formatDateTime(request.signInRemovedAt)} by {request.signInRemovedBy}.</p>}
      {plan && (
        <>
          {plan.holds.length > 0 ? (
            <div className="ops-message ops-message--bad" role="alert">
              <strong>Must wait:</strong>
              <ul>{plan.holds.map((h) => <li key={h}>{h}</li>)}</ul>
            </div>
          ) : (
            <p className="ops-message ops-message--ok">Nothing is open for this person. The deletion can be carried out.</p>
          )}
          <div className="ops-grid-2">
            <div><h3>Erased</h3><ul>{plan.erase.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><h3>Anonymised</h3>{plan.anonymise.length === 0 && <p className="ops-muted">Nothing.</p>}<ul>{plan.anonymise.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          <h3>Kept</h3>
          <ul>{plan.retain.map((r) => <li key={r.what}><strong>{r.what}.</strong> {r.why}</li>)}</ul>
          <p className="ops-muted">After this, the sign-in account is removed from Keycloak. If that realm is not connected, this page says what to delete there.</p>
          {confirm ? (
            <div className="ops-head-actions">
              <button type="button" className="ops-button ops-button--danger" disabled={busy} onClick={() => void complete()}>{busy ? "Deleting…" : "Yes, delete this person's data"}</button>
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
