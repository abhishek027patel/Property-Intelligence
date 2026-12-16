"use client";

import { useState } from "react";
import { quote, type Product } from "@pi/domain/pricing";
import { usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import AdminFrame, { Loading } from "./admin-frame";
import { rupees, useSettings } from "./use-settings";
import { TableScroll } from "@/components/shell/table-scroll";

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const NEW_PRODUCT: Product = { name: "", description: "", siteVisit: true, priceInr: 0, cityPrices: [], available: false };

/** Products customers can book, their base price and any price per city. Bookings keep the price they were made at. */
export default function PricingAdmin() {
  const s = useSettings("Saved. New bookings use these prices; existing bookings keep theirs.");
  const [check, setCheck] = useState({ product: "", city: "", coupon: "" });
  if (!usingApi) return <NeedsApi title="Admin · Products & prices" />;
  const settings = s.settings;
  if (!settings) return <Loading error={s.loadError} />;
  const setProduct = (i: number, patch: Partial<Product>) =>
    s.update({ ...settings, products: settings.products.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const checked = check.product
    ? quote({ products: settings.products, offers: settings.offers, uses: {}, product: check.product, city: check.city || "—", coupon: check.coupon || null, at: new Date().toISOString() })
    : null;

  return (
    <AdminFrame title="Products & prices" intro="Prices include taxes, as shown to customers. Price points are still a Phase 0 test: change them here, without a release."
      updatedAt={settings.updatedAt} updatedBy={settings.updatedBy} dirty={s.dirty} problems={s.problems} message={s.message} onSave={() => void s.save()}>
      {settings.products.map((p, i) => (
        <section key={i} className="ops-panel" aria-label={p.name || "New product"}>
          <header className="ops-subhead">
            <h2>{p.name || "New product"}</h2>
            <div className="ops-head-actions">
              <label className="ops-check"><input type="checkbox" checked={p.available} onChange={(e) => setProduct(i, { available: e.target.checked })} /> Available to book</label>
              <button type="button" className="ops-link-danger" onClick={() => s.update({ ...settings, products: settings.products.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          </header>
          <div className="ops-grid-3">
            <label className="ops-field"><span>Name (shown to customers)</span><input className="ops-input" value={p.name} maxLength={60} onChange={(e) => setProduct(i, { name: e.target.value })} /></label>
            <label className="ops-field"><span>Base price (₹)</span><input className="ops-input" inputMode="numeric" value={p.priceInr || ""} onChange={(e) => setProduct(i, { priceInr: rupees(e.target.value) })} /></label>
            <label className="ops-field"><span>Visit</span>
              <select className="ops-input" value={p.siteVisit ? "yes" : "no"} onChange={(e) => setProduct(i, { siteVisit: e.target.value === "yes" })}>
                <option value="yes">An inspector visits the property</option>
                <option value="no">Remote review, no visit</option>
              </select>
            </label>
          </div>
          <label className="ops-field"><span>Description</span><input className="ops-input" value={p.description} maxLength={400} onChange={(e) => setProduct(i, { description: e.target.value })} /></label>
          <h3>Price by city</h3>
          <p className="ops-muted">Where a city has its own price it replaces the base price there (for example, higher travel costs).</p>
          {p.cityPrices.length > 0 && (
            <TableScroll label="Prices"><table className="ops-table">
              <thead><tr><th>City</th><th>Price (₹)</th><th /></tr></thead>
              <tbody>
                {p.cityPrices.map((c, k) => (
                  <tr key={k}>
                    <td><input className="ops-input" aria-label="City" value={c.city} maxLength={60} onChange={(e) => setProduct(i, { cityPrices: p.cityPrices.map((x, m) => (m === k ? { ...x, city: e.target.value } : x)) })} /></td>
                    <td><input className="ops-input" aria-label={`Price in ${c.city || "this city"}`} inputMode="numeric" value={c.priceInr || ""} onChange={(e) => setProduct(i, { cityPrices: p.cityPrices.map((x, m) => (m === k ? { ...x, priceInr: rupees(e.target.value) } : x)) })} /></td>
                    <td><button type="button" className="ops-link-danger" onClick={() => setProduct(i, { cityPrices: p.cityPrices.filter((_, m) => m !== k) })}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table></TableScroll>
          )}
          <button type="button" className="ops-button ops-button--ghost ops-button--small" onClick={() => setProduct(i, { cityPrices: [...p.cityPrices, { city: settings.cities.find((c) => !p.cityPrices.some((x) => x.city === c)) ?? "", priceInr: p.priceInr }] })}>+ Add a city price</button>
        </section>
      ))}
      <div>
        <button type="button" className="ops-button ops-button--ghost" onClick={() => s.update({ ...settings, products: [...settings.products, NEW_PRODUCT] })}>+ Add a product</button>
        <p className="ops-muted">A new product starts unavailable, so you can finish it before customers see it.</p>
      </div>

      <section className="ops-panel">
        <h2>Check a price</h2>
        <p className="ops-muted">What a customer would pay, with the offers below and the changes on this page (before saving). Limits on uses are not counted here.</p>
        <div className="ops-grid-3">
          <label className="ops-field"><span>Product</span>
            <select className="ops-input" value={check.product} onChange={(e) => setCheck({ ...check, product: e.target.value })}>
              <option value="">Choose…</option>
              {settings.products.filter((p) => p.name.trim()).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
          </label>
          <label className="ops-field"><span>City</span><input className="ops-input" value={check.city} onChange={(e) => setCheck({ ...check, city: e.target.value })} /></label>
          <label className="ops-field"><span>Coupon (optional)</span><input className="ops-input" value={check.coupon} onChange={(e) => setCheck({ ...check, coupon: e.target.value })} /></label>
        </div>
        {checked && ("problem" in checked ? <p className="ops-muted">{checked.problem}</p> : (
          <p className="ops-muted" role="status">
            List {inr(checked.listPriceInr)}{checked.discountInr > 0 && <> − {inr(checked.discountInr)} ({checked.offer?.label})</>} = <strong>{inr(checked.priceInr)}</strong>
            {checked.couponProblem && <> · {checked.couponProblem}</>}
          </p>
        ))}
      </section>
    </AdminFrame>
  );
}
