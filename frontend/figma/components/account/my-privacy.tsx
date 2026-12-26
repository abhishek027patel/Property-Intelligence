"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatDateTime } from "@pi/domain/format";
import type { ConsentPurpose } from "@pi/domain/privacy";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { customerAuth, useCustomer } from "@/lib/customer/auth";
import { customerApi, errorText, type MyPrivacy } from "@/lib/customer/api";
import { AccountHeader } from "./my-properties";

/** Privacy & data (SSOT 59, DPDP Act): consents, a copy of your data, account deletion. */
export default function MyPrivacyPage() {
  const { signedIn } = useCustomer();
  const [data, setData] = useState<MyPrivacy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const load = useCallback(() => customerApi.privacy().then(setData).catch((e: unknown) => setError(errorText(e))), []);
  useEffect(() => {
    if (CUSTOMER_ACCOUNTS && signedIn) void load();
  }, [signedIn, load]);

  const run = async (key: string, task: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await task();
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const download = () =>
    run("export", async () => {
      const json = await customerApi.exportData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(json, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `my-property-intelligence-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

  if (!CUSTOMER_ACCOUNTS || !signedIn) {
    return (
      <div className="acct-shell"><AccountHeader /><main className="acct-page acct-narrow">
        <h1>Privacy & data</h1>
        {CUSTOMER_ACCOUNTS ? <button type="button" className="acct-button" onClick={() => void customerAuth.signIn("/account/privacy")}>Sign in</button> : <p className="acct-muted">Accounts are not open yet.</p>}
      </main></div>
    );
  }

  const open = data?.deletionRequest?.status === "RECEIVED" ? data.deletionRequest : null;
  return (
    <div className="acct-shell">
      <AccountHeader />
      <main className="acct-page acct-privacy">
        <Link href="/account" className="acct-muted">← My properties</Link>
        <div className="acct-head"><div><p className="acct-kicker">PRIVACY & DATA</p><h1>Your data, your choices</h1></div></div>
        {error && <p className="acct-alert" role="alert">{error}</p>}
        {data && (
          <>
            <section className="acct-form" aria-labelledby="consents-title">
              <h2 id="consents-title">Consents</h2>
              {!data.policies.reviewedByCounsel && <p className="acct-muted"><span className="sample-tag">DRAFT</span> The terms and privacy notice are drafts pending legal review.</p>}
              {(Object.keys(data.purposes) as ConsentPurpose[]).map((purpose) => {
                const p = data.purposes[purpose];
                const current = data.consents[purpose];
                return (
                  <div key={purpose} className="acct-consent">
                    <div>
                      <strong>{p.label}</strong>
                      <p className="acct-muted">{p.description}</p>
                      <small>
                        {current ? `${current.granted ? "Given" : "Withdrawn"} ${formatDateTime(current.at)} · terms ${current.termsVersion}, privacy notice ${current.privacyNoticeVersion}` : "Not given yet"}
                      </small>
                    </div>
                    {p.required ? (
                      data.needsAcceptance ? (
                        <button type="button" className="acct-button" disabled={busy !== null} onClick={() => void run(purpose, () => customerApi.setConsent(purpose, true))}>Accept current version</button>
                      ) : (
                        <span className="acct-muted">Needed for the service</span>
                      )
                    ) : (
                      <button type="button" className="acct-button acct-button--ghost" aria-pressed={current?.granted ?? false} disabled={busy !== null} onClick={() => void run(purpose, () => customerApi.setConsent(purpose, !(current?.granted ?? false)))}>
                        {current?.granted ? "Withdraw" : "Allow"}
                      </button>
                    )}
                  </div>
                );
              })}
              <p className="acct-muted">Read the <Link href="/privacy">terms and privacy notice</Link>.</p>
            </section>

            <section className="acct-form" aria-labelledby="export-title">
              <h2 id="export-title">A copy of your data</h2>
              <p className="acct-muted">Download everything we hold about you: account, properties, bookings, payments, help requests, documents you uploaded and your consents (a JSON file).</p>
              <button type="button" className="acct-button acct-button--ghost" disabled={busy !== null} onClick={() => void download()}>{busy === "export" ? "Preparing…" : "Download my data"}</button>
            </section>

            <section className="acct-form" aria-labelledby="delete-title">
              <h2 id="delete-title">Delete your account</h2>
              {open ? (
                <>
                  <p className="acct-ok" role="status">Deletion requested on {formatDateTime(open.requestedAt)} ({open.id}). Our team completes it once nothing is in progress for you, and confirms by email.</p>
                  <button type="button" className="acct-button acct-button--ghost" disabled={busy !== null} onClick={() => void run("cancel", () => customerApi.cancelDeletion())}>Cancel the request</button>
                </>
              ) : data.deletionRequest?.status === "COMPLETED" ? (
                <p className="acct-muted">Your earlier deletion request was completed.</p>
              ) : (
                <>
                  {data.kept ? <p className="acct-muted">
                    We delete your uploaded documents, designs and photos, and remove your name from bookings and help requests. Your name, contact details and
                    address go into a locked archive for {data.kept.archiveDays} days and are then erased. Bills and payments are kept with your name for {data.kept.billingYears} financial
                    years, as the law asks. A property&apos;s inspection report stays without your name. If an inspection or dispute is still in progress, we finish it first.
                  </p> : <p className="acct-muted">
                    We delete your uploaded documents and contact details, and remove your name from bookings and help requests. Records we must keep, such as
                    payments, stay without your name. A property&apos;s inspection report describes the building and stays without any link to you. If an
                    inspection or dispute is still in progress, we finish it first.
                  </p>}
                  <label>
                    Reason (optional)
                    <textarea rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
                  </label>
                  {confirming ? (
                    <div className="acct-actions">
                      <button type="button" className="acct-button acct-button--danger" disabled={busy !== null} onClick={() => void run("delete", async () => { await customerApi.requestDeletion(reason); setConfirming(false); })}>Yes, delete my account</button>
                      <button type="button" className="acct-button acct-button--ghost" onClick={() => setConfirming(false)}>Keep my account</button>
                    </div>
                  ) : (
                    <button type="button" className="acct-button acct-button--ghost" onClick={() => setConfirming(true)}>Request deletion</button>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
