"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { JobStatus, PaymentStatus } from "@pi/domain/operations";
import { formatInr } from "@pi/domain/trust";
import { formatDate, formatDateTime } from "@pi/domain/format";
import Brand from "@/components/ui/brand";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";
import { customerAuth, useCustomer } from "@/lib/customer/auth";
import { customerApi, errorText, type MyProperty } from "@/lib/customer/api";

/** What each job status means to a customer (no internal QA wording). */
const statusText: Record<JobStatus, string> = {
  REQUESTED: "Requested — we will confirm a time once payment is done",
  SCHEDULED: "Inspection scheduled",
  IN_PROGRESS: "Inspection under way",
  SUBMITTED: "Inspection done — report being prepared",
  QA_REVIEW: "Report in quality review",
  APPROVED: "Report approved — being delivered",
  DELIVERED: "Report delivered",
  CANCELLED: "Cancelled",
};
const paymentText: Record<PaymentStatus, string> = { PENDING: "Payment pending", PAID: "Paid", REFUND_PENDING: "Refund being processed", REFUNDED: "Refunded" };

export function AccountHeader() {
  const { signedIn, name } = useCustomer();
  return (
    <header className="acct-top">
      <Brand />
      {signedIn && (
        <div className="acct-user">
          <span>{name}</span>
          <button type="button" onClick={() => void customerAuth.signOut()}>Sign out</button>
        </div>
      )}
    </header>
  );
}

/** My properties (SSOT 33): each property, its inspection status and the report once delivered. */
export default function MyProperties() {
  const { enabled, signedIn } = useCustomer();
  const [rows, setRows] = useState<MyProperty[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [returnedFrom, setReturnedFrom] = useState<string | null>(null);

  useEffect(() => {
    // Back from the payment page: the payment is confirmed by the provider separately, so say so honestly.
    setReturnedFrom(new URLSearchParams(window.location.search).get("payment"));
  }, []);

  const pay = async (jobId: string) => {
    setPaying(jobId);
    setError(null);
    try {
      window.location.assign(await customerApi.paymentLink(jobId));
    } catch (e) {
      setError(errorText(e));
      setPaying(null);
    }
  };

  useEffect(() => {
    if (!CUSTOMER_ACCOUNTS || !signedIn) return;
    customerApi.myProperties().then(setRows).catch((e: unknown) => setError(errorText(e)));
  }, [signedIn]);

  if (!CUSTOMER_ACCOUNTS || !enabled) {
    return (
      <div className="acct-shell">
        <AccountHeader />
        <main className="acct-page acct-narrow">
          <h1>Accounts are not open yet</h1>
          <p className="acct-muted">You can explore a sample Property Health Report in the meantime.</p>
          <Link className="acct-button" href="/properties/PI-IND-2026-000184/report">See a sample report →</Link>
        </main>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="acct-shell">
        <AccountHeader />
        <main className="acct-page acct-narrow">
          <p className="acct-kicker">MY PROPERTIES</p>
          <h1>Sign in to see your properties</h1>
          <p className="acct-muted">Track inspections and open your Property Health Reports.</p>
          <button type="button" className="acct-button" onClick={() => void customerAuth.signIn("/account")}>Sign in or create an account</button>
        </main>
      </div>
    );
  }

  return (
    <div className="acct-shell">
      <AccountHeader />
      <main className="acct-page">
        <div className="acct-head">
          <div>
            <p className="acct-kicker">MY PROPERTIES</p>
            <h1>Your properties</h1>
          </div>
          <div className="acct-actions">
            <Link className="acct-button acct-button--ghost" href="/account/support">Help & requests</Link>
            <Link className="acct-button acct-button--ghost" href="/account/privacy">Privacy & data</Link>
            <Link className="acct-button" href="/properties/new">Add a property →</Link>
          </div>
        </div>
        {returnedFrom && <p className="acct-ok" role="status">Thanks — if your payment went through, {returnedFrom} will show as paid within a few minutes.</p>}
        {error && <p className="acct-alert" role="alert">{error}</p>}
        {!rows && !error && <p className="acct-muted">Loading…</p>}
        {rows && rows.length === 0 && (
          <section className="acct-card">
            <h2>No properties yet</h2>
            <p className="acct-muted">Add the property you are considering to book an inspection.</p>
          </section>
        )}
        <ul className="acct-list">
          {rows?.map((p) => {
            const job = p.jobs[0];
            return (
              <li key={p.id} className="acct-card">
                <div className="acct-card-main">
                  <span className="acct-id">{p.id}</span>
                  <h2>{p.title}</h2>
                  <p className="acct-muted">{p.location} · added {formatDate(p.createdAt)}</p>
                </div>
                <div className="acct-card-status">
                  {job ? (
                    <>
                      <strong>{statusText[job.status]}</strong>
                      <span className="acct-muted">
                        {job.product} · {formatInr(job.priceInr)} · {paymentText[job.payment]}
                        {job.scheduledAt ? ` · ${formatDateTime(job.scheduledAt)}` : ""}
                      </span>
                      {job.payOnline && (
                        <button type="button" className="acct-button" disabled={paying === job.id} onClick={() => void pay(job.id)}>
                          {paying === job.id ? "Opening payment…" : `Pay ${formatInr(job.priceInr)} online`}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <strong>No inspection booked</strong>
                      <Link href={`/properties/new?book=${encodeURIComponent(p.id)}`}>Book an inspection →</Link>
                    </>
                  )}
                  <Link href={`/account/properties/${encodeURIComponent(p.id)}/documents`}>Documents →</Link>
                  {p.reportAvailable && (
                    <Link className="acct-button" href={`/properties/${encodeURIComponent(p.id)}/report`}>Open report →</Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}
