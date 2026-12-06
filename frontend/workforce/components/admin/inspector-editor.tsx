"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import type { InspectorProfile, InspectorWorkload, Unavailability } from "@pi/domain/inspectors";
import { api, ApiError, usingApi } from "@/lib/api/client";
import { useStaffRole } from "@/lib/auth/roles";

type Row = InspectorProfile & { version: number; workload: InspectorWorkload };
const NEW = "new";

function blank(): Row {
  return { id: "", name: "", cities: [], qualifications: [], active: true, userId: null, unavailable: [], dailyCapacity: 2, version: 0, workload: { inspectorId: "", upcoming: 0, inProgress: 0, inQa: 0, completed: 0, findingsReviewed: 0, findingsTotal: 0, changesRequested: 0, evidencePerFinding: null } };
}

const list = (text: string) => text.split(",").map((s) => s.trim()).filter(Boolean);

/** Inspector profile (SSOT 140.4): cities, qualifications, absences, daily capacity, linked sign-in. Scheduling checks these. */
export default function InspectorEditor({ inspectorId }: { inspectorId: string }) {
  const router = useRouter();
  const { can } = useStaffRole();
  const isNew = inspectorId === NEW;
  const [row, setRow] = useState<Row | null>(isNew ? blank() : null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cities, setCities] = useState("");
  const [quals, setQuals] = useState("");
  const [away, setAway] = useState<Unavailability>({ from: "", to: "", reason: "" });
  const editable = usingApi && can("inspectors.manage");

  useEffect(() => {
    if (isNew || !usingApi) return;
    api<Row>(`/v1/admin/inspectors/${encodeURIComponent(inspectorId)}`)
      .then(({ data }) => {
        setRow(data);
        setCities(data.cities.join(", "));
        setQuals(data.qualifications.join(", "));
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load the inspector"));
  }, [inspectorId, isNew]);

  if (!usingApi) {
    return (
      <main className="ops-page">
        <Link href="/inspectors" className="ops-back">← Inspectors</Link>
        <p className="ops-muted">Editing profiles needs the API (set NEXT_PUBLIC_API_URL). Sample inspectors are read-only.</p>
      </main>
    );
  }
  if (error && !row) return <main className="ops-page"><p className="ops-message ops-message--bad" role="alert">{error}</p></main>;
  if (!row) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;

  const set = (patch: Partial<Row>) => {
    setRow({ ...row, ...patch });
    setSaved(null);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const body = { name: row.name, cities: list(cities), qualifications: list(quals), active: row.active, userId: row.userId?.trim() ? row.userId.trim() : null, unavailable: row.unavailable, dailyCapacity: row.dailyCapacity };
    try {
      if (isNew) {
        const { data } = await api<Row>("/v1/admin/inspectors", { method: "POST", body: { id: row.id.trim(), ...body } });
        router.replace(`/inspectors/${encodeURIComponent(data.id)}`);
        return;
      }
      const { data } = await api<Row>(`/v1/admin/inspectors/${encodeURIComponent(row.id)}`, { method: "PUT", body, headers: { "if-match": `"${row.version}"` } });
      setRow({ ...row, ...data });
      setSaved("Saved.");
    } catch (e) {
      setError(e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const addAway = () => {
    if (!away.from || !away.to || away.from > away.to) {
      setError("Absence needs a start date on or before the end date.");
      return;
    }
    set({ unavailable: [...row.unavailable, away].sort((a, b) => a.from.localeCompare(b.from)) });
    setAway({ from: "", to: "", reason: "" });
    setError(null);
  };

  return (
    <main className="ops-page">
      <Link href="/inspectors" className="ops-back">← Inspectors</Link>
      <header className="ops-head">
        <div>
          <p className="ops-kicker">{isNew ? "NEW INSPECTOR" : `INSPECTOR · ${row.id}`}</p>
          <h1>{isNew ? "Add an inspector" : row.name}</h1>
        </div>
      </header>
      {!editable && <p className="ops-message ops-message--ok">Read-only for your role. Inspector leads and platform admins can edit profiles.</p>}
      <div className="ops-detail">
        <form className="ops-panel ops-fieldset" onSubmit={(e) => void save(e)}>
          <fieldset disabled={!editable || busy} className="ops-fieldset" style={{ border: 0, padding: 0, display: "grid", gap: 12 }}>
            {isNew && (
              <label className="ops-field"><span>Inspector ID (INS- and digits)</span><input className="ops-input" value={row.id} onChange={(e) => set({ id: e.target.value.toUpperCase() })} placeholder="INS-04" required pattern="INS-[0-9]{2,6}" /></label>
            )}
            <label className="ops-field"><span>Name</span><input className="ops-input" value={row.name} onChange={(e) => set({ name: e.target.value })} required minLength={2} maxLength={120} /></label>
            <label className="ops-field"><span>Cities covered (comma-separated)</span><input className="ops-input" value={cities} onChange={(e) => setCities(e.target.value)} placeholder="Indore, Bhopal" required /></label>
            <label className="ops-field"><span>Qualifications (comma-separated)</span><input className="ops-input" value={quals} onChange={(e) => setQuals(e.target.value)} placeholder="B.E. Civil, Certified home inspector" /></label>
            <div className="ops-grid-2">
              <label className="ops-field"><span>Inspections per day (capacity)</span><input className="ops-input" type="number" min={1} max={6} value={row.dailyCapacity} onChange={(e) => set({ dailyCapacity: Math.max(1, Math.min(6, Number(e.target.value) || 1)) })} /></label>
              <label className="ops-check"><input type="checkbox" checked={row.active} onChange={(e) => set({ active: e.target.checked })} /> Active (can be scheduled)</label>
            </div>
            <label className="ops-field"><span>Linked sign-in (Keycloak user id, so they see their own jobs)</span><input className="ops-input" value={row.userId ?? ""} onChange={(e) => set({ userId: e.target.value })} placeholder="Leave empty until their account exists" /></label>

            <h2>Absences</h2>
            {row.unavailable.length === 0 && <p className="ops-muted">No absences recorded.</p>}
            <ul className="ops-queue">
              {row.unavailable.map((u, i) => (
                <li key={`${u.from}-${u.to}-${i}`}>
                  <span>{u.from === u.to ? u.from : `${u.from} → ${u.to}`}{u.reason ? ` · ${u.reason}` : ""}</span>
                  {editable && <button type="button" className="ops-link-danger" onClick={() => set({ unavailable: row.unavailable.filter((_, j) => j !== i) })}>Remove</button>}
                </li>
              ))}
            </ul>
            {editable && (
              <div className="ops-grid-3">
                <label className="ops-field"><span>From</span><input className="ops-input" type="date" value={away.from} onChange={(e) => setAway({ ...away, from: e.target.value })} /></label>
                <label className="ops-field"><span>To</span><input className="ops-input" type="date" value={away.to} onChange={(e) => setAway({ ...away, to: e.target.value })} /></label>
                <label className="ops-field"><span>Reason (optional)</span><input className="ops-input" value={away.reason} maxLength={200} onChange={(e) => setAway({ ...away, reason: e.target.value })} /></label>
                <button type="button" className="ops-button ops-button--ghost" onClick={addAway}>Add absence</button>
              </div>
            )}
            {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
            {saved && <p className="ops-message ops-message--ok" role="status">{saved}</p>}
            {editable && <button type="submit" className="ops-button" style={{ justifySelf: "start" }}>{busy ? "Saving…" : isNew ? "Add inspector" : "Save profile"}</button>}
          </fieldset>
        </form>
        {!isNew && (
          <aside className="ops-side">
            <section className="ops-panel">
              <h2>Workload and quality</h2>
              <dl className="ops-facts">
                <div><dt>Upcoming</dt><dd>{row.workload.upcoming}</dd></div>
                <div><dt>In progress</dt><dd>{row.workload.inProgress}</dd></div>
                <div><dt>In QA</dt><dd>{row.workload.inQa}</dd></div>
                <div><dt>Completed</dt><dd>{row.workload.completed}</dd></div>
                <div><dt>Changes requested</dt><dd>{row.workload.changesRequested} of {row.workload.findingsReviewed} reviewed</dd></div>
                <div><dt>Evidence per finding</dt><dd>{row.workload.evidencePerFinding ?? "—"}</dd></div>
              </dl>
              <p className="ops-muted">Counts, not a rating. Changes are recorded in the audit log.</p>
            </section>
          </aside>
        )}
      </div>
    </main>
  );
}
