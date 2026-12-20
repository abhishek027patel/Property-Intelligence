"use client";

import { useCallback, useEffect, useState } from "react";
import { correctionDecisionProblem, type PassportCorrection } from "@pi/domain/passport-sharing";
import { formatDate } from "@pi/domain/format";
import { api, ApiError, usingApi } from "@/lib/api/client";
import { TableScroll } from "@/components/shell/table-scroll";

const errorText = (e: unknown) => (e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Something went wrong.");

/**
 * Passport correction requests (SSOT 130.11). Check the owner's documents, then accept (your note is shown on the
 * record with the date; the original is kept) or decline with a reason the owner will read.
 */
export default function PassportCorrectionsQueue() {
  const [items, setItems] = useState<PassportCorrection[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    api<PassportCorrection[]>("/v1/admin/passport/corrections").then(({ data }) => setItems(data)).catch((e: unknown) => setMessage({ ok: false, text: errorText(e) }));
  }, []);
  useEffect(() => { if (usingApi) load(); }, [load]);
  if (!usingApi || !items) return null;

  const decide = async (c: PassportCorrection, decision: "ACCEPTED" | "DECLINED") => {
    const note = notes[c.id] ?? "";
    const problem = correctionDecisionProblem(c, decision, note);
    if (problem) return setMessage({ ok: false, text: problem });
    try {
      await api(`/v1/admin/passport/corrections/${encodeURIComponent(c.id)}/decision`, { method: "POST", body: { decision, note } });
      setMessage({ ok: true, text: decision === "ACCEPTED" ? `${c.id}: correction accepted and shown on the record.` : `${c.id}: declined; the owner sees your reason.` });
      setNotes((n) => ({ ...n, [c.id]: "" }));
      load();
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) });
    }
  };

  return (
    <section className="ops-panel">
      <h2>Passport correction requests ({items.length} waiting)</h2>
      <p className="ops-muted">Check the documents the owner attached. Accept with the correction as it should appear on the record, or decline with the reason. The original record is never changed.</p>
      {message && <p className={`ops-message ops-message--${message.ok ? "ok" : "bad"}`} role="status">{message.text}</p>}
      {items.length === 0 ? <p className="ops-muted">No requests waiting.</p> : (
        <TableScroll label="Passport correction requests"><table className="ops-table">
          <thead><tr><th>Request</th><th>Property</th><th>What the owner says</th><th>Decision</th></tr></thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id}>
                <td><strong>{c.eventTitle}</strong><br /><span className="ops-muted">{c.id} · record {c.eventId} · {formatDate(c.createdAt)}</span></td>
                <td>{c.propertyId}</td>
                <td>{c.text}<br /><span className="ops-muted">Documents: {c.documentIds.length ? c.documentIds.join(", ") : "none attached"}</span></td>
                <td className="ops-actions">
                  <input className="ops-input" aria-label={`Note for ${c.id}`} placeholder="Correction as shown, or why not" value={notes[c.id] ?? ""} onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })} />
                  <button type="button" className="ops-button ops-button--small" onClick={() => void decide(c, "ACCEPTED")}>Accept</button>
                  <button type="button" className="ops-button ops-button--ghost ops-button--small" onClick={() => void decide(c, "DECLINED")}>Decline</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></TableScroll>
      )}
    </section>
  );
}
