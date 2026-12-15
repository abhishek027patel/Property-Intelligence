"use client";

import { useEffect, useState } from "react";
import type { PlatformSettings } from "@pi/domain/settings";
import { settingsProblems } from "@pi/domain/settings";
import type { AiPrice } from "@pi/domain/analytics";
import { formatDateTime } from "@pi/domain/format";
import { api, ApiError } from "@/lib/api/client";
import { usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";

/** Settings (SSOT 140.5 W3): product prices for new bookings, and the AI price table used for cost estimates. */
export default function SettingsView() {
  const [etag, setEtag] = useState<string | null>(null);
  const [s, setS] = useState<PlatformSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!usingApi) return;
    api<PlatformSettings>("/v1/admin/settings").then(({ data, etag: e }) => { setS(data); setEtag(e); }).catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load"));
  }, [tick]);
  if (!usingApi) return <NeedsApi title="Settings" />;
  if (error) return <main className="ops-page"><p className="ops-message ops-message--bad" role="alert">{error}</p></main>;
  if (!s) return <main className="ops-page"><p className="ops-muted">Loading…</p></main>;

  const problems = settingsProblems(s);
  const setPrice = (i: number, patch: Partial<AiPrice>) => setS({ ...s, aiPrices: s.aiPrices.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const save = async () => {
    try {
      const { data, etag: e } = await api<PlatformSettings>("/v1/admin/settings", { method: "PUT", body: { products: s.products, aiPrices: s.aiPrices, policies: s.policies }, headers: etag ? { "if-match": etag } : {} });
      setS(data);
      setEtag(e);
      setMessage({ tone: "ok", text: "Saved. New bookings use these prices; existing jobs keep theirs." });
    } catch (e) {
      setMessage({ tone: "bad", text: e instanceof ApiError ? [e.message, ...e.problems].join(" ") : "Could not save." });
      if (e instanceof ApiError && e.status === 412) setTick((t) => t + 1);
    }
  };

  return (
    <main className="ops-page">
      <header className="ops-head">
        <div><p className="ops-kicker">SETTINGS</p><h1>Products and prices</h1>{s.updatedAt && <p className="ops-muted">Last changed {formatDateTime(s.updatedAt)} by {s.updatedBy}</p>}</div>
        <div className="ops-head-actions"><button type="button" className="ops-button" disabled={problems.length > 0} onClick={() => void save()}>Save settings</button></div>
      </header>
      {message && <p className={`ops-message ops-message--${message.tone}`} role="status">{message.text}</p>}
      {problems.length > 0 && <ul className="ops-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      <section className="ops-panel">
        <h2>Products customers can book</h2>
        <p className="ops-muted">Pricing is a Phase 0 business decision (SSOT 77–83). Changes apply to new bookings only and are recorded in the audit log.</p>
        {s.products.map((p, i) => (
          <article key={p.name} className="ops-finding">
            <header><strong>{p.name}</strong><label className="ops-check"><input type="checkbox" checked={p.available} onChange={(e) => setS({ ...s, products: s.products.map((x, j) => (j === i ? { ...x, available: e.target.checked } : x)) })} /> Available</label></header>
            <div className="ops-grid-2">
              <label className="ops-field"><span>Price (₹, including taxes as shown to customers)</span><input className="ops-input" inputMode="numeric" value={p.priceInr} onChange={(e) => setS({ ...s, products: s.products.map((x, j) => (j === i ? { ...x, priceInr: Number(e.target.value.replace(/[^\d]/g, "")) || 0 } : x)) })} /></label>
              <label className="ops-field"><span>Description</span><input className="ops-input" value={p.description} onChange={(e) => setS({ ...s, products: s.products.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} /></label>
            </div>
          </article>
        ))}
      </section>
      <section className="ops-panel">
        <h2>AI price table (for cost estimates)</h2>
        <p className="ops-muted">Rupees per million tokens, per provider and model, as named in the AI request log. Used only to estimate cost in Analytics.</p>
        <table className="ops-table">
          <thead><tr><th>Provider</th><th>Model</th><th>Input ₹ / 1M</th><th>Output ₹ / 1M</th><th /></tr></thead>
          <tbody>
            {s.aiPrices.map((p, i) => (
              <tr key={i}>
                <td><input className="ops-input" value={p.provider} onChange={(e) => setPrice(i, { provider: e.target.value })} aria-label="Provider" /></td>
                <td><input className="ops-input" value={p.model} onChange={(e) => setPrice(i, { model: e.target.value })} aria-label="Model" /></td>
                <td><input className="ops-input" inputMode="decimal" value={p.inputPerMillionInr} onChange={(e) => setPrice(i, { inputPerMillionInr: Number(e.target.value) || 0 })} aria-label="Input price" /></td>
                <td><input className="ops-input" inputMode="decimal" value={p.outputPerMillionInr} onChange={(e) => setPrice(i, { outputPerMillionInr: Number(e.target.value) || 0 })} aria-label="Output price" /></td>
                <td><button type="button" className="ops-link-danger" onClick={() => setS({ ...s, aiPrices: s.aiPrices.filter((_, j) => j !== i) })}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" className="ops-button ops-button--ghost" onClick={() => setS({ ...s, aiPrices: [...s.aiPrices, { provider: "", model: "", inputPerMillionInr: 0, outputPerMillionInr: 0 }] })}>+ Add a model</button>
      </section>
      <section className="ops-panel">
        <h2>Terms and privacy notice</h2>
        <p className="ops-muted">Versions customers accept when they book (SSOT 59). Changing a version asks every customer to accept again at their next booking. Publish the new text first.</p>
        <div className="ops-grid-2">
          <label className="ops-field"><span>Terms version</span><input className="ops-input" value={s.policies.termsVersion} maxLength={40} onChange={(e) => setS({ ...s, policies: { ...s.policies, termsVersion: e.target.value } })} /></label>
          <label className="ops-field"><span>Privacy notice version</span><input className="ops-input" value={s.policies.privacyNoticeVersion} maxLength={40} onChange={(e) => setS({ ...s, policies: { ...s.policies, privacyNoticeVersion: e.target.value } })} /></label>
        </div>
        <label className="ops-check"><input type="checkbox" checked={s.policies.reviewedByCounsel} onChange={(e) => setS({ ...s, policies: { ...s.policies, reviewedByCounsel: e.target.checked } })} /> Reviewed and approved by counsel (removes the &ldquo;draft&rdquo; label customers see)</label>
      </section>
    </main>
  );
}
