"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import { PRICE_DAYS, PRODUCT_TYPES, productProblems, productStatusLabel, publishProblems, RIGHTS, RIGHTS_KEYS, type ProductInput, type ProductMove, type ProductPrice, type ProductType, type RightsBasis } from "@pi/domain/catalog";
import { ITEM_TYPES } from "@pi/domain/design";
import { formatDate } from "@pi/domain/format";
import { api, ApiError } from "@/lib/api/client";
import { usingApi } from "@/lib/api/use-api";
import { useStaffRole } from "@/lib/auth/roles";
import NeedsApi from "@/components/shell/needs-api";
import { pillFor, today, type ProductRow } from "./catalogue-list";

// Reads and shows 3D files: loaded only on this page, after the entry itself.
const ProductModelPanel = lazy(() => import("./product-model"));
const errorText = (e: unknown) => (e instanceof ApiError ? [e.message, ...e.problems].filter((v, i, a) => a.indexOf(v) === i).join(" ") : "Something went wrong.");
const blank = (): ProductInput => ({
  name: "", type: "SOFA", brand: null, width: ITEM_TYPES.SOFA.width, depth: ITEM_TYPES.SOFA.depth, height: ITEM_TYPES.SOFA.height, sizeSource: "", description: "",
  variants: [{ id: "v1", name: "Grey", colour: "#8E9AA6" }], prices: [], seller: null,
  rights: { basis: "CC0", author: "", sourceUrl: null, proof: "", checkedOn: today(), endsOn: null },
});
const inputOf = (p: ProductRow): ProductInput => ({ name: p.name, type: p.type, brand: p.brand, width: p.width, depth: p.depth, height: p.height, sizeSource: p.sizeSource, description: p.description, variants: p.variants, prices: p.prices, seller: p.seller, rights: p.rights });

/** One catalogue entry: write it, see what is missing, send it to be checked, publish or retire it. Every step is in the audit log. */
export default function ProductRecord({ productId }: { productId: string | null }) {
  const router = useRouter(), { can } = useStaffRole();
  const [row, setRow] = useState<ProductRow | null>(null), [form, setForm] = useState<ProductInput>(blank), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false), [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null), [loaded, setLoaded] = useState(productId === null);

  const show = useCallback((p: ProductRow) => { setRow(p); setForm(inputOf(p)); setNote(""); setLoaded(true); }, []);
  useEffect(() => {
    if (!usingApi || !productId) return;
    let live = true;
    api<{ products: ProductRow[] }>("/v1/admin/design-products").then(({ data }) => {
      if (!live) return;
      const p = data.products.find((x) => x.id === productId);
      if (p) show(p); else setMessage({ tone: "bad", text: "This product was not found." });
    }, (e: unknown) => live && setMessage({ tone: "bad", text: errorText(e) }));
    return () => { live = false; };
  }, [productId, show]);
  if (!usingApi) return <NeedsApi title="Furniture catalogue" />;

  const set = (part: Partial<ProductInput>) => setForm((f) => ({ ...f, ...part }));
  const right = (part: Partial<ProductInput["rights"]>) => setForm((f) => ({ ...f, rights: { ...f.rights, ...part } }));
  const priceAt = (n: number, part: Partial<ProductPrice>) => set({ prices: form.prices.map((p, i) => (i === n ? { ...p, ...part } : p)) });
  const problems = productProblems(form, today()), missing = publishProblems({ ...form, model: row?.model }, today()).filter((m) => !problems.includes(m));
  const changed = !row || JSON.stringify(inputOf(row)) !== JSON.stringify(form), locked = row?.status === "RETIRED", basis = RIGHTS[form.rights.basis];

  async function run(f: () => Promise<string>) {
    setBusy(true); setMessage(null);
    try { setMessage({ tone: "ok", text: await f() }); } catch (e) { setMessage({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); }
  }
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (!row) {
        const { data } = await api<ProductRow>("/v1/admin/design-products", { method: "POST", body: form });
        router.replace(`/catalogue/${data.id}`);
        return "Saved as a draft.";
      }
      const { data } = await api<ProductRow>(`/v1/admin/design-products/${row.id}`, { method: "PUT", body: form, headers: { "if-match": `"${row.version}"` } }), was = row.status;
      show(data);
      return data.status !== was ? "Saved. It must be checked again before customers see it." : "Saved.";
    });
  };
  const move = (m: ProductMove, done: string) => void run(async () => {
    show((await api<ProductRow>(`/v1/admin/design-products/${row!.id}/status`, { method: "POST", body: { move: m, ...(note.trim() ? { note } : {}) }, headers: { "if-match": `"${row!.version}"` } })).data);
    return done;
  });
  const publisher = can("catalog.publish");

  return (
    <main className="ops-page">
      <Link href="/catalogue" className="ops-back">← Furniture catalogue</Link>
      <header className="ops-head">
        <div><p className="ops-kicker">DESIGN STUDIO</p><h1>{row?.name ?? "Add a product"}</h1></div>
        {row && <span className={pillFor[row.status]}>{productStatusLabel[row.status]}</span>}
      </header>
      {message && <p className={`ops-message ops-message--${message.tone}`} role="status">{message.text}</p>}
      {!loaded && !message && <p className="ops-muted">Loading…</p>}
      {loaded && (
        <>
          {row && (
            <section className="ops-panel">
              <h2>{row.status === "PUBLISHED" ? "Customers can see this product" : row.status === "REVIEW" ? "Waiting to be checked" : row.status === "RETIRED" ? "Retired: customers cannot choose it" : "Not visible to customers"}</h2>
              <p className="ops-muted">Last changed by {row.updatedBy}, {formatDate(row.updatedAt)}.{row.publishedAt ? ` Published by ${row.publishedBy}, ${formatDate(row.publishedAt)}.` : ""}{row.note ? ` Note: ${row.note}` : ""}</p>
              {row.status === "REVIEW" && <p>Before you publish, open the source page and the proof yourself, and compare the sizes with their source.</p>}
              {changed && <p className="ops-muted">Save your changes first.</p>}
              {publisher && ["REVIEW", "DRAFT", "PUBLISHED"].includes(row.status) && <label className="ops-field"><span>Reason (needed to send back or retire)</span><input className="ops-input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>}
              <div className="ops-actions">
                {row.status === "DRAFT" && <button type="button" className="ops-button" disabled={busy || changed || row.missing.length > 0} onClick={() => move("SUBMIT", "Sent to be checked.")}>Send to be checked</button>}
                {row.status === "REVIEW" && publisher && <button type="button" className="ops-button" disabled={busy || changed || row.missing.length > 0} onClick={() => move("PUBLISH", "Published.")}>Publish</button>}
                {row.status === "REVIEW" && publisher && <button type="button" className="ops-button ops-button--ghost" disabled={busy || changed} onClick={() => move("RETURN", "Sent back.")}>Send back</button>}
                {row.status !== "RETIRED" && publisher && <button type="button" className="ops-button ops-button--ghost" disabled={busy || changed} onClick={() => move("RETIRE", "Retired.")}>Retire</button>}
                {row.status === "RETIRED" && <button type="button" className="ops-button" disabled={busy} onClick={() => move("REOPEN", "Reopened as a draft.")}>Reopen as a draft</button>}
              </div>
            </section>
          )}

          {row && !locked && <Suspense fallback={<p className="ops-muted">Loading…</p>}><ProductModelPanel key={`${row.id}-${row.version}`} row={row} unsaved={changed} canEdit={can("catalog.manage")} onSaved={(p, text) => { show(p); setMessage({ tone: "ok", text }); }} /></Suspense>}

          <form onSubmit={save}>
            <fieldset className="ops-panel" disabled={locked || busy} style={{ minWidth: 0 }}>
              <h2>The product</h2>
              <div className="ops-grid-3">
                <label className="ops-field"><span>Name</span><input className="ops-input" value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} /></label>
                <label className="ops-field"><span>Kind</span><select className="ops-input" value={form.type} onChange={(e) => { const type = e.target.value as ProductType, s = ITEM_TYPES[type]; set({ type, ...(row ? {} : { width: s.width, depth: s.depth, height: s.height }) }); }}>{PRODUCT_TYPES.map((t) => <option key={t} value={t}>{ITEM_TYPES[t].name}</option>)}</select></label>
                <label className="ops-field"><span>Brand (empty if unbranded)</span><input className="ops-input" value={form.brand ?? ""} maxLength={80} onChange={(e) => set({ brand: e.target.value || null })} /></label>
                {(["width", "depth", "height"] as const).map((k) => <label key={k} className="ops-field"><span>{k.charAt(0).toUpperCase() + k.slice(1)} (mm)</span><input className="ops-input" type="number" min={10} max={8000} value={form[k] || ""} onChange={(e) => set({ [k]: Number(e.target.value) })} /></label>)}
              </div>
              <label className="ops-field"><span>Where the sizes come from (e.g. “Brand size chart, Nov 2026”)</span><input className="ops-input" value={form.sizeSource} maxLength={200} onChange={(e) => set({ sizeSource: e.target.value })} /></label>
              <label className="ops-field"><span>Description, in your own words</span><textarea className="ops-input" rows={2} value={form.description} maxLength={600} onChange={(e) => set({ description: e.target.value })} /></label>

              <h2>Colours and fabrics</h2>
              {form.variants.map((v, n) => (
                <div key={v.id} className="ops-grid-3">
                  <label className="ops-field"><span>Name</span><input className="ops-input" value={v.name} maxLength={60} onChange={(e) => set({ variants: form.variants.map((x, i) => (i === n ? { ...x, name: e.target.value } : x)) })} /></label>
                  <label className="ops-field"><span>Colour to draw</span><input className="ops-input" type="color" value={v.colour} onChange={(e) => set({ variants: form.variants.map((x, i) => (i === n ? { ...x, colour: e.target.value.toUpperCase() } : x)) })} /></label>
                  <div className="ops-actions"><button type="button" className="ops-button ops-button--ghost ops-button--small" aria-label={`Remove colour ${v.name || n + 1}`} onClick={() => set({ variants: form.variants.filter((_, i) => i !== n) })}>Remove</button></div>
                </div>
              ))}
              <button type="button" className="ops-button ops-button--ghost ops-button--small" onClick={() => { let n = form.variants.length + 1; while (form.variants.some((v) => v.id === `v${n}`)) n++; set({ variants: [...form.variants, { id: `v${n}`, name: "", colour: "#D8CDBB" }] }); }}>Add a colour</button>
            </fieldset>

            <fieldset className="ops-panel" disabled={locked || busy} style={{ minWidth: 0 }}>
              <h2>The right to show it</h2>
              <p className="ops-muted">A model&apos;s licence does not cover the brand: a brand&apos;s name needs that brand&apos;s written permission. Paid “royalty-free” licences are not accepted for now.</p>
              <div className="ops-grid-3">
                <label className="ops-field"><span>Right</span><select className="ops-input" value={form.rights.basis} onChange={(e) => right({ basis: e.target.value as RightsBasis })}>{RIGHTS_KEYS.map((k) => <option key={k} value={k}>{RIGHTS[k].label}</option>)}</select></label>
                <label className="ops-field"><span>{form.rights.basis === "BRAND_PERMISSION" ? "Who gave the permission" : "Who made the model"}</span><input className="ops-input" value={form.rights.author} maxLength={120} onChange={(e) => right({ author: e.target.value })} /></label>
                <label className="ops-field"><span>Checked on</span><input className="ops-input" type="date" max={today()} value={form.rights.checkedOn} onChange={(e) => right({ checkedOn: e.target.value })} /></label>
              </div>
              <label className="ops-field"><span>Page it came from{basis.link ? "" : " (optional)"}</span><input className="ops-input" type="url" placeholder="https://…" value={form.rights.sourceUrl ?? ""} maxLength={500} onChange={(e) => right({ sourceUrl: e.target.value || null })} /></label>
              <label className="ops-field"><span>Where the proof is kept (saved licence page, signed letter). Staff only</span><input className="ops-input" value={form.rights.proof} maxLength={300} onChange={(e) => right({ proof: e.target.value })} /></label>
              {form.rights.basis === "BRAND_PERMISSION" && <label className="ops-field"><span>Permission ends on (empty: no end)</span><input className="ops-input" type="date" value={form.rights.endsOn ?? ""} onChange={(e) => right({ endsOn: e.target.value || null })} /></label>}
            </fieldset>

            <fieldset className="ops-panel" disabled={locked || busy} style={{ minWidth: 0 }}>
              <h2>Prices and seller (optional)</h2>
              <p className="ops-muted">A price is what you were told on a day, never a quote. Customers stop seeing it after {PRICE_DAYS} days, until you check it again. New prices and sellers go live without another check.</p>
              {form.prices.map((p, n) => (
                <div key={n} className="ops-grid-3">
                  <label className="ops-field"><span>Price (₹)</span><input className="ops-input" type="number" min={1} value={p.amountInr || ""} onChange={(e) => priceAt(n, { amountInr: Number(e.target.value) })} /></label>
                  <label className="ops-field"><span>City (empty: everywhere)</span><input className="ops-input" value={p.city ?? ""} maxLength={60} onChange={(e) => priceAt(n, { city: e.target.value || null })} /></label>
                  <label className="ops-field"><span>Checked on</span><input className="ops-input" type="date" max={today()} value={p.checkedOn} onChange={(e) => priceAt(n, { checkedOn: e.target.value })} /></label>
                  <label className="ops-field"><span>Who told you</span><input className="ops-input" value={p.source} maxLength={200} onChange={(e) => priceAt(n, { source: e.target.value })} /></label>
                  <div className="ops-actions"><button type="button" className="ops-button ops-button--ghost ops-button--small" aria-label={`Remove price ${n + 1}`} onClick={() => set({ prices: form.prices.filter((_, i) => i !== n) })}>Remove</button></div>
                </div>
              ))}
              <button type="button" className="ops-button ops-button--ghost ops-button--small" onClick={() => set({ prices: [...form.prices, { amountInr: 0, city: null, source: "", checkedOn: today() }] })}>Add a price</button>
              <div className="ops-grid-3">
                <label className="ops-field"><span>Seller</span><input className="ops-input" value={form.seller?.name ?? ""} maxLength={120} onChange={(e) => set({ seller: e.target.value || form.seller?.url ? { name: e.target.value, url: form.seller?.url ?? null } : null })} /></label>
                <label className="ops-field"><span>Seller&apos;s page</span><input className="ops-input" type="url" placeholder="https://…" value={form.seller?.url ?? ""} maxLength={500} onChange={(e) => set({ seller: e.target.value || form.seller?.name ? { name: form.seller?.name ?? "", url: e.target.value || null } : null })} /></label>
              </div>
            </fieldset>

            {!locked && (
              <section className="ops-panel">
                {problems.length > 0 && <><h2>Fix before saving</h2><ul className="ops-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul></>}
                {missing.length > 0 && <><h2>Still needed before it can be published</h2><ul>{missing.map((p) => <li key={p}>{p}</li>)}</ul></>}
                {!problems.length && !missing.length && <p>Everything needed is here.</p>}
                <div className="ops-actions"><button type="submit" className="ops-button" disabled={busy || problems.length > 0 || !changed}>{row ? "Save" : "Save as a draft"}</button></div>
              </section>
            )}
          </form>
        </>
      )}
    </main>
  );
}
