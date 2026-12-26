import { test } from "node:test";
import assert from "node:assert/strict";
import { colourGap, currentPrice, editProduct, isShown, moveProduct, productProblems, publishProblems, RIGHTS_KEYS, searchProducts, shownProduct, type Product, type ProductInput } from "../src/catalog.ts";
import { can } from "../src/access.ts";

const TODAY = "2026-12-23", by = { name: "Asha", at: "2026-12-23T10:00:00Z" };
/** Synthetic entries, for tests only. */
const entry = (set: Partial<ProductInput> = {}): ProductInput => ({
  name: "Test sofa", type: "SOFA", brand: null, width: 2000, depth: 900, height: 800, sizeSource: "Measured in a test", description: "Three seats",
  variants: [{ id: "grey", name: "Grey", colour: "#8A8D91" }], prices: [], seller: null,
  rights: { basis: "CC0", author: "Test maker", sourceUrl: "https://example.com/sofa", proof: "Saved page, test folder", checkedOn: "2026-12-20", endsOn: null }, ...set,
});
const product = (id: string, set: Partial<Product> = {}): Product => ({ ...entry(), id, status: "PUBLISHED", createdAt: by.at, createdBy: "Asha", updatedAt: by.at, updatedBy: "Asha", publishedAt: by.at, publishedBy: "Asha", note: null, ...set });
const rights = (set: Partial<ProductInput["rights"]>) => ({ ...entry().rights, ...set });
const price = (amountInr: number, checkedOn: string, city: string | null = null) => ({ amountInr, city, source: "Told by a test shop", checkedOn });

test("a complete entry has no problems; each missing thing is named", () => {
  assert.deepEqual(publishProblems(entry(), TODAY), []);
  const bad = (set: Partial<ProductInput>, re: RegExp) => assert.ok(productProblems(entry(set), TODAY).some((p) => re.test(p)), String(re));
  bad({ name: " " }, /name/); bad({ width: 0 }, /width/); bad({ height: 9000 }, /height/); bad({ depth: 90.5 }, /depth/);
  bad({ variants: [] }, /colour/); bad({ variants: [{ id: "a", name: "Red", colour: "red" }] }, /colour to draw/);
  bad({ variants: [{ id: "a", name: "Red", colour: "#AA0000" }, { id: "b", name: "red ", colour: "#BB0000" }] }, /same name/);
  bad({ prices: [price(0, TODAY)] }, /whole rupees/); bad({ prices: [price(500, "2027-01-01")] }, /not later than today/); bad({ prices: [price(500, "2026-02-31")] }, /day it was checked/);
  bad({ seller: { name: "Shop", url: "javascript:alert(1)" } }, /web address/); bad({ rights: rights({ sourceUrl: "example" }) }, /web address/);
});

test("nothing is published without real sizes, a free or owned right, and proof", () => {
  const stops = (set: Partial<ProductInput>, re: RegExp) => assert.ok(publishProblems(entry(set), TODAY).some((p) => re.test(p)), String(re));
  stops({ sizeSource: "" }, /sizes come from/); stops({ rights: rights({ proof: "" }) }, /proof/); stops({ rights: rights({ sourceUrl: null }) }, /page the model came from/);
  stops({ rights: rights({ author: "" }) }, /who made/); stops({ rights: rights({ checkedOn: "" }) }, /licence was checked/);
  stops({ rights: rights({ basis: "ROYALTY_FREE" as "CC0" }) }, /Paid licences are not accepted/);
  stops({ rights: rights({ basis: "BRAND_PERMISSION", endsOn: "2026-12-01" }) }, /has ended/);
  assert.deepEqual([...RIGHTS_KEYS].sort(), ["BRAND_PERMISSION", "CC0", "CC_BY", "OWN_WORK"]);
});

test("a brand's name needs the brand's permission, whatever the model's licence says", () => {
  for (const basis of ["CC0", "CC_BY", "OWN_WORK"] as const) assert.ok(publishProblems(entry({ brand: "Test brand", rights: rights({ basis }) }), TODAY).some((p) => /brand/.test(p)), basis);
  assert.deepEqual(publishProblems(entry({ brand: "Test brand", rights: rights({ basis: "BRAND_PERMISSION", sourceUrl: null }) }), TODAY), []);
});

test("draft, checked, published, retired: only in order, and with a reason where one is needed", () => {
  const draft = product("P", { status: "DRAFT", publishedAt: null, publishedBy: null });
  const go = (p: Product, move: Parameters<typeof moveProduct>[1], note?: string) => { const r = moveProduct(p, move, { ...by, note }); return "product" in r ? r.product : r.problems; };
  const review = go(draft, "SUBMIT") as Product, live = go(review, "PUBLISH") as Product;
  assert.deepEqual([review.status, live.status, live.publishedBy], ["REVIEW", "PUBLISHED", "Asha"]);
  assert.ok(Array.isArray(go(draft, "PUBLISH")), "never straight from a draft");
  assert.ok(Array.isArray(go({ ...draft, sizeSource: "" }, "SUBMIT")));
  assert.deepEqual(go(live, "RETIRE"), ["Say why, in a few words."]);
  const gone = go(live, "RETIRE", "No longer made") as Product;
  assert.deepEqual([gone.status, gone.note, isShown(gone, TODAY), (go(gone, "REOPEN") as Product).status], ["RETIRED", "No longer made", false, "DRAFT"]);
});

test("a published product stays live for a new price; anything checked is checked again", () => {
  const p = product("P"), input = entry();
  assert.equal(editProduct(p, { ...input, prices: [price(40_000, TODAY)], seller: { name: "Test shop", url: null } }, by).status, "PUBLISHED");
  for (const set of [{ width: 2100 }, { name: "Other" }, { rights: rights({ basis: "CC_BY" }) }, { variants: [] }] as Partial<ProductInput>[]) assert.equal(editProduct(p, { ...input, ...set }, by).status, "REVIEW", JSON.stringify(set));
  assert.equal(editProduct({ ...p, status: "DRAFT" }, { ...input, width: 2100 }, by).status, "DRAFT");
});

test("a published product stays live for a new price when PostgreSQL gave its fields back in another order", () => {
  const turned = (v: unknown): unknown => Array.isArray(v) ? v.map(turned) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turned(x)])) : v;
  const stored = turned(product("P")) as Product;
  assert.equal(editProduct(stored, { ...entry(), prices: [price(40_000, TODAY)] }, by).status, "PUBLISHED");
  assert.equal(editProduct(stored, { ...entry(), rights: rights({ basis: "CC_BY" }) }, by).status, "REVIEW");
});

test("prices: the city's own first, the newest, and none older than 90 days", () => {
  const p = { prices: [price(50_000, "2026-12-01"), price(45_000, "2026-12-10", "Indore"), price(44_000, "2026-11-10", "Indore"), price(30_000, "2026-09-01", "Pune")] };
  assert.equal(currentPrice(p, "indore", TODAY)!.amountInr, 45_000);
  assert.equal(currentPrice(p, "Pune", TODAY)!.amountInr, 50_000, "Pune's own is too old");
  assert.equal(currentPrice(p, null, TODAY)!.amountInr, 50_000);
  assert.equal(currentPrice({ prices: [price(1, "2026-09-24")] }, null, TODAY)?.amountInr, 1);
  assert.equal(currentPrice({ prices: [price(1, "2026-09-23")] }, null, TODAY), null);
});

test("search: what fits, in the colour, under the price; the best use of the space first, nothing promoted", () => {
  const all = [
    product("A", { width: 1800, prices: [price(30_000, TODAY)] }), product("B", { width: 2200, prices: [price(60_000, TODAY)] }), product("C", { width: 2600 }), product("D", { width: 2200, prices: [price(50_000, TODAY)], variants: [{ id: "b", name: "Blue", colour: "#4C6E94" }] }),
    product("E", { type: "CHAIR", width: 450, depth: 500 }), product("F", { status: "REVIEW" }), product("G", { rights: rights({ basis: "BRAND_PERMISSION", endsOn: "2026-12-22" }) }),
  ];
  const ids = (q: Parameters<typeof searchProducts>[1]) => searchProducts(all, q, TODAY).map((p) => p.id);
  assert.deepEqual(ids({ type: "SOFA", maxWidth: 2300 }), ["D", "B", "A"]);
  assert.deepEqual(ids({ type: "SOFA", maxPriceInr: 55_000 }), ["A", "D"], "C has no price, so nobody can say it is under the limit");
  assert.deepEqual(ids({ colour: "#4C6E94" }), ["D"]);
  assert.deepEqual(ids({ words: "blue sofa" }), ["D"]);
  assert.ok(!ids({}).includes("F") && !ids({}).includes("G"));
  assert.ok(colourGap("#FFFFFF", "#000000") > 0.99 && colourGap("#123456", "#123456") === 0);
});

test("customers never see proof, staff names or notes; CC BY shows its credit", () => {
  const shown = JSON.stringify(shownProduct(product("P", { note: "secret note", rights: rights({ basis: "CC_BY", proof: "secret proof" }) }), null, TODAY));
  assert.ok(!/secret|Asha/.test(shown));
  assert.match(shown, /3D model by Test maker \(CC BY\), https:\/\/example.com\/sofa/);
  assert.equal(shownProduct(product("P"), null, TODAY).credit, null);
});

test("who may do what: vendor managers write entries, only platform admins publish", () => {
  assert.deepEqual([can(["vendor_manager"], "catalog.manage"), can(["vendor_manager"], "catalog.publish"), can(["platform_admin"], "catalog.publish"), can(["operations"], "catalog.manage"), can(["customer"], "catalog.manage")], [true, false, true, false, false]);
});
