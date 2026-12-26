"use client";

import Link from "next/link";
import { useState } from "react";
import { currentPrice, PRODUCT_STATUSES, productStatusLabel, RIGHTS, type Product, type ProductStatus } from "@pi/domain/catalog";
import { ITEM_TYPES } from "@pi/domain/design";
import { todayInIndia } from "@pi/domain/format";
import { useApi, usingApi } from "@/lib/api/use-api";
import NeedsApi from "@/components/shell/needs-api";
import { TableScroll } from "@/components/shell/table-scroll";

export type ProductRow = Product & { version: number; missing: string[] };
export const pillFor: Record<ProductStatus, string> = { DRAFT: "ops-pill", REVIEW: "ops-pill ops-pill--warn", PUBLISHED: "ops-pill ops-pill--ok", RETIRED: "ops-pill" };
export const today = () => todayInIndia();

/** Furniture for the Design Studio (studio-3d-plan phase 3): what there is, and what stops each entry from being shown. */
export default function CatalogueList() {
  const [status, setStatus] = useState<ProductStatus | "">("");
  const { data, error } = useApi<{ products: ProductRow[] }>("/v1/admin/design-products");
  if (!usingApi) return <NeedsApi title="Furniture catalogue" />;
  const rows = (data?.products ?? []).filter((p) => !status || p.status === status);
  return (
    <main className="ops-page">
      <header className="ops-head">
        <div><p className="ops-kicker">DESIGN STUDIO</p><h1>Furniture catalogue</h1></div>
        <Link href="/catalogue/new" className="ops-button">Add a product</Link>
      </header>
      <p className="ops-muted">Customers see a product only after it is checked and published. Use free or owned models: CC0, CC BY with credit, our own work, or a brand&apos;s written permission. Do not copy photos, names or models from shopping sites.</p>
      <div className="ops-filters">
        <label className="ops-field"><span>Show</span>
          <select className="ops-input" value={status} onChange={(e) => setStatus(e.target.value as ProductStatus | "")}>
            <option value="">All</option>
            {PRODUCT_STATUSES.map((s) => <option key={s} value={s}>{productStatusLabel[s]}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="ops-message ops-message--bad" role="alert">{error}</p>}
      <TableScroll label="Furniture catalogue"><table className="ops-table">
        <thead><tr><th>Product</th><th>Size (mm)</th><th>Right to show it</th><th>Price</th><th>Status</th></tr></thead>
        <tbody>
          {data && rows.length === 0 && <tr><td colSpan={5} className="ops-muted">{status ? "No products here." : "No products yet. Add the first one."}</td></tr>}
          {rows.map((p) => {
            const price = currentPrice(p, p.prices.find((x) => x.city)?.city ?? null, today());
            return (
              <tr key={p.id}>
                <td><Link href={`/catalogue/${p.id}`} className="ops-card-id">{p.name}</Link><br /><span className="ops-muted">{ITEM_TYPES[p.type].name}{p.brand ? ` · ${p.brand}` : ""}</span></td>
                <td>{p.width} × {p.depth} × {p.height}</td>
                <td>{RIGHTS[p.rights.basis].label}</td>
                <td>{price ? `₹${price.amountInr.toLocaleString("en-IN")}${price.city ? `, ${price.city}` : ""}` : p.prices.length ? "Too old: check again" : "None"}</td>
                <td><span className={pillFor[p.status]}>{productStatusLabel[p.status]}</span>{p.missing.length > 0 && p.status !== "RETIRED" && <><br /><span className="ops-muted">{p.missing.length} thing{p.missing.length === 1 ? "" : "s"} missing</span></>}</td>
              </tr>
            );
          })}
        </tbody>
      </table></TableScroll>
    </main>
  );
}
