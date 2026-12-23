import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { can } from "../../domain/access.ts";
import { editProduct, moveProduct, PRODUCT_LIMITS, PRODUCT_MOVES, PRODUCT_STATUSES, PRODUCT_TYPES, productMove, productProblems, publishProblems, RIGHTS_KEYS, searchProducts, type Product, type ProductInput, type ProductMove, type ProductSearch } from "../../domain/catalog.ts";
import { param, parse, requirePermission, requireRole, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import { findEvery, type AggregateStore, type Stored } from "../../platform/store.ts";

const text = (max: number) => z.string().trim().max(max);
const inputSchema = z.object({
  name: text(120), type: z.enum(PRODUCT_TYPES as [string, ...string[]]), brand: text(80).nullable().transform((b) => b || null),
  width: z.number(), depth: z.number(), height: z.number(), sizeSource: text(200), description: text(600),
  variants: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/), name: text(60), colour: z.string().max(7) })).max(PRODUCT_LIMITS.variants),
  prices: z.array(z.object({ amountInr: z.number(), city: text(60).nullable().transform((c) => c || null), source: text(200), checkedOn: text(10) })).max(PRODUCT_LIMITS.prices),
  seller: z.object({ name: text(120), url: text(500).nullable() }).nullable(),
  rights: z.object({ basis: z.enum(RIGHTS_KEYS as [string, ...string[]]), author: text(120), sourceUrl: text(500).nullable(), proof: text(300), checkedOn: text(10), endsOn: text(10).nullable() }),
});
const moveSchema = z.object({ move: z.enum(PRODUCT_MOVES as [string, ...string[]]), note: text(300).optional() });
const mm = z.coerce.number().int().positive().max(8000).optional();
const searchSchema = z.object({ type: z.enum(PRODUCT_TYPES as [string, ...string[]]).optional(), maxWidth: mm, maxDepth: mm, maxHeight: mm, colour: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(), maxPriceInr: z.coerce.number().int().positive().max(100_000_000).optional(), city: text(60).optional(), words: text(120).optional() });
const statusSchema = z.object({ status: z.enum(PRODUCT_STATUSES).optional() });
const MOST_SHOWN = 24;

/**
 * Product catalogue (studio-3d-plan phase 3). Staff write entries, others check and publish them; every change is in the
 * audit log and nothing is deleted. Customers of the Design Studio find published products by size, colour and price;
 * while the Studio is off, that route answers 404.
 */
export function catalogRouter(deps: { products: AggregateStore<Product>; studio: boolean; now?: () => Date }) {
  const router = Router(), now = deps.now ?? (() => new Date());
  const today = () => now().toISOString().slice(0, 10);
  const view = (s: Stored<Product>) => ({ ...s.data, version: s.version, missing: publishProblems(s.data, today()) });
  const refuse = (problems: string[]) => { throw new ProblemError(422, "invalid-product", "The product is not complete", problems.join(" "), problems.map((message) => ({ field: "product", code: "invalid", message }))); };
  const read = (body: unknown): ProductInput => {
    const input = parse(inputSchema, body) as ProductInput, problems = productProblems(input, today());
    if (problems.length) refuse(problems);
    return input;
  };
  const current = async (id: string, ifMatch: string | undefined) => {
    const found = await deps.products.get(id);
    if (!found) throw notFound(`Product ${id}`);
    const version = Number(/^"?(\d+)"?$/.exec(ifMatch ?? "")?.[1] ?? NaN);
    if (!Number.isInteger(version)) throw new ProblemError(428, "if-match-required", "If-Match header is required");
    if (version !== found.version) throw new ProblemError(412, "stale", "Someone else changed this product", "Reload and try again.");
    return found;
  };

  router.get("/v1/admin/design-products", requirePermission("catalog.manage", "catalog.publish"), async (req, res) => {
    const { status } = parse(statusSchema, req.query);
    const all = status ? await findEvery(deps.products, { status }) : await deps.products.list();
    res.json({ products: all.map(view).sort((a, b) => a.name.localeCompare(b.name)) });
  });

  router.post("/v1/admin/design-products", requirePermission("catalog.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor, input = read(req.body), id = `PRD-${randomUUID().slice(0, 8).toUpperCase()}`, at = now().toISOString();
    const saved = await deps.products.save(id, { ...input, id, status: "DRAFT", createdAt: at, createdBy: actor.name, updatedAt: at, updatedBy: actor.name, publishedAt: null, publishedBy: null, note: null }, 0, [newEvent("ProductAdded", "catalog", id, { type: input.type }, res.locals.correlationId)]);
    auditDetail(res, { action: "Product added to the catalogue", entityType: "product", entityId: id, after: { name: input.name, type: input.type, rights: input.rights.basis } });
    res.status(201).setHeader("etag", `"${saved.version}"`).json(view(saved));
  });

  router.put("/v1/admin/design-products/:productId", requirePermission("catalog.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor, id = param(req, "productId"), was = await current(id, req.header("if-match"));
    if (was.data.status === "RETIRED") throw new ProblemError(409, "retired", "This product is retired", "Reopen it before you change it.");
    const next = editProduct(was.data, read(req.body), { name: actor.name, at: now().toISOString() });
    // A published product goes back to be checked, except for prices and the seller; those must keep it publishable.
    if (next.status === "PUBLISHED") { const missing = publishProblems(next, today()); if (missing.length) refuse(missing); }
    const saved = await deps.products.save(id, next, was.version, [newEvent("ProductChanged", "catalog", id, { status: next.status }, res.locals.correlationId)]);
    const facts = (p: Product) => ({ name: p.name, brand: p.brand, size: `${p.width}x${p.depth}x${p.height}`, prices: p.prices.length, rights: p.rights.basis, status: p.status });
    auditDetail(res, { action: next.status !== was.data.status ? "Product changed: to be checked again" : "Product changed", entityType: "product", entityId: id, before: facts(was.data), after: facts(next) });
    res.setHeader("etag", `"${saved.version}"`).json(view(saved));
  });

  router.post("/v1/admin/design-products/:productId/status", requirePermission("catalog.manage", "catalog.publish"), async (req, res) => {
    const actor = res.locals.actor as Actor, id = param(req, "productId"), body = parse(moveSchema, req.body), move = body.move as ProductMove;
    if (!can(actor.roles, productMove(move).needs)) throw new ProblemError(403, "forbidden", "You do not have permission for this");
    const was = await current(id, req.header("if-match")), moved = moveProduct(was.data, move, { name: actor.name, at: now().toISOString(), note: body.note });
    if ("problems" in moved) return refuse(moved.problems);
    const saved = await deps.products.save(id, moved.product, was.version, [newEvent(move === "PUBLISH" ? "ProductPublished" : move === "RETIRE" ? "ProductRetired" : "ProductChanged", "catalog", id, { status: moved.product.status }, res.locals.correlationId)]);
    auditDetail(res, { action: { SUBMIT: "Product sent to be checked", PUBLISH: "Product published", RETURN: "Product sent back", RETIRE: "Product retired", REOPEN: "Product reopened" }[move], entityType: "product", entityId: id, before: { status: was.data.status }, after: { status: moved.product.status, note: moved.product.note } });
    res.setHeader("etag", `"${saved.version}"`).json(view(saved));
  });

  router.get("/v1/design-products", (_req, _res, next) => next(deps.studio ? undefined : notFound("Route")), requireRole("customer"), async (req, res) => {
    const q = parse(searchSchema, req.query) as ProductSearch;
    const found = searchProducts((await findEvery(deps.products, { status: "PUBLISHED", ...(q.type ? { type: q.type } : {}) })).map((s) => s.data), q, today());
    res.json({ products: found.slice(0, MOST_SHOWN), total: found.length });
  });

  return router;
}
