"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ChecklistVersion, ChecklistVersionItem, TaxonomyEntry } from "@pi/domain/checklists";
import { itemsProblems } from "@pi/domain/checklists";
import type { Severity } from "@pi/domain/trust";
import { api } from "@/lib/api/client";
import { act, useApi, usingApi } from "@/lib/api/use-api";
import { useStaffRole } from "@/lib/auth/roles";
import NeedsApi from "@/components/shell/needs-api";
import { statusText } from "./checklist-list";

const categories: ChecklistVersionItem["category"][] = ["Structure", "Electrical", "Plumbing", "Interior", "Exterior"];
const severities: Severity[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const emptyTaxonomy = (): TaxonomyEntry => ({ defectCategory: "", typicalSeverity: "MEDIUM", evidenceRequirement: "", recommendedAction: "", escalationCriteria: "", professionalReview: false, reinspection: false });

/** View or edit one checklist version; submit, return or approve it. */
export default function ChecklistEditor({ checklistId }: { checklistId: string }) {
  const router = useRouter();
  const { can } = useStaffRole();
  const { data, error, reload } = useApi<ChecklistVersion>(`/v1/admin/checklists/${encodeURIComponent(checklistId)}`);
  const [draft, setDraft] = useState(data);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  // What the server holds replaces the draft whenever it is loaded again.
  const [from, setFrom] = useState(data);
  if (data !== from) { setFrom(data); setDraft(data); }
  if (!usingApi) return <NeedsApi title="Checklist" />;
  if (error) return <main className="ops-page"><p className="ops-message ops-message--bad" role="alert">{error}</p></main>;
  if (!draft || !data) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;

  const editable = draft.status === "DRAFT" && can("checklists.manage");
  const problems = itemsProblems(draft.items);
  const setItem = (i: number, patch: Partial<ChecklistVersionItem>) => setDraft({ ...draft, items: draft.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  const setTax = (i: number, patch: Partial<TaxonomyEntry>) => setItem(i, { taxonomy: { ...(draft.items[i]?.taxonomy ?? emptyTaxonomy()), ...patch } });
  const done = (r: { ok: true } | { ok: false; message: string }, ok: string) => {
    setMessage(r.ok ? { tone: "ok", text: ok } : { tone: "bad", text: r.message });
    if (r.ok) reload();
  };
  const path = `/v1/admin/checklists/${encodeURIComponent(draft.id)}`;

  return (
    <main className="ops-page">
      <Link href="/checklists" className="ops-back">← Checklists</Link>
      <header className="ops-head">
        <div>
          <p className="ops-kicker">{draft.id} · {statusText[draft.status].toUpperCase()}</p>
          <h1>{draft.title}</h1>
          <p className="ops-muted">Author {draft.author}{draft.approvedBy ? ` · approved by ${draft.approvedBy}` : ""}</p>
        </div>
        <div className="ops-head-actions">
          {(draft.status === "PUBLISHED" || draft.status === "RETIRED") && can("checklists.manage") && (
            <button type="button" className="ops-button ops-button--ghost" onClick={async () => {
              try {
                const { data: d } = await api<ChecklistVersion>(`${path}/new-version`, { method: "POST" });
                router.push(`/checklists/${d.id}`);
              } catch (e) {
                setMessage({ tone: "bad", text: e instanceof Error ? e.message : "Could not start a new version" });
              }
            }}>Start a new version</button>
          )}
          {editable && <button type="button" className="ops-button" onClick={async () => done(await act(path, "PUT", { title: draft.title, items: draft.items, changeNote: draft.changeNote }), "Draft saved.")}>Save draft</button>}
          {editable && <button type="button" className="ops-button" disabled={problems.length > 0} onClick={async () => done(await act(`${path}/submit`, "POST"), "Submitted for review.")}>Submit for review</button>}
          {draft.status === "IN_REVIEW" && can("checklists.approve") && (
            <>
              <button type="button" className="ops-button ops-button--ghost" onClick={async () => done(await act(`${path}/return`, "POST"), "Returned to the author.")}>Return to author</button>
              <button type="button" className="ops-button" onClick={async () => done(await act(`${path}/approve`, "POST"), "Approved and published. New jobs use this version.")}>Approve and publish</button>
            </>
          )}
        </div>
      </header>
      {message && <p className={`ops-message ops-message--${message.tone}`} role="status">{message.text}</p>}
      {editable && problems.length > 0 && <ul className="ops-problems">{problems.slice(0, 6).map((p) => <li key={p}>{p}</li>)}</ul>}
      <fieldset className="ops-panel ops-fieldset" disabled={!editable}>
        <legend>Version details</legend>
        <label className="ops-field"><span>Title</span><input className="ops-input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
        <label className="ops-field"><span>What changed in this version</span><input className="ops-input" value={draft.changeNote} onChange={(e) => setDraft({ ...draft, changeNote: e.target.value })} /></label>
      </fieldset>
      <fieldset className="ops-panel ops-fieldset" disabled={!editable}>
        <legend>Items ({draft.items.length})</legend>
        {draft.items.map((it, i) => (
          <article key={i} className="ops-finding">
            <header>
              <span className="ops-card-id">{it.id || "(new)"}</span>
              {editable && <button type="button" className="ops-link-danger" onClick={() => setDraft({ ...draft, items: draft.items.filter((_, j) => j !== i) })}>Remove</button>}
            </header>
            <div className="ops-grid-3">
              <label className="ops-field"><span>Id (e.g. STR-01)</span><input className="ops-input" value={it.id} onChange={(e) => setItem(i, { id: e.target.value.toUpperCase() })} /></label>
              <label className="ops-field"><span>System</span>
                <select className="ops-input" value={it.category} onChange={(e) => setItem(i, { category: e.target.value as ChecklistVersionItem["category"] })}>{categories.map((c) => <option key={c}>{c}</option>)}</select>
              </label>
              <label className="ops-field"><span>Label</span><input className="ops-input" value={it.label} onChange={(e) => setItem(i, { label: e.target.value })} /></label>
            </div>
            <label className="ops-field"><span>Guidance for the inspector</span><textarea className="ops-input" rows={2} value={it.guidance} onChange={(e) => setItem(i, { guidance: e.target.value })} /></label>
            <label className="ops-check"><input type="checkbox" checked={it.taxonomy !== null} onChange={(e) => setItem(i, { taxonomy: e.target.checked ? emptyTaxonomy() : null })} /> Condition taxonomy (SSOT 23)</label>
            {it.taxonomy && (
              <div className="ops-grid-2">
                <label className="ops-field"><span>Defect category</span><input className="ops-input" value={it.taxonomy.defectCategory} onChange={(e) => setTax(i, { defectCategory: e.target.value })} /></label>
                <label className="ops-field"><span>Typical severity</span>
                  <select className="ops-input" value={it.taxonomy.typicalSeverity} onChange={(e) => setTax(i, { typicalSeverity: e.target.value as Severity })}>{severities.map((s) => <option key={s}>{s}</option>)}</select>
                </label>
                <label className="ops-field"><span>Evidence required</span><input className="ops-input" value={it.taxonomy.evidenceRequirement} onChange={(e) => setTax(i, { evidenceRequirement: e.target.value })} /></label>
                <label className="ops-field"><span>Recommended action</span><input className="ops-input" value={it.taxonomy.recommendedAction} onChange={(e) => setTax(i, { recommendedAction: e.target.value })} /></label>
                <label className="ops-field"><span>Escalate when</span><input className="ops-input" value={it.taxonomy.escalationCriteria} onChange={(e) => setTax(i, { escalationCriteria: e.target.value })} /></label>
                <div>
                  <label className="ops-check"><input type="checkbox" checked={it.taxonomy.professionalReview} onChange={(e) => setTax(i, { professionalReview: e.target.checked })} /> Needs professional review</label>
                  <label className="ops-check"><input type="checkbox" checked={it.taxonomy.reinspection} onChange={(e) => setTax(i, { reinspection: e.target.checked })} /> Needs re-inspection after repair</label>
                </div>
              </div>
            )}
          </article>
        ))}
        {editable && <button type="button" className="ops-button ops-button--ghost" onClick={() => setDraft({ ...draft, items: [...draft.items, { id: "", category: "Structure", label: "", guidance: "", taxonomy: null }] })}>+ Add item</button>}
      </fieldset>
    </main>
  );
}
