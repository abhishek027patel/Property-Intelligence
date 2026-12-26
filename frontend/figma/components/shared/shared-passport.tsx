"use client";

import { useEffect, useState } from "react";
import { shareScopeLabel, type SharedPassportView } from "@pi/domain/passport-sharing";
import { recordVerificationLabel } from "@pi/domain/property";
import { formatDate, formatDateTime } from "@pi/domain/format";
import { confidenceLabel, coverageLabel, formatInr, formatInrRange, repairsText, issueLabel, verificationLabel } from "@pi/domain/trust";
import { API_URL } from "@/lib/config";
import "@/styles/shared.css";

type State = { kind: "loading" } | { kind: "ok"; view: SharedPassportView } | { kind: "gone" | "unknown" | "error" | "off"; text: string };

export default function SharedPassport({ token }: { token: string }) {
  const [state, setState] = useState<State>(API_URL ? { kind: "loading" } : { kind: "off", text: "Shared links need the Property Intelligence service, which this site is not connected to." });
  useEffect(() => {
    if (!API_URL) return;
    let live = true;
    fetch(`${API_URL}/v1/shared/passport/${encodeURIComponent(token)}`, { cache: "no-store", referrerPolicy: "no-referrer", credentials: "omit" })
      .then(async (r) => {
        if (!live) return;
        if (r.ok) setState({ kind: "ok", view: (await r.json()) as SharedPassportView });
        else if (r.status === 410) setState({ kind: "gone", text: "This link no longer works: the owner withdrew it or it has expired. Ask them for a new link." });
        else if (r.status === 404) setState({ kind: "unknown", text: "This link is not valid. Check that you copied all of it." });
        else setState({ kind: "error", text: "The Passport could not be loaded. Try again in a moment." });
      })
      .catch(() => live && setState({ kind: "error", text: "The Passport could not be loaded. Check the connection and try again." }));
    return () => {
      live = false;
    };
  }, [token]);

  if (state.kind === "loading") return <main className="shared"><p className="shared-muted">Loading…</p></main>;
  if (state.kind !== "ok") {
    return (
      <main className="shared">
        <span className="shared-kicker">SHARED PROPERTY PASSPORT</span>
        <h1>Not available</h1>
        <p role="alert">{state.text}</p>
      </main>
    );
  }
  const v = state.view;
  return (
    <main className="shared">
      <span className="shared-kicker">SHARED PROPERTY PASSPORT · READ ONLY</span>
      <h1>{v.property.title}</h1>
      <p className="shared-lead">{v.property.location} · {v.property.type} · <code>{v.property.id}</code></p>
      <p className="shared-muted">
        Shared with {v.recipientName} ({v.relationship.toLowerCase()}) on {formatDate(v.sharedOn)}: {shareScopeLabel[v.scope]}. This link works until {formatDateTime(v.expiresAt)}; the owner can withdraw it earlier and sees when it is opened.
      </p>
      <p className="shared-notice">{v.notice}</p>

      <section aria-labelledby="sh-passport">
        <h2 id="sh-passport">Record</h2>
        {v.passport.length === 0 ? <p className="shared-muted">No records yet.</p> : (
          <ol className="shared-timeline">
            {v.passport.map((e) => (
              <li key={e.id}>
                <span className="shared-date">{formatDate(e.date)}</span>
                <div>
                  <strong>{e.title}</strong>
                  <small>{e.kind} · {recordVerificationLabel[e.verification]}{e.ownerReported ? " · added by the owner, not checked" : ""}</small>
                  <small>
                    {e.provider ? `By ${e.provider}` : "Provider not recorded"}
                    {e.actualCost !== null ? ` · ${formatInr(e.actualCost)}${e.verification === "OWNER_REPORTED" ? " (owner reported)" : ""}` : ""}
                    {e.warranty ? ` · Warranty: ${e.warranty}` : ""}
                    {e.documents ? ` · Documents: ${e.documents.join(", ") || "none"}` : e.documentCount ? ` · ${e.documentCount} document${e.documentCount === 1 ? "" : "s"} on record` : ""}
                  </small>
                  {e.corrections?.map((c) => <small key={c.acceptedAt} className="shared-correction">Corrected {formatDate(c.acceptedAt)}: {c.text}</small>)}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {v.report && (
        <section aria-labelledby="sh-report">
          <h2 id="sh-report">Health Report · {formatDate(v.report.issuedAt)}</h2>
          <p className="shared-muted">{v.report.reviewerLabel} · confidence {confidenceLabel[v.report.confidence.band]} ({v.report.confidence.basis})</p>
          <p><strong>Professional opinion:</strong> {v.report.decisionSignal}. {v.report.decisionDetail}</p>
          <p>Estimated repairs: <strong>{repairsText(v.report.remediation)}</strong> (platform estimate, not a quote). {v.report.remediationNote}</p>
          <h3>What was assessed</h3>
          <ul className="shared-systems">
            {v.report.systems.map((s) => <li key={s.system}><strong>{s.system}</strong> · {coverageLabel[s.coverage]} · {s.issueCount} issue{s.issueCount === 1 ? "" : "s"}</li>)}
          </ul>
          <p className="shared-muted">Not assessed is not passed.</p>
          <h3>Findings</h3>
          {v.report.findings.map((f) => (
            <article key={f.id} className="shared-finding">
              <strong>{f.title}</strong>
              <small>{f.id} · {f.system} · {f.location} · {f.severity.toLowerCase()} severity</small>
              <p>{f.summary}</p>
              <small>{verificationLabel[f.verification]} · {issueLabel[f.issue]} · confidence {confidenceLabel[f.confidence.band]} · {f.evidenceCount} evidence item{f.evidenceCount === 1 ? "" : "s"} (not shared)</small>
              <small>{f.estimate ? `Estimate ${formatInrRange(f.estimate)} (not a quote)` : "Needs a vendor quote"} · {f.recommendation}</small>
            </article>
          ))}
          <p className="shared-muted">{v.report.basis}</p>
        </section>
      )}

      {v.documents && (
        <section aria-labelledby="sh-docs">
          <h2 id="sh-docs">Documents on record</h2>
          {v.documents.length === 0 ? <p className="shared-muted">None.</p> : <ul>{v.documents.map((d, i) => <li key={i}>{d.type} · {d.status}{d.documentDate ? ` · ${formatDate(d.documentDate)}` : ""}</li>)}</ul>}
          {v.missingDocuments && v.missingDocuments.length > 0 && <p className="shared-muted">Not received yet: {v.missingDocuments.join(", ")}.</p>}
          <p className="shared-muted">Document review is not a legal title guarantee.</p>
        </section>
      )}

      <p className="shared-muted">Not included in this link: {v.neverShared.join("; ")}.</p>
    </main>
  );
}
