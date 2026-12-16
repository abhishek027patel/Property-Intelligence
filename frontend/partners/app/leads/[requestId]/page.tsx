"use client";

import { use, useState } from "react";
import Chip from "@/components/chip";
import QuoteForm from "@/components/quote-form";
import Registered from "@/components/registered";
import Shell from "@/components/shell";
import { act, openProtected, useApi } from "@/lib/api";
import { formatDate, formatDateTime, inr, quoteStatusLabel, requestStatusLabel } from "@/lib/format";
import { SAMPLE_LEAD } from "@/lib/sample";
import type { LeadDetail } from "@/lib/types";

function Lead({ requestId }: { requestId: string }) {
  const lead = useApi<LeadDetail>(`/v1/partner/leads/${encodeURIComponent(requestId)}`, SAMPLE_LEAD);
  const [revising, setRevising] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (lead.loading) return <p className="pp-muted" role="status">Loading the request…</p>;
  if (lead.error || !lead.data) return <p className="pp-alert" role="alert">{lead.error?.message ?? "Request not found."}</p>;
  const l = lead.data;
  const current = l.myQuotes.find((q) => q.status === "SUBMITTED") ?? null;
  const latest = l.myQuotes[0] ?? null;
  const [label, tone] = requestStatusLabel[l.status];
  return (
    <>
      <p className="pp-kicker">Lead {l.id}</p>
      <h1 className="pp-title">{l.title}</h1>
      <div className="pp-meta" style={{ marginTop: 12 }}>
        <Chip label={label} tone={tone} />
        <span>
          {l.category} · {l.propertyType} in {l.city}
        </span>
        <span>Received {formatDate(l.createdAt)}</span>
        {l.status === "OPEN" && <span>Open until {formatDate(l.expiresAt)}</span>}
      </div>
      <section className="pp-section" aria-labelledby="work">
        <h2 id="work">The work</h2>
        <div className="pp-panel">
          <p>{l.scope}</p>
          <p className="pp-muted" style={{ marginTop: 10 }}>
            From an independent inspection report. The customer's name and contact are shared only if they choose your quote.
          </p>
        </div>
        {l.sharedEvidence.length > 0 && (
          <div className="pp-actions" style={{ marginTop: 12 }}>
            {l.sharedEvidence.map((e) => (
              <button key={e.id} type="button" className="pp-button is-quiet" onClick={async () => setMessage(await openProtected(`/v1/partner/leads/${l.id}/evidence/${e.id}/content`))}>
                Photo: {e.label}
              </button>
            ))}
          </div>
        )}
        {message && <p className="pp-alert" role="alert" style={{ marginTop: 12 }}>{message}</p>}
      </section>
      {latest && (
        <section className="pp-section" aria-labelledby="mine">
          <h2 id="mine">Your quote</h2>
          <div className="pp-table-wrap" role="region" aria-label="Your quote" tabIndex={0}>
            <table className="pp-table">
              <thead>
                <tr>
                  <th>Work</th>
                  <th className="pp-num">Price</th>
                </tr>
              </thead>
              <tbody>
                {latest.lines.map((line, i) => (
                  <tr key={i}>
                    <td>{line.description}</td>
                    <td className="pp-num">{inr(line.amountInr)}</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <strong>Total</strong> {latest.gstIncluded ? "(including GST)" : "(plus GST)"}
                  </td>
                  <td className="pp-num">
                    <strong>{inr(latest.totalInr)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="pp-meta" style={{ marginTop: 10 }}>
            <Chip label={quoteStatusLabel[latest.status][0]} tone={quoteStatusLabel[latest.status][1]} />
            <span>Version {latest.version}, sent {formatDateTime(latest.submittedAt)}</span>
            <span>Valid until {formatDate(latest.validUntil)}</span>
            <span>{latest.warrantyMonths ? `${latest.warrantyMonths}-month warranty` : "No warranty"}</span>
          </div>
          {current && l.status === "OPEN" && !revising && (
            <div className="pp-actions" style={{ marginTop: 16 }}>
              <button type="button" className="pp-button is-quiet" onClick={() => setRevising(true)}>
                Revise quote
              </button>
              <button
                type="button"
                className="pp-button is-danger"
                onClick={async () => {
                  const r = await act(`/v1/partner/quotes/${current.id}/withdraw`, "POST");
                  setMessage(r.ok ? null : r.message);
                  lead.reload();
                }}
              >
                Withdraw quote
              </button>
            </div>
          )}
        </section>
      )}
      {l.status === "OPEN" && (!current || revising) && (
        <section className="pp-section" aria-labelledby="quote">
          <h2 id="quote">{current ? "Revise your quote" : "Send your quote"}</h2>
          <QuoteForm
            requestId={l.id}
            previous={current}
            onSent={() => {
              setRevising(false);
              lead.reload();
            }}
          />
        </section>
      )}
      {l.status !== "OPEN" && !latest && <p className="pp-empty" style={{ marginTop: 24 }}>This request is no longer open for quotes.</p>}
    </>
  );
}

export default function LeadPage({ params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = use(params);
  return (
    <Shell>
      <Registered>{() => <Lead requestId={requestId} />}</Registered>
    </Shell>
  );
}
