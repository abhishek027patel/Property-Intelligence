"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { MissingDocument } from "@pi/domain/property";
import { attentionItems, dashboardGroups, nextAction } from "@pi/domain/customer-views";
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

const accountLinks = [
  { href: "/account", label: "Overview" },
  { href: "/account/search", label: "Search" },
  { href: "/account/compare", label: "Compare" },
  { href: "/account/support", label: "Help" },
  { href: "/account/privacy", label: "Privacy" },
  { href: "/account/profile", label: "Profile" },
];

export function AccountHeader() {
  const { signedIn, name } = useCustomer();
  const pathname = usePathname();
  return (
    <header className="acct-top">
      <Brand />
      {signedIn && (
        <nav className="acct-nav" aria-label="Account">
          {accountLinks.map((l) => (
            <Link key={l.href} href={l.href} aria-current={pathname === l.href ? "page" : undefined}>{l.label}</Link>
          ))}
        </nav>
      )}
      {signedIn && (
        <div className="acct-user">
          <span>{name}</span>
          <button type="button" onClick={() => void customerAuth.signOut()}>Sign out</button>
        </div>
      )}
    </header>
  );
}

const neverChanges = () => () => undefined;
/** My properties (SSOT 33): each property, its inspection status and the report once delivered. */
export default function MyProperties() {
  const { enabled, signedIn, loading } = useCustomer();
  const [rows, setRows] = useState<MyProperty[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  // Back from the payment page: the payment is confirmed by the provider separately, so say so honestly.
  const returnedFrom = useSyncExternalStore(neverChanges, () => new URLSearchParams(window.location.search).get("payment"), () => null);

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

  const [missing, setMissing] = useState<Record<string, MissingDocument[]>>({});

  useEffect(() => {
    if (!CUSTOMER_ACCOUNTS || !signedIn) return;
    customerApi
      .myProperties()
      .then((list) => {
        setRows(list);
        // Documents still usually needed, per property. A property whose list fails to load is left out, not guessed.
        void Promise.allSettled(list.map((p) => customerApi.documents(p.id).then((d) => [p.id, d.missing] as const))).then((results) => {
          setMissing(Object.fromEntries(results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))));
        });
      })
      .catch((e: unknown) => setError(errorText(e)));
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

  if (loading) {
    return (
      <div className="acct-shell">
        <AccountHeader />
        <main className="acct-page acct-narrow"><p className="acct-muted" role="status">Checking your sign-in…</p></main>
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
            <p className="acct-kicker">OVERVIEW</p>
            <h1>Your properties</h1>
          </div>
          <div className="acct-actions">
            <Link className="acct-button" href="/properties/new">Add a property →</Link>
          </div>
        </div>
        {returnedFrom && <p className="acct-ok" role="status">Thanks — if your payment went through, {returnedFrom} will show as paid within a few minutes.</p>}
        {error && <p className="acct-alert" role="alert">{error}</p>}
        {!rows && !error && (
          <div className="acct-skeleton" aria-busy="true" aria-label="Loading your properties">
            <span /><span /><span />
          </div>
        )}
        {rows && rows.length === 0 && (
          <section className="acct-empty">
            <p className="acct-kicker">GET STARTED</p>
            <h2>Add the home you are considering</h2>
            <p className="acct-muted">Share a listing link or an address. We prepare what we can, then you can book an independent inspection and get a Property Health Report.</p>
            <div className="acct-actions">
              <Link className="acct-button" href="/properties/new">Add a property →</Link>
              <Link className="acct-button acct-button--ghost" href="/properties/PI-IND-2026-000184/report">See a sample report</Link>
            </div>
          </section>
        )}
        {rows && rows.length > 0 && (
          <Dashboard rows={rows} missing={missing} paying={paying} onPay={(id) => void pay(id)} />
        )}
      </main>
    </div>
  );
}

function Dashboard({ rows, missing, paying, onPay }: { rows: MyProperty[]; missing: Record<string, MissingDocument[]>; paying: string | null; onPay: (jobId: string) => void }) {
  const attention = attentionItems(rows, missing);
  const groups = dashboardGroups(rows);
  const sections: { key: string; title: string; items: MyProperty[] }[] = [
    { key: "progress", title: "In progress", items: groups.inProgress },
    { key: "ready", title: "Reports ready", items: groups.reportsReady },
    { key: "book", title: "Not booked yet", items: groups.notBooked },
  ];
  return (
    <>
      {attention.length > 0 && (
        <section className="acct-attention" aria-labelledby="attention-title">
          <h2 id="attention-title">Needs your attention</h2>
          <ul>
            {attention.map((a) => (
              <li key={`${a.propertyId}-${a.kind}`}>
                <span className="acct-id">{a.propertyId}</span>
                <span>{a.title}: {a.text}</span>
                {a.kind === "DOCUMENTS" && <Link href={`/account/properties/${encodeURIComponent(a.propertyId)}/documents`}>Upload →</Link>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {sections.filter((sec) => sec.items.length > 0).map((sec) => (
        <section key={sec.key} className="acct-group" aria-labelledby={`group-${sec.key}`}>
          <h2 id={`group-${sec.key}`}>{sec.title} <span className="acct-count">{sec.items.length}</span></h2>
          <ul className="acct-list">
            {sec.items.map((p) => <PropertyCard key={p.id} p={p} paying={paying} onPay={onPay} />)}
          </ul>
        </section>
      ))}
    </>
  );
}

function PropertyCard({ p, paying, onPay }: { p: MyProperty; paying: string | null; onPay: (jobId: string) => void }) {
  const job = [...p.jobs].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0];
  const action = nextAction(p);
  return (
    <li className="acct-card">
      <div className="acct-card-main">
        <span className="acct-id">{p.id}</span>
        <h3>{p.title}</h3>
        <p className="acct-muted">{p.location} · added {formatDate(p.createdAt)}</p>
      </div>
      <div className="acct-card-status">
        {job ? (
          <>
            <strong>{statusText[job.status]}</strong>
            <span className="acct-muted">
              {job.product} · {formatInr(job.priceInr)}{job.discountInr > 0 ? ` (${job.offer ?? "offer"}, ${formatInr(job.discountInr)} off)` : ""} · {paymentText[job.payment]}
              {job.scheduledAt ? ` · ${formatDateTime(job.scheduledAt)}` : ""}
            </span>
          </>
        ) : (
          <strong>No inspection booked</strong>
        )}
        {action.kind === "PAY" && (
          <button type="button" className="acct-button" disabled={paying === action.jobId} onClick={() => onPay(action.jobId)}>
            {paying === action.jobId ? "Opening payment…" : `${action.label} online`}
          </button>
        )}
        {action.kind === "BOOK" && <Link href={`/properties/new?book=${encodeURIComponent(p.id)}`}>{action.label} →</Link>}
        <Link href={`/account/properties/${encodeURIComponent(p.id)}/documents`}>Documents →</Link>
        {p.reportAvailable && <Link className="acct-button" href={`/properties/${encodeURIComponent(p.id)}/report`}>Open report →</Link>}
      </div>
    </li>
  );
}
