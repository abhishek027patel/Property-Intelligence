"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { roleLabel, STAFF_ROLES, type StaffRole } from "@pi/domain/access";
import { inviteProblems, type StaffAccount } from "@pi/domain/staff";
import { formatDate } from "@pi/domain/format";
import { api, ApiError } from "@/lib/api/client";
import { usingApi } from "@/lib/api/use-api";
import { useStaffRole } from "@/lib/auth/roles";
import NeedsApi from "@/components/shell/needs-api";
import { ADMIN_TABS } from "./admin-frame";
import { TableScroll } from "@/components/shell/table-scroll";

type Message = { tone: "ok" | "bad"; text: string };
const errorText = (e: unknown) => (e instanceof ApiError ? [e.message, ...e.problems].filter((v, i, a) => a.indexOf(v) === i).join(" ") : "Something went wrong.");

/**
 * Admin · Staff (SSOT 140.4 "users, invitations, roles"): accounts live in Keycloak; staff set a password and an
 * authenticator app at first sign-in. Changes take effect at the person's next sign-in or token refresh.
 */
export default function StaffAdmin() {
  const pathname = usePathname();
  const me = useStaffRole();
  const [accounts, setAccounts] = useState<StaffAccount[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Record<string, StaffRole[]>>({});
  const [invite, setInvite] = useState({ email: "", firstName: "", lastName: "", roles: [] as StaffRole[] });
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<StaffAccount[]>("/v1/admin/staff")
      .then(({ data }) => { setAccounts(data); setLoadError(null); })
      .catch((e: unknown) => setLoadError(errorText(e)));
  }, []);
  useEffect(() => { if (usingApi) load(); }, [load]);

  if (!usingApi) return <NeedsApi title="Admin · Staff" />;

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ tone: "ok", text: await work() });
      load();
    } catch (e) {
      setMessage({ tone: "bad", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const problems = accounts ? inviteProblems(invite, accounts) : [];
  const submitInvite = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { data } = await api<{ account: StaffAccount; emailSent: boolean }>("/v1/admin/staff", { method: "POST", body: invite });
      setInvite({ email: "", firstName: "", lastName: "", roles: [] });
      return data.emailSent
        ? `Invitation sent to ${data.account.email}. They set a password and an authenticator app at first sign-in.`
        : `Account created for ${data.account.email}, but no email was sent: Keycloak has no mail server yet. Set one up (devops/keycloak/README.md), then use “Send again”.`;
    });
  };
  const stopEditing = (id: string) => setEditing((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)));
  const toggle = (roles: StaffRole[], role: StaffRole) => (roles.includes(role) ? roles.filter((r) => r !== role) : STAFF_ROLES.filter((r) => r === role || roles.includes(r)));

  return (
    <main className="ops-page">
      <nav className="ops-tabs" aria-label="Admin">
        {ADMIN_TABS.map((t) => (
          <Link key={t.href} href={t.href} className={pathname === t.href ? "is-active" : ""} aria-current={pathname === t.href ? "page" : undefined}>{t.label}</Link>
        ))}
      </nav>
      <header className="ops-head">
        <div>
          <p className="ops-kicker">ADMIN</p>
          <h1>Staff</h1>
          <p className="ops-muted">Invite staff and choose what each can do. New staff set a password and an authenticator app at first sign-in. Every change is in the audit log.</p>
        </div>
      </header>
      {message && <p className={`ops-message ops-message--${message.tone}`} role="status">{message.text}</p>}
      {loadError && <p className="ops-message ops-message--bad" role="alert">{loadError}</p>}

      <section className="ops-panel">
        <h2>Invite a staff member</h2>
        <form onSubmit={submitInvite}>
          <div className="ops-grid-3">
            <label className="ops-field"><span>Work email</span><input className="ops-input" type="email" autoComplete="off" value={invite.email} maxLength={254} onChange={(e) => setInvite({ ...invite, email: e.target.value })} /></label>
            <label className="ops-field"><span>First name</span><input className="ops-input" value={invite.firstName} maxLength={60} onChange={(e) => setInvite({ ...invite, firstName: e.target.value })} /></label>
            <label className="ops-field"><span>Last name (optional)</span><input className="ops-input" value={invite.lastName} maxLength={60} onChange={(e) => setInvite({ ...invite, lastName: e.target.value })} /></label>
          </div>
          <fieldset className="ops-fieldset">
            <legend className="ops-muted">Roles</legend>
            {STAFF_ROLES.map((r) => (
              <label key={r} className="ops-check"><input type="checkbox" checked={invite.roles.includes(r)} onChange={() => setInvite({ ...invite, roles: toggle(invite.roles, r) })} /> {roleLabel[r]}</label>
            ))}
          </fieldset>
          {invite.email && problems.length > 0 && <ul className="ops-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          <button type="submit" className="ops-button" disabled={busy || !accounts || problems.length > 0}>Send invitation</button>
        </form>
      </section>

      <section className="ops-panel">
        <h2>Accounts</h2>
        {!accounts && !loadError && <p className="ops-muted">Loading…</p>}
        {accounts && (
          <TableScroll label="Staff"><table className="ops-table">
            <thead><tr><th>Person</th><th>Roles</th><th>Status</th><th /></tr></thead>
            <tbody>
              {accounts.map((a) => {
                const draft = editing[a.id];
                const self = me.id === a.id;
                return (
                  <tr key={a.id}>
                    <td><strong>{[a.firstName, a.lastName].filter(Boolean).join(" ") || a.email}</strong>{self && " (you)"}<br /><span className="ops-muted">{a.email}{a.createdAt ? ` · since ${formatDate(a.createdAt)}` : ""}</span></td>
                    <td>
                      {draft ? (
                        <fieldset className="ops-fieldset">
                          <legend className="ops-muted">Roles for {a.email}</legend>
                          {STAFF_ROLES.map((r) => (
                            <label key={r} className="ops-check"><input type="checkbox" checked={draft.includes(r)} onChange={() => setEditing({ ...editing, [a.id]: toggle(draft, r) })} /> {roleLabel[r]}</label>
                          ))}
                        </fieldset>
                      ) : a.roles.map((r) => roleLabel[r]).join(", ") || "No role"}
                    </td>
                    <td>
                      <span className={`ops-pill ${a.enabled ? "ops-pill--ok" : "ops-pill--warn"}`}>{a.enabled ? "Active" : "Disabled"}</span>
                      {a.invitePending && <><br /><span className="ops-muted">Has not finished first sign-in</span></>}
                    </td>
                    <td className="ops-actions">
                      {draft ? (
                        <>
                          <button type="button" className="ops-button ops-button--small" disabled={busy} onClick={() => void run(async () => {
                            await api(`/v1/admin/staff/${encodeURIComponent(a.id)}/roles`, { method: "PUT", body: { roles: draft } });
                            stopEditing(a.id);
                            return `Roles changed for ${a.email}. They apply at the next sign-in or within a few minutes.`;
                          })}>Save roles</button>
                          <button type="button" className="ops-button ops-button--ghost ops-button--small" onClick={() => stopEditing(a.id)}>Cancel</button>
                        </>
                      ) : (
                        <button type="button" className="ops-button ops-button--ghost ops-button--small" onClick={() => setEditing({ ...editing, [a.id]: a.roles })}>Change roles</button>
                      )}
                      {!self && (
                        <button type="button" className="ops-button ops-button--ghost ops-button--small" disabled={busy} onClick={() => void run(async () => {
                          await api(`/v1/admin/staff/${encodeURIComponent(a.id)}/enabled`, { method: "PUT", body: { enabled: !a.enabled } });
                          return a.enabled ? `${a.email} is disabled and signed out everywhere.` : `${a.email} can sign in again.`;
                        })}>{a.enabled ? "Disable" : "Enable"}</button>
                      )}
                      {a.invitePending && a.enabled && (
                        <button type="button" className="ops-button ops-button--ghost ops-button--small" disabled={busy} onClick={() => void run(async () => {
                          const { data } = await api<{ emailSent: boolean }>(`/v1/admin/staff/${encodeURIComponent(a.id)}/invite`, { method: "POST" });
                          return data.emailSent ? `Set-up email sent again to ${a.email}.` : "No email was sent: Keycloak has no mail server yet.";
                        })}>Send again</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></TableScroll>
        )}
      </section>
    </main>
  );
}
