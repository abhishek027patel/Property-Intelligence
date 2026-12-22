"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { COST_UNITS, costItemProblems, DESIGN_PARTS, designPartLabel, designUnits, type CostItem, type CostItemInput, type DesignPart } from "@pi/domain/cost-library";
import { confidenceLabel } from "@pi/domain/trust";
import { formatDate } from "@pi/domain/format";
import type { SystemName } from "@pi/domain/property";
import { api, ApiError } from "@/lib/api/client";
import { usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import { ADMIN_TABS } from "./admin-frame";
import { TableScroll } from "@/components/shell/table-scroll";

export type LibraryItem = CostItem & { version: number };
type Message = { tone: "ok" | "bad"; text: string };

const SYSTEMS: SystemName[] = ["Structure", "Electrical", "Plumbing", "Interior", "Exterior", "Documents"];
const errorText = (e: unknown) => (e instanceof ApiError ? [e.message, ...e.problems].filter((v, i, a) => a.indexOf(v) === i).join(" ") : "Something went wrong.");
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

const blank: CostItemInput = { title: "", system: "Structure", unit: "sq ft", minPerUnit: 0, maxPerUnit: 0, cities: [], assumptions: "", exclusions: "", confidence: "LOW", source: "", active: true, design: null };

/**
 * Admin · Cost library (SSOT 14, 78 "initial cost database"). Unit rate ranges report authors use to estimate
 * findings. Every item says what it assumes, excludes and comes from. Items are retired, never deleted.
 */
export default function CostLibraryAdmin() {
  const pathname = usePathname();
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [form, setForm] = useState<CostItemInput>(blank);
  const [editing, setEditing] = useState<LibraryItem | null>(null);
  const [cities, setCities] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<{ items: LibraryItem[] }>("/v1/admin/cost-library")
      .then(({ data }) => { setItems(data.items); setLoadError(null); })
      .catch((e: unknown) => setLoadError(errorText(e)));
  }, []);
  useEffect(() => { if (usingApi) load(); }, [load]);
  if (!usingApi) return <NeedsApi title="Admin · Cost library" />;

  const current: CostItemInput = { ...form, cities: cities.split(",").map((c) => c.trim()).filter(Boolean) };
  const problems = form.title ? costItemProblems(current) : [];
  const startEdit = (item: LibraryItem) => {
    setEditing(item);
    setForm({ title: item.title, system: item.system, unit: item.unit, minPerUnit: item.minPerUnit, maxPerUnit: item.maxPerUnit, cities: item.cities, assumptions: item.assumptions, exclusions: item.exclusions, confidence: item.confidence, source: item.source, active: item.active, design: item.design ?? null });
    setCities(item.cities.join(", "));
    setMessage(null);
  };
  const reset = () => { setEditing(null); setForm(blank); setCities(""); };
  const save = async (body: CostItemInput, item: LibraryItem | null, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      if (item) await api(`/v1/admin/cost-library/${encodeURIComponent(item.id)}`, { method: "PUT", body, headers: { "if-match": `"${item.version}"` } });
      else await api("/v1/admin/cost-library", { method: "POST", body });
      setMessage({ tone: "ok", text: done });
      reset();
      load();
    } catch (e) {
      setMessage({ tone: "bad", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(current, editing, editing ? `Saved "${current.title}". New estimates use it; published reports keep the basis they were made with.` : `Added "${current.title}".`);
  };
  const field = <K extends keyof CostItemInput>(key: K, value: CostItemInput[K]) => setForm({ ...form, [key]: value });

  return (
    <main className="ops-page">
      <nav className="ops-tabs" aria-label="Admin">
        {ADMIN_TABS.map((t) => (
          <Link key={t.href} href={t.href} className={pathname === t.href ? "is-active" : ""} aria-current={pathname === t.href ? "page" : undefined}>{t.label}</Link>
        ))}
      </nav>
      <header className="ops-head">
        <div>
          <p className="ops-kicker">ADMIN</p>
          <h1>Cost library</h1>
          <p className="ops-muted">Unit rate ranges report authors use to estimate findings, and that the Design Studio uses for its parts lists. Keep them close to real local quotes: every estimate shows its source, date, assumptions and exclusions, and is never called a quote. Every change is in the audit log.</p>
        </div>
      </header>
      {message && <p className={`ops-message ops-message--${message.tone}`} role="status">{message.text}</p>}
      {loadError && <p className="ops-message ops-message--bad" role="alert">{loadError}</p>}

      <section className="ops-panel">
        <h2>{editing ? `Edit “${editing.title}”` : "Add an item"}</h2>
        <form onSubmit={submit}>
          <div className="ops-grid-3">
            <label className="ops-field"><span>Work</span><input className="ops-input" value={form.title} maxLength={120} onChange={(e) => field("title", e.target.value)} /></label>
            <label className="ops-field"><span>System</span><select className="ops-input" value={form.system} onChange={(e) => field("system", e.target.value as SystemName)}>{SYSTEMS.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="ops-field"><span>Unit</span><select className="ops-input" value={form.unit} onChange={(e) => field("unit", e.target.value as CostItemInput["unit"])}>{COST_UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
            <label className="ops-field"><span>Low rate per unit (₹)</span><input className="ops-input" type="number" min={1} value={form.minPerUnit || ""} onChange={(e) => field("minPerUnit", Number(e.target.value))} /></label>
            <label className="ops-field"><span>High rate per unit (₹)</span><input className="ops-input" type="number" min={1} value={form.maxPerUnit || ""} onChange={(e) => field("maxPerUnit", Number(e.target.value))} /></label>
            <label className="ops-field"><span>Confidence</span><select className="ops-input" value={form.confidence} onChange={(e) => field("confidence", e.target.value as CostItemInput["confidence"])}><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option></select></label>
          </div>
          <label className="ops-field"><span>Cities (comma-separated; empty means every city)</span><input className="ops-input" value={cities} onChange={(e) => setCities(e.target.value)} /></label>
          <label className="ops-field"><span>Also prices in the Design Studio (optional)</span>
            <select
              className="ops-input" value={form.design ?? ""}
              onChange={(e) => {
                const design = (e.target.value || null) as DesignPart | null;
                setForm({ ...form, design, ...(design ? { system: "Interior", unit: designUnits(design).includes(form.unit) ? form.unit : designUnits(design)[0]! } : {}) });
              }}
            >
              <option value="">Nothing: repair work only</option>
              {DESIGN_PARTS.map((p) => <option key={p} value={p}>{designPartLabel(p)} (per {designUnits(p).join(", ")})</option>)}
            </select>
          </label>
          <label className="ops-field"><span>Assumes</span><textarea className="ops-input" rows={2} value={form.assumptions} maxLength={600} onChange={(e) => field("assumptions", e.target.value)} /></label>
          <label className="ops-field"><span>Excludes</span><textarea className="ops-input" rows={2} value={form.exclusions} maxLength={600} onChange={(e) => field("exclusions", e.target.value)} /></label>
          <label className="ops-field"><span>Source (e.g. “3 vendor quotes, Indore, Nov 2026”)</span><input className="ops-input" value={form.source} maxLength={300} onChange={(e) => field("source", e.target.value)} /></label>
          {problems.length > 0 && <ul className="ops-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          <div className="ops-actions">
            <button type="submit" className="ops-button" disabled={busy || !form.title || problems.length > 0}>{editing ? "Save item" : "Add item"}</button>
            {editing && <button type="button" className="ops-button ops-button--ghost" onClick={reset}>Cancel</button>}
          </div>
        </form>
      </section>

      <section className="ops-panel">
        <h2>Items</h2>
        {!items && !loadError && <p className="ops-muted">Loading…</p>}
        {items?.length === 0 && <p className="ops-muted">No items yet. Add rates from your first vendor quotes.</p>}
        {items && items.length > 0 && (
          <TableScroll label="Cost library"><table className="ops-table">
            <thead><tr><th>Work</th><th>Rate per unit</th><th>Where</th><th>Confidence and source</th><th>Status</th><th /></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td><strong>{i.title}</strong><br /><span className="ops-muted">{i.system}{i.design ? ` · Design Studio: ${designPartLabel(i.design)}` : ""}</span></td>
                  <td>{rupees(i.minPerUnit)}–{rupees(i.maxPerUnit)} / {i.unit}</td>
                  <td>{i.cities.length ? i.cities.join(", ") : "All cities"}</td>
                  <td>{confidenceLabel[i.confidence]}<br /><span className="ops-muted">{i.source} · {formatDate(i.updatedAt)}</span></td>
                  <td><span className={`ops-pill ${i.active ? "ops-pill--ok" : "ops-pill--warn"}`}>{i.active ? "In use" : "Retired"}</span></td>
                  <td className="ops-actions">
                    <button type="button" className="ops-button ops-button--small" onClick={() => startEdit(i)}>Edit</button>
                    <button type="button" className="ops-button ops-button--ghost ops-button--small" disabled={busy} onClick={() => void save({ ...i, active: !i.active }, i, i.active ? `Retired "${i.title}". Published reports keep their basis.` : `"${i.title}" is in use again.`)}>
                      {i.active ? "Retire" : "Use again"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></TableScroll>
        )}
      </section>
    </main>
  );
}
