import { createHash, randomUUID } from "node:crypto";
import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { can } from "../../domain/access.ts";
import { editProduct, moveProduct, PRODUCT_LIMITS, PRODUCT_MOVES, PRODUCT_STATUSES, PRODUCT_TYPES, productMove, productProblems, withModel, publishProblems, RIGHTS_KEYS, searchProducts, shownProduct, isShown, modelFit, type ModelFile, type Product, type ProductInput, type ProductModel, type ProductMove, type ProductSearch, type ShownProduct } from "../../domain/catalog.ts";
import { todayInIndia } from "../../domain/format.ts";
import { checkGlb, MODEL_LIMITS, MODEL_QUALITIES, modelProblems, type ModelQuality } from "../../domain/glb.ts";
import { param, parse, requirePermission, requireRole, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { noCache, type Cache } from "../../platform/cache.ts";
import { newEvent, type DomainEvent } from "../../platform/events.ts";
import type { MalwareScanner } from "../../platform/malware.ts";
import { scanFile } from "../../platform/upload-check.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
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
const chosenSchema = z.object({ ids: z.string().max(4000).transform((s) => s.split(",")).pipe(z.array(z.string().regex(/^PRD-[0-9A-F]{8}$/)).max(100)), city: text(60).optional() });
const statusSchema = z.object({ status: z.enum(PRODUCT_STATUSES).optional() });
const MOST_SHOWN = 24;
const GLB = "model/gltf-binary", MOST: Record<ModelQuality, number> = { phone: MODEL_LIMITS.phoneBytes, full: MODEL_LIMITS.fullBytes };
const slotSchema = z.object({ quality: z.enum(MODEL_QUALITIES), sizeBytes: z.number().int().positive() });
const fileKey = z.string().regex(/^[0-9a-f-]{36}$/);
const modelSchema = z.object({ phone: fileKey, full: fileKey, colourPart: text(80).nullable(), sourceName: text(160) });
const qualityIn = (q: string): ModelQuality => { if (q === "phone" || q === "full") return q; throw notFound("Model file"); };

/** Published products by id, as customers may see them; the others are left out. */
export const shownProducts = (store: AggregateStore<Product>, now: () => Date = () => new Date()) => async (ids: readonly string[], city: string | null): Promise<ShownProduct[]> => {
  const today = todayInIndia(now()), found = await Promise.all([...new Set(ids)].map((id) => store.get(id)));
  return found.flatMap((s) => (s && isShown(s.data, today) ? [shownProduct(s.data, city, today)] : []));
};

/**
 * Product catalogue (studio-3d-plan phase 3). Staff write entries, others check and publish them; every change is in the
 * audit log and nothing is deleted. Customers of the Design Studio find published products by size, colour and price;
 * while the Studio is off, that route answers 404.
 */
export function catalogRouter(deps: { products: AggregateStore<Product>; cache?: Cache; storage: ObjectStorage; scanner: MalwareScanner; studio: boolean; now?: () => Date }) {
  const router = Router(), now = deps.now ?? (() => new Date());
  const today = () => todayInIndia(now());
  const cache = deps.cache ?? noCache, publishedKey = (type: string) => `catalog:${type}`;
  /** Every change goes through here, so the kept list of its kind (and the list of all) is read again. */
  const save = async (id: string, next: Product, version: number, events: DomainEvent[], was?: Product) => {
    const saved = await deps.products.save(id, next, version, events);
    await cache.drop(...[...new Set(["all", next.type, was?.type ?? next.type])].map(publishedKey));
    return saved;
  };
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

  const keyOf = (id: string, quality: ModelQuality, file: string) => `catalog/${id}/${file}-${quality}.glb`;
  /** Reads a waiting file and checks it from its own bytes; what the browser said about it is never trusted. */
  const readFile = async (p: Product, quality: ModelQuality, file: string) => {
    const key = keyOf(p.id, quality, file), stream = await deps.storage.read(key);
    if (!stream) throw new ProblemError(409, "not-uploaded", "The file has not been uploaded yet");
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of stream) { parts.push(part as Buffer); size += (part as Buffer).length; if (size > MOST[quality]) { stream.destroy(); refuse([`The ${quality} file is too large.`]); } }
    const bytes = Buffer.concat(parts);
    try { await scanFile(deps.scanner, bytes); } catch (e) { if (e instanceof ProblemError && e.status === 422) await deps.storage.delete(key); throw e; }
    const check = checkGlb(bytes), problems = modelProblems(check, p, quality);
    return { facts: check.facts, problems, file: { key, bytes: size, sha256: createHash("sha256").update(bytes).digest("hex") } satisfies ModelFile };
  };
  const sendModel = async (res: Response, p: Product, quality: ModelQuality, keep: boolean) => {
    const file = p.model?.[quality], stream = file ? await deps.storage.read(file.key) : null;
    if (!file || !stream) throw notFound("Model file");
    res.setHeader("content-type", GLB).setHeader("content-length", file.bytes).setHeader("x-content-type-options", "nosniff").setHeader("etag", `"${file.sha256.slice(0, 32)}"`);
    // The address carries the model's version, so a phone need not fetch it again. A browser's own copy only.
    res.setHeader("cache-control", keep ? "private, max-age=604800, immutable" : "no-store");
    stream.on("error", () => res.destroy()).pipe(res);
  };

  router.get("/v1/admin/design-products", requirePermission("catalog.manage", "catalog.publish"), async (req, res) => {
    const { status } = parse(statusSchema, req.query);
    const all = status ? await findEvery(deps.products, { status }) : await deps.products.list();
    res.json({ products: all.map(view).sort((a, b) => a.name.localeCompare(b.name)) });
  });

  router.post("/v1/admin/design-products", requirePermission("catalog.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor, input = read(req.body), id = `PRD-${randomUUID().slice(0, 8).toUpperCase()}`, at = now().toISOString();
    const saved = await save(id, { ...input, id, status: "DRAFT", createdAt: at, createdBy: actor.name, updatedAt: at, updatedBy: actor.name, publishedAt: null, publishedBy: null, note: null }, 0, [newEvent("ProductAdded", "catalog", id, { type: input.type }, res.locals.correlationId)]);
    auditDetail(res, { action: "Product added to the catalogue", entityType: "product", entityId: id, after: { name: input.name, type: input.type, rights: input.rights.basis } });
    res.status(201).setHeader("etag", `"${saved.version}"`).json(view(saved));
  });

  router.put("/v1/admin/design-products/:productId", requirePermission("catalog.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor, id = param(req, "productId"), was = await current(id, req.header("if-match"));
    if (was.data.status === "RETIRED") throw new ProblemError(409, "retired", "This product is retired", "Reopen it before you change it.");
    const next = editProduct(was.data, read(req.body), { name: actor.name, at: now().toISOString() });
    // A published product goes back to be checked, except for prices and the seller; those must keep it publishable.
    if (next.status === "PUBLISHED") { const missing = publishProblems(next, today()); if (missing.length) refuse(missing); }
    const saved = await save(id, next, was.version, [newEvent("ProductChanged", "catalog", id, { status: next.status }, res.locals.correlationId)], was.data);
    const facts = (p: Product) => ({ name: p.name, brand: p.brand, size: `${p.width}x${p.depth}x${p.height}`, prices: p.prices.length, rights: p.rights.basis, status: p.status });
    auditDetail(res, { action: next.status !== was.data.status ? "Product changed: to be checked again" : "Product changed", entityType: "product", entityId: id, before: facts(was.data), after: facts(next) });
    res.setHeader("etag", `"${saved.version}"`).json(view(saved));
  });

  router.post("/v1/admin/design-products/:productId/status", requirePermission("catalog.manage", "catalog.publish"), async (req, res) => {
    const actor = res.locals.actor as Actor, id = param(req, "productId"), body = parse(moveSchema, req.body), move = body.move as ProductMove;
    if (!can(actor.roles, productMove(move).needs)) throw new ProblemError(403, "forbidden", "You do not have permission for this");
    const was = await current(id, req.header("if-match")), moved = moveProduct(was.data, move, { name: actor.name, at: now().toISOString(), note: body.note });
    if ("problems" in moved) return refuse(moved.problems);
    const saved = await save(id, moved.product, was.version, [newEvent(move === "PUBLISH" ? "ProductPublished" : move === "RETIRE" ? "ProductRetired" : "ProductChanged", "catalog", id, { status: moved.product.status }, res.locals.correlationId)], was.data);
    auditDetail(res, { action: { SUBMIT: "Product sent to be checked", PUBLISH: "Product published", RETURN: "Product sent back", RETIRE: "Product retired", REOPEN: "Product reopened" }[move], entityType: "product", entityId: id, before: { status: was.data.status }, after: { status: moved.product.status, note: moved.product.note } });
    res.setHeader("etag", `"${saved.version}"`).json(view(saved));
  });

  /** A signed link for one prepared 3D file (glb.ts). Nothing is attached until both files passed the checks below. */
  router.post("/v1/admin/design-products/:productId/model-files", requirePermission("catalog.manage"), async (req, res) => {
    const id = param(req, "productId"), body = parse(slotSchema, req.body);
    if (!(await deps.products.get(id))) throw notFound(`Product ${id}`);
    if (body.sizeBytes > MOST[body.quality]) refuse([`The ${body.quality === "phone" ? "phone" : "computer"} file is too large.`]);
    const file = randomUUID(), slot = await deps.storage.createUploadSlot(keyOf(id, body.quality, file), GLB, body.sizeBytes);
    res.status(201).json({ file, uploadUrl: slot.uploadUrl, expiresAt: slot.expiresAt });
  });

  router.put("/v1/admin/design-products/:productId/model", requirePermission("catalog.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor, id = param(req, "productId"), body = parse(modelSchema, req.body), was = await current(id, req.header("if-match"));
    if (was.data.status === "RETIRED") throw new ProblemError(409, "retired", "This product is retired", "Reopen it before you change it.");
    const phone = await readFile(was.data, "phone", body.phone), full = await readFile(was.data, "full", body.full), at = now().toISOString(), a = phone.facts, b = full.facts;
    const problems = [...phone.problems, ...full.problems];
    if (a && b && (a.triangles !== b.triangles || JSON.stringify(a.materials) !== JSON.stringify(b.materials))) problems.push("The phone and computer files are not the same model.");
    const model: ProductModel | null = b && { phone: phone.file, full: full.file, width: b.width, depth: b.depth, height: b.height, triangles: b.triangles, materials: b.materials, colourPart: body.colourPart || null, sourceName: body.sourceName, addedAt: at, addedBy: actor.name };
    if (model) problems.push(...modelFit(was.data, model));
    const drop = (files: (ModelFile | undefined)[]) => Promise.allSettled(files.flatMap((f) => (f ? [deps.storage.delete(f.key)] : [])));
    if (!model || problems.length) { await drop([phone.file, full.file]); return refuse([...new Set(problems)]); }
    const next = withModel(was.data, model, { name: actor.name, at });
    const saved = await save(id, next, was.version, [newEvent("ProductChanged", "catalog", id, { status: next.status }, res.locals.correlationId)], was.data);
    if (was.data.model && was.data.model.full.key !== model.full.key) await drop([was.data.model.phone, was.data.model.full]);
    auditDetail(res, { action: next.status !== was.data.status ? "3D model added: to be checked again" : "3D model added", entityType: "product", entityId: id, after: { triangles: model.triangles, phoneBytes: model.phone.bytes, fullBytes: model.full.bytes, sha256: model.full.sha256 } });
    res.setHeader("etag", `"${saved.version}"`).json(view(saved));
  });

  router.delete("/v1/admin/design-products/:productId/model", requirePermission("catalog.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor, id = param(req, "productId"), was = await current(id, req.header("if-match")), had = was.data.model;
    if (!had) throw notFound("Model file");
    const next = withModel(was.data, null, { name: actor.name, at: now().toISOString() }), saved = await save(id, next, was.version, [newEvent("ProductChanged", "catalog", id, { status: next.status }, res.locals.correlationId)], was.data);
    await Promise.allSettled([deps.storage.delete(had.phone.key), deps.storage.delete(had.full.key)]);
    auditDetail(res, { action: "3D model removed", entityType: "product", entityId: id, before: { sha256: had.full.sha256 } });
    res.setHeader("etag", `"${saved.version}"`).json(view(saved));
  });

  /** For checking it before it is published. */
  router.get("/v1/admin/design-products/:productId/model/:quality", requirePermission("catalog.manage", "catalog.publish"), async (req, res) => {
    const found = await deps.products.get(param(req, "productId"));
    if (!found) throw notFound("Model file");
    await sendModel(res, found.data, qualityIn(param(req, "quality")), false);
  });

  const studioOnly: RequestHandler = (_req, _res, next) => next(deps.studio ? undefined : notFound("Route"));
  /** The products a design uses, by id. One that is no longer shown is left out, and the design keeps its size. */
  router.get("/v1/design-products/chosen", studioOnly, requireRole("customer"), async (req, res) => {
    const { ids, city } = parse(chosenSchema, req.query);
    res.json({ products: await shownProducts(deps.products, now)(ids, city ?? null) });
  });
  router.get("/v1/design-products/:productId/model/:quality", studioOnly, requireRole("customer"), async (req, res) => {
    const found = await deps.products.get(param(req, "productId"));
    if (!found || !isShown(found.data, today())) throw notFound("Model file");
    await sendModel(res, found.data, qualityIn(param(req, "quality")), true);
  });

  /** The same for every customer. What is shown, and at which price, is still worked out for each question. */
  const published = (type?: string | null) => cache.through(publishedKey(type ?? "all"), 60, async () => (await findEvery(deps.products, { status: "PUBLISHED", ...(type ? { type } : {}) })).map((s) => s.data));
  router.get("/v1/design-products", studioOnly, requireRole("customer"), async (req, res) => {
    const q = parse(searchSchema, req.query) as ProductSearch;
    const found = searchProducts(await published(q.type), q, today());
    res.json({ products: found.slice(0, MOST_SHOWN), total: found.length });
  });

  return router;
}
