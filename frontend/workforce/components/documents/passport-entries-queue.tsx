"use client";

import { useCallback, useEffect, useState } from "react";
import { verifyProblem, type PassportEntry } from "@pi/domain/passport-entries";
import { formatDate } from "@pi/domain/format";
import { formatInr } from "@pi/domain/trust";
import { api, ApiError, usingApi } from "@/lib/api/client";
import { TableScroll } from "@/components/shell/table-scroll";

const errorText = (e: unknown) => (e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Something went wrong.");

/**
 * Owner Passport entries (SSOT 12). Staff open the attached documents and mark an entry "document recorded" when a
 * document supports it. This checks the record, not the quality of the work.
 */
export default function PassportEntriesQueue() {
  const [entries, setEntries] = useState<PassportEntry[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    api<PassportEntry[]>("/v1/admin/passport/entries").then(({ data }) => setEntries(data)).catch((e: unknown) => setMessage({ ok: false, text: errorText(e) }));
  }, []);
  useEffect(() => { if (usingApi) load(); }, [load]);
  if (!usingApi || !entries) return null;

  const decide = async (entry: PassportEntry, level: PassportEntry["verification"]) => {
    const note = notes[entry.id] ?? "";
    const problem = verifyProblem(entry, level, note);
    if (problem) return setMessage({ ok: false, text: problem });
    try {
      await api(`/v1/admin/passport/entries/${encodeURIComponent(entry.id)}/verification`, { method: "PUT", body: { level, note } });
      setMessage({ ok: true, text: level === "DOCUMENT_RECORDED" ? `${entry.id} marked as document recorded.` : `${entry.id} is owner reported again.` });
      load();
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) });
    }
  };
  const toCheck = entries.filter((e) => e.verification === "OWNER_REPORTED");

  return (
    <section className="ops-panel">
      <h2>Owner Passport entries ({toCheck.length} to check)</h2>
      <p className="ops-muted">Open the attached documents above. Mark an entry document recorded only when a document supports what, when and who. This checks the record, not the quality of the work.</p>
      {message && <p className={`ops-message ops-message--${message.ok ? "ok" : "bad"}`} role="status">{message.text}</p>}
      {entries.length === 0 ? <p className="ops-muted">No owner entries.</p> : (
        <TableScroll label="Passport entries"><table className="ops-table">
          <thead><tr><th>Entry</th><th>Property</th><th>Details</th><th>Status</th><th>Check</th></tr></thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td><strong>{e.title}</strong><br /><span className="ops-muted">{e.kind} · {formatDate(e.date)} · {e.id}</span></td>
                <td>{e.propertyId}</td>
                <td>
                  {e.provider ?? "Provider not given"}{e.actualCost !== null ? ` · ${formatInr(e.actualCost)} (owner reported)` : ""}{e.warranty ? ` · Warranty: ${e.warranty}` : ""}
                  <br /><span className="ops-muted">Documents: {e.documentIds.length ? e.documentIds.join(", ") : "none attached"}</span>
                </td>
                <td>
                  <span className={`ops-pill ${e.verification === "DOCUMENT_RECORDED" ? "ops-pill--ok" : "ops-pill--warn"}`}>{e.verification === "DOCUMENT_RECORDED" ? "Document recorded" : "Owner reported"}</span>
                  {e.verifiedBy && <><br /><span className="ops-muted">{e.verifiedBy}: {e.verificationNote}</span></>}
                </td>
                <td className="ops-actions">
                  <input className="ops-input" aria-label={`What you checked for ${e.id}`} placeholder="What you checked" value={notes[e.id] ?? ""} onChange={(ev) => setNotes({ ...notes, [e.id]: ev.target.value })} />
                  {e.verification === "OWNER_REPORTED"
                    ? <button type="button" className="ops-button ops-button--small" disabled={e.documentIds.length === 0} onClick={() => void decide(e, "DOCUMENT_RECORDED")}>Document recorded</button>
                    : <button type="button" className="ops-button ops-button--ghost ops-button--small" onClick={() => void decide(e, "OWNER_REPORTED")}>Back to owner reported</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></TableScroll>
      )}
    </section>
  );
}
