"use client";

import type { Offer } from "@pi/domain/pricing";
import { formatDate } from "@pi/domain/format";
import { usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import AdminFrame, { Loading } from "./admin-frame";
import { fromIstDate, istDate, rupees, useSettings } from "./use-settings";

function newOffer(kind: "offer" | "coupon"): Offer {
  return {
    id: `OFF-${Date.now().toString(36).toUpperCase()}`, label: "", code: kind === "coupon" ? "" : null, kind: "PERCENT", value: 10,
    products: [], cities: [], validFrom: null, validTo: null, maxUses: null, active: false,
  };
}

function summary(o: Offer): string {
  const off = o.kind === "PERCENT" ? `${o.value}% off` : `₹${o.value.toLocaleString("en-IN")} off`;
  const where = [o.products.length ? o.products.join(", ") : "every product", o.cities.length ? `in ${o.cities.join(", ")}` : "in every city"].join(" ");
  const when = [o.validFrom && `from ${formatDate(o.validFrom)}`, o.validTo && `until ${formatDate(o.validTo)}`].filter(Boolean).join(" ");
  return `${off} ${where}${when ? `, ${when}` : ""}${o.maxUses ? `, for the first ${o.maxUses} bookings` : ""}.`;
}

/** Offers apply by themselves; coupons need their code. The customer gets the better one; they never stack. */
export default function OffersAdmin() {
  const s = useSettings("Saved. New quotes and bookings use these offers; existing bookings keep their price.");
  if (!usingApi) return <NeedsApi title="Admin · Offers & coupons" />;
  const settings = s.settings;
  if (!settings) return <Loading error={s.loadError} />;
  const set = (i: number, patch: Partial<Offer>) => s.update({ ...settings, offers: settings.offers.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const cities = [...new Set([...settings.cities, ...settings.offers.flatMap((o) => o.cities)])];

  return (
    <AdminFrame title="Offers & coupons" intro="An offer applies to every matching booking by itself. A coupon applies only when the customer enters its code. The better discount wins, and the price never goes below ₹100."
      updatedAt={settings.updatedAt} updatedBy={settings.updatedBy} dirty={s.dirty} problems={s.problems} message={s.message} onSave={() => void s.save()}>
      {settings.offers.length === 0 && <p className="ops-muted">No offers or coupons yet.</p>}
      {settings.offers.map((o, i) => (
        <section key={o.id} className="ops-panel" aria-label={o.label || "New offer"}>
          <header className="ops-subhead">
            <h2>{o.label || (o.code === null ? "New offer" : "New coupon")} <span className="ops-pill">{o.code === null ? "Offer" : `Coupon ${o.code}`}</span></h2>
            <div className="ops-head-actions">
              <label className="ops-check"><input type="checkbox" checked={o.active} onChange={(e) => set(i, { active: e.target.checked })} /> Active</label>
              <button type="button" className="ops-link-danger" onClick={() => s.update({ ...settings, offers: settings.offers.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          </header>
          <p className="ops-muted">{summary(o)}</p>
          <div className="ops-grid-3">
            <label className="ops-field"><span>Label (shown to customers)</span><input className="ops-input" value={o.label} maxLength={60} onChange={(e) => set(i, { label: e.target.value })} /></label>
            {o.code !== null && (
              <label className="ops-field"><span>Code (4–20 capital letters or digits)</span>
                <input className="ops-input" value={o.code} maxLength={20} onChange={(e) => set(i, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} />
              </label>
            )}
            <label className="ops-field"><span>Discount</span>
              <span className="ops-filters">
                <select className="ops-input" aria-label="Kind of discount" value={o.kind} onChange={(e) => set(i, { kind: e.target.value === "FLAT" ? "FLAT" : "PERCENT" })}>
                  <option value="PERCENT">Percent off</option>
                  <option value="FLAT">Rupees off</option>
                </select>
                <input className="ops-input" aria-label={o.kind === "PERCENT" ? "Percent off" : "Rupees off"} inputMode="numeric" value={o.value || ""} onChange={(e) => set(i, { value: rupees(e.target.value) })} />
              </span>
            </label>
            <label className="ops-field"><span>From (optional)</span><input className="ops-input" type="date" value={istDate(o.validFrom)} onChange={(e) => set(i, { validFrom: fromIstDate(e.target.value, false) })} /></label>
            <label className="ops-field"><span>Until, inclusive (optional)</span><input className="ops-input" type="date" value={istDate(o.validTo)} onChange={(e) => set(i, { validTo: fromIstDate(e.target.value, true) })} /></label>
            <label className="ops-field"><span>Number of bookings (optional)</span>
              <input className="ops-input" inputMode="numeric" value={o.maxUses ?? ""} onChange={(e) => set(i, { maxUses: e.target.value.trim() ? rupees(e.target.value) : null })} />
            </label>
          </div>
          <fieldset className="ops-fieldset">
            <legend className="ops-muted">Products (none ticked = every product)</legend>
            {settings.products.filter((p) => p.name.trim()).map((p) => (
              <label key={p.name} className="ops-check"><input type="checkbox" checked={o.products.includes(p.name)} onChange={() => set(i, { products: toggle(o.products, p.name) })} /> {p.name}</label>
            ))}
          </fieldset>
          <fieldset className="ops-fieldset">
            <legend className="ops-muted">Cities (none ticked = every city{cities.length === 0 ? "; add cities served on the Site tab to choose some" : ""})</legend>
            {cities.map((c) => (
              <label key={c} className="ops-check"><input type="checkbox" checked={o.cities.includes(c)} onChange={() => set(i, { cities: toggle(o.cities, c) })} /> {c}</label>
            ))}
          </fieldset>
        </section>
      ))}
      <div className="ops-head-actions">
        <button type="button" className="ops-button ops-button--ghost" onClick={() => s.update({ ...settings, offers: [...settings.offers, newOffer("offer")] })}>+ Add an offer</button>
        <button type="button" className="ops-button ops-button--ghost" onClick={() => s.update({ ...settings, offers: [...settings.offers, newOffer("coupon")] })}>+ Add a coupon</button>
      </div>
      <p className="ops-muted">New offers start inactive. A coupon that has been used stays counted after you edit it; remove it and add a new one to start counting again.</p>
    </AdminFrame>
  );
}
