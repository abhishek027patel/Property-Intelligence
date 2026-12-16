"use client";

import type { AiPrice } from "@pi/domain/analytics";
import { usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import AdminFrame, { Loading } from "@/components/admin-console/admin-frame";
import { useSettings } from "@/components/admin-console/use-settings";
import { TableScroll } from "@/components/shell/table-scroll";

/** Admin · AI & policies (SSOT 140.5 W3): the AI price table used for cost estimates, and the policy versions. */
export default function SettingsView() {
  const s = useSettings("Saved.");
  if (!usingApi) return <NeedsApi title="Admin · AI & policies" />;
  const settings = s.settings;
  if (!settings) return <Loading error={s.loadError} />;
  const setPrice = (i: number, patch: Partial<AiPrice>) => s.update({ ...settings, aiPrices: settings.aiPrices.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const policies = settings.policies;

  return (
    <AdminFrame title="AI & policies" intro="The AI price table for cost estimates, and the versions of the terms and privacy notice customers accept."
      updatedAt={settings.updatedAt} updatedBy={settings.updatedBy} dirty={s.dirty} problems={s.problems} message={s.message} onSave={() => void s.save()}>
      <section className="ops-panel">
        <h2>AI price table (for cost estimates)</h2>
        <p className="ops-muted">Rupees per million tokens, per provider and model, as named in the AI request log. Used only to estimate cost in Analytics.</p>
        <TableScroll label="Settings"><table className="ops-table">
          <thead><tr><th>Provider</th><th>Model</th><th>Input ₹ / 1M</th><th>Output ₹ / 1M</th><th /></tr></thead>
          <tbody>
            {settings.aiPrices.map((p, i) => (
              <tr key={i}>
                <td><input className="ops-input" value={p.provider} onChange={(e) => setPrice(i, { provider: e.target.value })} aria-label="Provider" /></td>
                <td><input className="ops-input" value={p.model} onChange={(e) => setPrice(i, { model: e.target.value })} aria-label="Model" /></td>
                <td><input className="ops-input" inputMode="decimal" value={p.inputPerMillionInr} onChange={(e) => setPrice(i, { inputPerMillionInr: Number(e.target.value) || 0 })} aria-label="Input price" /></td>
                <td><input className="ops-input" inputMode="decimal" value={p.outputPerMillionInr} onChange={(e) => setPrice(i, { outputPerMillionInr: Number(e.target.value) || 0 })} aria-label="Output price" /></td>
                <td><button type="button" className="ops-link-danger" onClick={() => s.update({ ...settings, aiPrices: settings.aiPrices.filter((_, j) => j !== i) })}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table></TableScroll>
        <button type="button" className="ops-button ops-button--ghost" onClick={() => s.update({ ...settings, aiPrices: [...settings.aiPrices, { provider: "", model: "", inputPerMillionInr: 0, outputPerMillionInr: 0 }] })}>+ Add a model</button>
      </section>
      <section className="ops-panel">
        <h2>Terms and privacy notice</h2>
        <p className="ops-muted">Versions customers accept when they book (SSOT 59). Changing a version asks every customer to accept again at their next booking. Publish the new text first.</p>
        <div className="ops-grid-2">
          <label className="ops-field"><span>Terms version</span><input className="ops-input" value={policies.termsVersion} maxLength={40} onChange={(e) => s.update({ ...settings, policies: { ...policies, termsVersion: e.target.value } })} /></label>
          <label className="ops-field"><span>Privacy notice version</span><input className="ops-input" value={policies.privacyNoticeVersion} maxLength={40} onChange={(e) => s.update({ ...settings, policies: { ...policies, privacyNoticeVersion: e.target.value } })} /></label>
        </div>
        <label className="ops-check"><input type="checkbox" checked={policies.reviewedByCounsel} onChange={(e) => s.update({ ...settings, policies: { ...policies, reviewedByCounsel: e.target.checked } })} /> Reviewed and approved by counsel (removes the &ldquo;draft&rdquo; label customers see)</label>
      </section>
    </AdminFrame>
  );
}
