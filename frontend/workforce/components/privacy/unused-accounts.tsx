"use client";

import { useState } from "react";
import type { AccountMail, AccountRules, AccountState, Audience } from "@pi/domain/accounts";
import { formatDate, formatDateTime } from "@pi/domain/format";
import { useApi } from "@/lib/api/use-api";
import { TableScroll } from "@/components/shell/table-scroll";

const WHO: Record<Audience, string> = { customer: "Customer", vendor: "Vendor", staff: "Staff" };

type Row = { id: string; audience: Audience; name: string; state: AccountState; lastSeenAt: string; deactivatedAt: string | null; nextOn: string | null; problem: string | null; mails: { kind: AccountMail; at: string }[] };
type Answer = { enabled: boolean; emailConnected: boolean; rules: AccountRules | null; accounts: Row[] };

/** Accounts nobody uses (packages/domain/src/accounts.ts): what the platform could not do by itself, and the deactivated ones. */
export default function UnusedAccounts() {
  const [show, setShow] = useState<"attention" | "deactivated">("attention");
  const { data, error } = useApi<Answer>(`/v1/admin/accounts?show=${show}`);
  return (
    <section className="ops-panel" aria-labelledby="unused-title">
      <h2 id="unused-title">Unused accounts</h2>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      {data && !data.enabled && <p className="ops-muted">Switched off. No account is deactivated or deleted by itself.</p>}
      {data?.rules && (
        <>
          <p className="ops-muted">Deactivated after {data.rules.inactiveDays} days without a sign-in, deleted {data.rules.deleteAfterDays} days later, always after e-mail warnings. Signing in opens an account again. Staff accounts are locked instead: only an admin opens them again, on the Staff page, and they are never deleted by themselves.</p>
          {!data.emailConnected && <p className="ops-message ops-message--bad" role="alert">E-mail is not connected. Nobody can be warned, so every account stays as it is.</p>}
          <div className="ops-head-actions" role="group" aria-label="Which accounts">
            {(["attention", "deactivated"] as const).map((x) => (
              <button key={x} type="button" className={`ops-button${show === x ? "" : " ops-button--ghost"}`} aria-pressed={show === x} onClick={() => setShow(x)}>{x === "attention" ? "Need attention" : "Deactivated"}</button>
            ))}
          </div>
          <TableScroll label="Unused accounts"><table className="ops-table">
            <thead><tr><th>Name</th><th>Who</th><th>Last sign-in</th><th>State</th><th>Last e-mail</th></tr></thead>
            <tbody>
              {data.accounts.map((a) => (
                <tr key={a.id}>
                  <td>{a.name}</td>
                  <td>{WHO[a.audience]}</td>
                  <td>{formatDate(a.lastSeenAt)}</td>
                  <td>{a.problem ?? (a.state === "DEACTIVATED" && a.nextOn ? `Deactivated. Deleted on ${formatDate(a.nextOn)} at the earliest.` : a.state === "DEACTIVATED" ? "Locked. An admin can open it." : "Active")}</td>
                  <td>{a.mails.length ? formatDateTime(a.mails[a.mails.length - 1]!.at) : "None"}</td>
                </tr>
              ))}
              {data.accounts.length === 0 && <tr><td colSpan={5} className="ops-muted">{show === "attention" ? "Nothing needs attention." : "No account is deactivated."}</td></tr>}
            </tbody>
          </table></TableScroll>
        </>
      )}
    </section>
  );
}
