import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import type { Product, ShownProduct } from "../../domain/catalog.ts";
import type { Design, DesignData, DesignVersion } from "../../domain/design.ts";
import { clearedRender, isWaiting, RENDER_LABEL, RENDER_LIMITS, RENDER_LOOK, renderData, settledRender, shownRender, tidyView, triedRender, usedToday, type DesignRender, type RenderView } from "../../domain/design-renders.ts";
import { cleanImage } from "../../domain/image-file.ts";
import { param, parse, requireRole, type Actor } from "../../http/middleware.ts";
import { conflict, notConfigured, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
import { findEvery, type AggregateStore, type Stored } from "../../platform/store.ts";
import { readFileBody, refused } from "../../platform/upload-check.ts";
import { versionKey } from "./design-module.ts";

type Deps = {
  enabled: boolean;
  /** Proves who the worker is (RENDER_WORKER_TOKEN). Without one no images can be asked for. */
  workerToken: string | null; perDay: number;
  designs: AggregateStore<Design>; versions: AggregateStore<DesignVersion>; renders: AggregateStore<DesignRender>;
  products: (ids: readonly string[], city: string | null) => Promise<ShownProduct[]>;
  catalog: AggregateStore<Product>; storage: ObjectStorage; now?: () => Date;
};
const point = z.tuple([z.number(), z.number(), z.number()]);
const askSchema = z.object({ version: z.number().int().positive(), roomId: z.string().max(40).nullable(), camera: z.object({ eye: point, at: point, fov: z.number() }).nullable().default(null), roof: z.boolean().default(false), time: z.enum(["DAY", "EVENING", "NIGHT"]) });
const leaseQuery = z.object({ lease: z.uuid() });
const MOST_BYTES = 8 * 1024 * 1024;
const productIds = (d: DesignData) => [...new Set(d.items.flatMap((i) => (i.product ? [i.product.id] : [])))];
const is = (e: unknown, code: string) => e instanceof ProblemError && e.code === code;

/**
 * Photo-quality images for customers (design-renders.ts). Asking puts a job in the queue; a worker makes it. The same
 * view of the same design is answered with the image that is there. Only ids and sizes may be logged.
 */
export function designRendersRouter(deps: Deps) {
  const router = Router(), path = "/v1/designs/:designId/renders", now = deps.now ?? (() => new Date());
  const gate = (_req: Request, _res: Response, next: NextFunction) => next(deps.enabled ? undefined : notFound("This page"));
  const own = async (res: Response, designId: string) => {
    const d = await deps.designs.get(designId);
    if (!d || d.data.ownerId !== (res.locals.actor as Actor).id || d.data.state !== "ACTIVE") throw notFound(`Design ${designId}`);
    return d.data;
  };
  const mine = async (ownerId: string) => (await findEvery(deps.renders, { ownerId })).map((r) => settledRender(r.data, now()));
  const one = async (res: Response, designId: string, id: string) => {
    await own(res, designId);
    const r = await deps.renders.get(id);
    if (!r || r.data.designId !== designId || r.data.state === "DELETED") throw notFound("Image");
    return r;
  };

  router.get(path, gate, requireRole("customer"), async (req, res) => {
    const d = await own(res, param(req, "designId")), all = await mine(d.ownerId);
    res.json({ available: deps.workerToken !== null, label: RENDER_LABEL, perDay: deps.perDay, left: Math.max(0, deps.perDay - usedToday(all, now()).length), images: all.filter((r) => r.designId === d.id && r.state !== "DELETED").sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(shownRender) });
  });

  router.post(path, gate, requireRole("customer"), async (req, res) => {
    if (!deps.workerToken) throw notConfigured("Photo-quality images");
    const d = await own(res, param(req, "designId")), { version, ...asked } = parse(askSchema, req.body);
    const v = version <= d.latestVersion ? await deps.versions.get(versionKey(d.id, version)) : null, data = v?.data.data;
    if (!data) throw notFound(`Version ${version}`);
    if (!data.rooms.length || data.layout === "SIDE_BY_SIDE") throw conflict("Join the rooms up on the plan first. Until then an image would show a home that is not yours.");
    const view = tidyView(data, asked as RenderView);
    if (!view) throw new ProblemError(422, "invalid-view", "This view cannot be used", "Choose a room, or a place to look from near the home.");
    // What the image would show. Going back to an old version, or asking twice, finds the image that is already there.
    const files = (await deps.products(productIds(data), null)).map((p) => [p.id, p.model?.version ?? null]).sort();
    const key = createHash("sha256").update(JSON.stringify([RENDER_LOOK, renderData(data), files, view])).digest("hex");
    const all = await mine(d.ownerId), same = all.find((r) => r.designId === d.id && r.key === key && (r.state === "READY" || isWaiting(r)));
    if (same) return void res.json(shownRender(same));
    const full = new ProblemError(429, "daily-limit", "No images left today", `You can make ${deps.perDay} photo-quality images a day. Try again tomorrow. The 3D view has no limit.`);
    if (usedToday(all, now()).length >= deps.perDay) throw full;
    const id = `RND-${randomUUID()}`, render: DesignRender = { id, designId: d.id, ownerId: d.ownerId, version, view, key, state: "QUEUED", tries: 0, createdAt: now().toISOString(), lease: null, file: null, readyAt: null };
    const saved = await deps.renders.save(id, render, 0);
    // Several requests at once cannot get past the limit: whoever is over it after saving gives way.
    if (!usedToday(await mine(d.ownerId), now()).slice(0, deps.perDay).some((r) => r.id === id)) { await deps.renders.save(id, { ...render, state: "FAILED" }, saved.version).catch(() => undefined); throw full; }
    auditDetail(res, { action: "Photo-quality image asked for", entityType: "design", entityId: d.id, after: { render: id, version } });
    res.status(201).json(shownRender(render));
  });

  router.get(`${path}/:renderId/content`, gate, requireRole("customer"), async (req, res) => {
    const { data } = await one(res, param(req, "designId"), param(req, "renderId")), stream = data.file && data.state === "READY" ? await deps.storage.read(data.file.objectKey) : null;
    if (!data.file || !stream) throw notFound("Image");
    res.setHeader("content-type", data.file.type).setHeader("content-length", data.file.bytes).setHeader("cache-control", "private, no-store").setHeader("content-disposition", `inline; filename="conceptual-image-${data.version}.jpg"`);
    stream.on("error", () => res.destroy()).pipe(res);
  });

  router.delete(`${path}/:renderId`, gate, requireRole("customer"), async (req, res) => {
    const r = await one(res, param(req, "designId"), param(req, "renderId"));
    if (r.data.file) await deps.storage.delete(r.data.file.objectKey);
    await deps.renders.save(r.id, clearedRender(r.data), r.version);
    auditDetail(res, { action: "Photo-quality image deleted by the owner", entityType: "design", entityId: r.data.designId });
    res.status(204).end();
  });
  return router;
}

/**
 * The worker's side: mounted before sign-in and JSON parsing, because its own token is the permission. A worker asks for
 * work, so it needs no way in from outside and can stand on any machine with a graphics card. It is given sizes and
 * looks, never who the customer is, the design's name, or a name anyone typed.
 */
export function renderWorkerRouter(deps: Deps) {
  const router = Router(), now = deps.now ?? (() => new Date());
  const wanted = deps.workerToken ? createHash("sha256").update(`Bearer ${deps.workerToken}`).digest() : null;
  const worker = (req: Request, _res: Response, next: NextFunction) => {
    if (!deps.enabled || !wanted) return next(notFound("This page"));
    next(timingSafeEqual(createHash("sha256").update(req.header("authorization") ?? "").digest(), wanted) ? undefined : new ProblemError(401, "unauthenticated", "The worker's token is needed"));
  };
  const save = (r: Stored<DesignRender>, next: DesignRender) => deps.renders.save(r.id, next, r.version);
  /** The job, while this worker still has it. */
  const leased = async (req: Request) => {
    const { lease } = parse(leaseQuery, req.query), r = await deps.renders.get(param(req, "renderId"));
    if (!r || r.data.state !== "RENDERING" || r.data.lease?.id !== lease) throw conflict("This job is no longer yours.");
    return r;
  };

  router.post("/v1/render-jobs/claim", worker, async (_req, res) => {
    const at = now(), waiting = [...(await findEvery(deps.renders, { state: "RENDERING" })), ...(await findEvery(deps.renders, { state: "QUEUED" }))].sort((a, b) => a.data.createdAt.localeCompare(b.data.createdAt));
    for (let r of waiting) {
      try {
        const settled = settledRender(r.data, at);
        if (settled !== r.data) r = await save(r, settled);
        if (r.data.state !== "QUEUED") continue;
        const data = (await deps.versions.get(versionKey(r.data.designId, r.data.version)))?.data.data;
        if (!data) { await save(r, clearedRender(r.data)); continue; }
        const lease = { id: randomUUID(), until: new Date(at.getTime() + RENDER_LIMITS.leaseMinutes * 60_000).toISOString() };
        await save(r, { ...r.data, state: "RENDERING", tries: r.data.tries + 1, lease });
        const products = (await deps.products(productIds(data), null)).map(({ id, variants, width, depth, height, model }) => ({ id, variants: variants.map((v) => ({ id: v.id, colour: v.colour })), width, depth, height, model }));
        return void res.json({ id: r.id, lease: lease.id, until: lease.until, data: renderData(data), view: r.data.view, products });
      } catch (e) {
        // Another worker was quicker: take the next one.
        if (!is(e, "conflict")) throw e;
      }
    }
    res.status(204).end();
  });

  router.get("/v1/render-jobs/:renderId/models/:productId", worker, async (req, res) => {
    const r = await leased(req), id = param(req, "productId"), data = (await deps.versions.get(versionKey(r.data.designId, r.data.version)))?.data.data;
    const shown = data && productIds(data).includes(id) ? (await deps.products([id], null))[0] : null, file = shown?.model ? (await deps.catalog.get(id))?.data.model?.full : null, stream = file ? await deps.storage.read(file.key) : null;
    if (!file || !stream) throw notFound("Model file");
    res.setHeader("content-type", "model/gltf-binary").setHeader("content-length", file.bytes);
    stream.on("error", () => res.destroy()).pipe(res);
  });

  router.put("/v1/render-jobs/:renderId/image", worker, async (req, res) => {
    const r = await leased(req), sent = await readFileBody(req, { types: ["image/jpeg"], maxBytes: MOST_BYTES, wanted: "Send the image as a JPEG." }), clean = cleanImage(sent);
    if ("problem" in clean) throw refused(clean.problem);
    const file = { objectKey: `designs/${r.data.designId}/renders/${r.id}`, type: clean.type, width: clean.width, height: clean.height, bytes: clean.bytes.length };
    await deps.storage.put(file.objectKey, file.type, clean.bytes);
    try {
      await save(r, { ...r.data, state: "READY", lease: null, file, readyAt: now().toISOString() });
    } catch (e) {
      // Deleted while it was being made: the image must not outlive the design.
      await deps.storage.delete(file.objectKey).catch(() => undefined);
      throw e;
    }
    res.status(204).end();
  });

  router.post("/v1/render-jobs/:renderId/failed", worker, async (req, res) => {
    const r = await leased(req);
    await save(r, triedRender(r.data));
    res.status(204).end();
  });
  return router;
}

/** With the design or the account: the files first, then what is known about them. */
export async function deleteDesignRenders(deps: { renders: AggregateStore<DesignRender>; storage: ObjectStorage }, match: { designId: string } | { ownerId: string }, pseudonym?: string): Promise<void> {
  for (const r of await findEvery(deps.renders, match)) {
    if (r.data.file) await deps.storage.delete(r.data.file.objectKey);
    if (r.data.state !== "DELETED" || pseudonym) await deps.renders.save(r.id, { ...clearedRender(r.data), ...(pseudonym ? { ownerId: pseudonym } : {}) }, r.version);
  }
}
