import { timingSafeEqual } from "node:crypto";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import type { Product } from "../../../monolith/src/domain/catalog.ts";
import { isRole } from "../../../monolith/src/domain/access.ts";
import type { CostItem } from "../../../monolith/src/domain/cost-library.ts";
import type { DesignImage } from "../../../monolith/src/domain/design-images.ts";
import { RENDER_LIMITS, type DesignRender } from "../../../monolith/src/domain/design-renders.ts";
import type { Design, DesignVersion } from "../../../monolith/src/domain/design.ts";
import { correlationId, errorHandler, notFoundHandler, param, parse, requestLog, type Actor } from "../../../monolith/src/http/middleware.ts";
import { notFound, ProblemError } from "../../../monolith/src/http/problem.ts";
import type { RateLimitStore } from "../../../monolith/src/http/rate-limit-store.ts";
import { catalogRouter, shownProducts } from "../../../monolith/src/modules/catalog/catalog-module.ts";
import { createDesignAssistant } from "../../../monolith/src/modules/design/design-assistant.ts";
import { deleteDesignImages, designImagesRouter } from "../../../monolith/src/modules/design/design-images-module.ts";
import { designRouter } from "../../../monolith/src/modules/design/design-module.ts";
import { designPrivacy } from "../../../monolith/src/modules/design/design-privacy.ts";
import { createDesignQuoteSource, designAsk, designRequestSchema } from "../../../monolith/src/modules/design/design-quote-source.ts";
import type { DesignProperties, DesignProperty, ReportSource } from "../../../monolith/src/modules/design/design-report-source.ts";
import { deleteDesignRenders, designRendersRouter, renderWorkerRouter } from "../../../monolith/src/modules/design/design-renders-module.ts";
import type { AiRequestLog } from "../../../monolith/src/modules/intelligence/intelligence-module.ts";
import type { DomainEvent } from "../../../monolith/src/platform/events.ts";
import type { LlmProvider, ObjectStorage } from "../../../monolith/src/platform/integrations.ts";
import type { MalwareScanner } from "../../../monolith/src/platform/malware.ts";
import { findEvery, type AggregateStore } from "../../../monolith/src/platform/store.ts";

export type Stores = { designs: AggregateStore<Design>; versions: AggregateStore<DesignVersion>; images: AggregateStore<DesignImage>; renders: AggregateStore<DesignRender>; products: AggregateStore<Product> };
export type Deps = {
  studio: { enabled: boolean; aiDailyLimit: number; render: { token: string | null; perDay: number } };
  customerAppUrl: string;
  internalToken: string;
  stores: Stores;
  storage: ObjectStorage;
  scanner: MalwareScanner;
  counter: RateLimitStore;
  /** The four connections to the rest of the platform (ADR-006), each a small question to another service (peers.ts). */
  properties: DesignProperties;
  report: ReportSource;
  rates: Pick<AggregateStore<CostItem>, "find">;
  openQuotes: (designId: string) => Promise<boolean>;
  ai: LlmProvider & { readonly ready: boolean; log: (entry: AiRequestLog) => Promise<void> };
};

/** The caller, as the gateway passes it from a verified token; this service is reachable through the gateway only. */
function signedIn(req: Request, res: Response, next: NextFunction) {
  const id = req.header("x-actor-id")?.trim(), roles = (req.header("x-actor-role") ?? "").split(",").map((r) => r.trim()).filter(isRole);
  if (!id || !roles.length) return next(new ProblemError(401, "unauthenticated", "Sign in required"));
  res.locals.actor = { id, name: req.header("x-actor-name")?.trim() || id, email: req.header("x-actor-email") || null, roles } satisfies Actor;
  next();
}

/** Tells the gateway's audit log what a request did (auditDetail in the modules). The gateway takes the header out again. */
function describeForAudit(_req: Request, res: Response, next: NextFunction) {
  const write = res.writeHead.bind(res) as (...args: unknown[]) => Response;
  res.writeHead = ((...args: unknown[]) => {
    const d = res.locals.audit as Record<string, unknown> | undefined;
    if (d && res.statusCode < 400) res.setHeader("x-audit-detail", Buffer.from(JSON.stringify({ before: null, after: null, ...d })).toString("base64url"));
    return write(...args);
  }) as typeof res.writeHead;
  next();
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The Studio's API: the monolith's design and catalogue modules, with other services where they used the monolith's records. */
export function createApp(deps: Deps): Express {
  const { stores, storage, scanner, studio } = deps, { enabled } = studio;
  const app = express();
  app.disable("x-powered-by");
  app.use(correlationId);
  app.use(requestLog);
  app.get("/healthz", (_req, res) => { res.json({ status: "ok" }); });

  // The image worker carries its own token, and sends pictures rather than JSON: before both.
  const renders = { enabled, workerToken: studio.render.token, perDay: studio.render.perDay || RENDER_LIMITS.perDay, designs: stores.designs, versions: stores.versions, renders: stores.renders, products: shownProducts(stores.products), catalog: stores.products, storage };
  app.use(renderWorkerRouter(renders));
  app.use(express.json({ limit: "512kb" }));
  app.use("/internal", (req, _res, next) => {
    if (!deps.internalToken) return next(new ProblemError(503, "not-configured", "INTERNAL_TOKEN is not configured"));
    next(same(req.header("x-internal-token") ?? "", deps.internalToken) ? undefined : new ProblemError(403, "forbidden", "Internal calls only"));
  });
  app.use(internalRoutes(deps));
  app.use("/v1", signedIn, describeForAudit);

  const assistant = createDesignAssistant({
    llm: deps.ai,
    configured: () => deps.ai.ready,
    allowUnevaluated: true, // ai-service says whether the feature is released for this prompt (RemoteDesignAi.ready)
    log: deps.ai.log,
    allowance: async (userId) => (await deps.counter.hit([{ key: `design-ai:user:${userId}`, limit: { limit: studio.aiDailyLimit, windowSeconds: 86_400 } }], Date.now()))[0] === 0,
  });
  app.use(designImagesRouter({ enabled, designs: stores.designs, images: stores.images, storage, scanner }));
  app.use(designRendersRouter(renders));
  app.use(designRouter({
    enabled, designs: stores.designs, versions: stores.versions, properties: deps.properties, report: deps.report, rates: deps.rates, openQuotes: deps.openQuotes, assistant, customerAppUrl: deps.customerAppUrl, products: shownProducts(stores.products),
    deleteImages: async (designId) => {
      await deleteDesignImages({ images: stores.images, storage }, { designId });
      await deleteDesignRenders({ renders: stores.renders, storage }, { designId });
    },
  }));
  app.use(catalogRouter({ products: stores.products, storage, scanner, studio: enabled }));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

const stored = <T extends { id: string }>(data: T) => ({ id: data.id, version: 1, data });

/** For the other services only: what the vendors part may know of a design, and the Studio's part of privacy. */
function internalRoutes(deps: Deps) {
  const router = express.Router(), { stores } = deps;
  const privacy = designPrivacy({ ...stores, storage: deps.storage });
  const ownerSchema = z.object({ ownerId: z.string().min(1).max(200), designId: z.string().min(1) });
  /**
   * document-service sends the rates and the owner's properties with its question, because it has them: were they asked for
   * here, the two services would wait for each other (SSOT 48: no call chains).
   */
  const askSchema = ownerSchema.extend({
    request: z.unknown(), rates: z.array(z.custom<CostItem>((v) => typeof v === "object" && v !== null)),
    properties: z.array(z.object({ id: z.string(), type: z.string(), location: z.string() })),
  });
  const given = <T extends { id: string }>(rows: T[]) => ({ get: async (id: string) => rows.filter((r) => r.id === id).map(stored)[0] ?? null, find: async () => rows.map(stored) });

  /** Whether this is the customer's own design, before their quote requests for it are shown. */
  // The ids come in the body: document-service has them from its caller, and never puts such a value into an address.
  router.post("/internal/design-owner", async (req, res) => {
    const { ownerId, designId } = parse(ownerSchema, req.body), d = (await stores.designs.get(designId))?.data;
    if (!deps.studio.enabled || !d || d.ownerId !== ownerId || d.state !== "ACTIVE") throw notFound("Design");
    res.json({ id: d.id });
  });
  /** Checks a customer's request to makers and answers with the parts to share: never the plan or the design's name. */
  router.post("/internal/quote-ask", async (req, res) => {
    const { ownerId, designId, request, rates, properties } = parse(askSchema, req.body);
    const quotes = createDesignQuoteSource({ enabled: deps.studio.enabled, designs: stores.designs, versions: stores.versions, rates: given(rates), properties: given(properties.map((p) => ({ ...p, type: p.type as DesignProperty["type"], createdBy: ownerId }))) });
    res.json(await designAsk(quotes, ownerId, designId, parse(designRequestSchema, request)));
  });

  router.get("/internal/privacy/customers/:customerId", async (req, res) => {
    const id = param(req, "customerId");
    res.json({ ...(await privacy.export(id)), deletion: await privacy.plan(id) });
  });
  router.post("/internal/privacy/customers/:customerId/erase", async (req, res) => {
    const { requestId } = parse(z.object({ requestId: z.string().regex(/^DEL-[A-Z0-9]{8}$/) }), req.body);
    await privacy.erase(param(req, "customerId"), `deleted:${requestId}`);
    res.json({ erased: true });
  });
  return router;
}

/** Staff merged two records of one home: a design that uses the report of the first uses the other's. Safe to run again. */
export async function followMerge(stores: Pick<Stores, "designs">, event: Pick<DomainEvent, "eventType" | "payload">): Promise<void> {
  const { from, into } = event.payload as { from?: string; into?: string };
  if (event.eventType !== "PropertiesMerged" || !from || !into) return;
  for (const d of await findEvery(stores.designs, { link: { propertyId: from } })) if (d.data.link) await stores.designs.save(d.id, { ...d.data, link: { ...d.data.link, propertyId: into } }, d.version);
}
