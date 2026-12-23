"use client";

import Link from "next/link";
import Chip from "@/components/chip";
import Registered from "@/components/registered";
import Shell from "@/components/shell";
import { useApi } from "@/lib/api";
import { formatDate, inr, quoteStatusLabel, requestStatusLabel } from "@/lib/format";
import { SAMPLE_LEADS } from "@/lib/sample";
import type { LeadRow } from "@/lib/types";

function Leads() {
  const leads = useApi<LeadRow[]>("/v1/partner/leads", SAMPLE_LEADS);
  if (leads.loading) return <p className="pp-muted" role="status">Loading leads…</p>;
  if (leads.error) return <p className="pp-alert" role="alert">{leads.error.message}</p>;
  const rows = leads.data ?? [];
  return rows.length ? (
    <ul className="pp-list">
      {rows.map((l) => {
        const [label, tone] = requestStatusLabel[l.status];
        return (
          <li key={l.id}>
            <Link className="pp-row" href={`/leads/${l.id}`}>
              <div>
                <h3>{l.title}</h3>
                <p className="pp-small">
                  {l.category} · {l.propertyType} in {l.city}
                </p>
              </div>
              <Chip label={label} tone={tone} />
              <div className="pp-meta">
                <span>Received {formatDate(l.createdAt)}</span>
                {l.status === "OPEN" && <span>Open until {formatDate(l.expiresAt)}</span>}
                {l.myQuote ? <span>Your quote: {inr(l.myQuote.totalInr)} ({quoteStatusLabel[l.myQuote.status][0].toLowerCase()})</span> : <span>No quote sent</span>}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  ) : (
    <p className="pp-empty">No quote requests yet. Requests arrive here once your business is approved and a customer in your area asks for your kind of work.</p>
  );
}

export default function LeadsPage() {
  return (
    <Shell>
      <Registered>
        {(vendor) => (
          <>
            <p className="pp-kicker">Leads</p>
            <h1 className="pp-title">Quote requests</h1>
            <p className="pp-lede">Requests from customers for work found in their property report, or parts of a home they are designing. Customers see your quote beside up to four others.</p>
            {!vendor.states.platformApproved.yes && (
              <p className="pp-note" style={{ marginTop: 20 }}>
                {vendor.states.platformApproved.suspended ? "Your account is suspended, so you receive no new requests." : "You will receive requests once our team has verified and approved your business."}
              </p>
            )}
            <div className="pp-section">
              <Leads />
            </div>
          </>
        )}
      </Registered>
    </Shell>
  );
}
