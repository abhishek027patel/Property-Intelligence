import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  applyDesignPatch,
  checkDesign,
  DESIGN_LIMITS,
  DESIGN_RULES_VERSION,
  DESIGN_TEMPLATES,
  designLabels,
  designSummary,
  designTitleProblem,
  ITEM_TYPE_KEYS,
  LIGHT_FIXTURES,
  SURFACE_PARTS,
  layoutOf,
  MEASUREMENT_SOURCES,
  OPENING_KINDS,
  ROOM_TYPES,
  templateById,
  WALLS,
  type Design,
  type DesignCheck,
  type DesignData,
  type DesignPatchOp,
  type DesignVersion,
} from "../../domain/design.ts";
import { cityOf, type CostItem } from "../../domain/cost-library.ts";
import type { ShownProduct } from "../../domain/catalog.ts";
import { pricedParts } from "../../domain/design-parts.ts";
import { readDesignBrief, requestNotes } from "../../domain/design-requests.ts";
import { conditionNotes, designFromInspection, measuredRooms, notesForChange, openFindings, type ConditionNote } from "../../domain/design-report.ts";
import { param, parse, requireRole, type Actor } from "../../http/middleware.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import { findEvery, type AggregateStore, type Stored } from "../../platform/store.ts";
import { LIGHT_LIMITS } from "../../domain/design-lights.ts";
import { FINISH_IDS } from "../../domain/design-surfaces.ts";
import type { DesignAssistant } from "./design-assistant.ts";
import type { DesignProperties, PropertyReport, ReportSource } from "./design-report-source.ts";

/* ---------- Request shapes (sizes from DESIGN_LIMITS) ---------- */
const L = DESIGN_LIMITS;
const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "Ids are letters, digits, - and _ (up to 40).");
const mm = z.number().int();
const finishSchema = z.object({ finishId: z.enum(FINISH_IDS as [string, ...string[]]), colours: z.array(z.string().regex(/^#[0-9A-Fa-f]{6}$/)).min(1).max(3).optional(), sizeMm: mm.optional(), shine: z.number().min(0).max(1).optional() });
const lightSchema = z.object({ id, roomId: id, kind: z.enum(["AMBIENT", "TASK", "ACCENT"]), fixture: z.enum(LIGHT_FIXTURES), x: mm, y: mm, heightMm: mm, kelvin: mm, brightness: z.number().min(0).max(1) });
const roomSchema = z.object({ surfaces: z.object({ floor: finishSchema.optional(), walls: finishSchema.optional() }).optional(), id, name: z.string().max(60), type: z.enum(ROOM_TYPES), x: mm, y: mm, width: mm, depth: mm, ceilingHeight: mm.nullable(), measurement: z.enum(MEASUREMENT_SOURCES) });
const openingSchema = z.object({ id, roomId: id, kind: z.enum(OPENING_KINDS), wall: z.enum(WALLS), offset: mm, width: mm });
const rotation = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
const itemSchema = z.object({
  id, roomId: id, type: z.enum(ITEM_TYPE_KEYS as [string, ...string[]]), name: z.string().max(60), x: mm, y: mm, width: mm, depth: mm, height: mm, rotation,
  status: z.enum(["EXISTING", "PROPOSED"]), finish: z.string().max(80).nullable(),
  product: z.object({ id: z.string().regex(/^PRD-[0-9A-F]{8}$/), variantId: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/) }).optional(),
  fit: z.object({ modules: z.array(z.object({ type: z.enum(["HANGING", "LONG", "SHELVES", "INNER_DRAWERS", "CUPBOARD", "DRAWERS", "SINK", "HOB", "FILLER"]), width: mm })).min(1).max(20), front: z.enum(["HINGED", "SLIDING"]), above: z.boolean() }).optional(),
});
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const styleSchema = z.object({ name: z.string().max(60), notes: z.string().max(400), palette: z.object({ floor: hex, tile: hex, wood: hex, fabric: hex, stone: hex }).nullable().optional() }).nullable();
const dataSchema = z.object({ rooms: z.array(roomSchema).max(L.rooms), openings: z.array(openingSchema).max(L.openings), items: z.array(itemSchema).max(L.items), style: styleSchema, north: z.enum(["N", "E", "S", "W"]).optional(), lights: z.array(lightSchema).max(LIGHT_LIMITS.all).optional() });
const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("addRoom"), room: roomSchema }),
  z.object({ op: z.literal("updateRoom"), id, set: roomSchema.omit({ id: true }).partial() }),
  z.object({ op: z.literal("removeRoom"), id }),
  z.object({ op: z.literal("moveRoom"), id, x: mm, y: mm }),
  z.object({ op: z.literal("turnRoom"), id }),
  z.object({ op: z.literal("addOpening"), opening: openingSchema }),
  z.object({ op: z.literal("removeOpening"), id }),
  z.object({ op: z.literal("addItem"), item: itemSchema }),
  z.object({ op: z.literal("updateItem"), id, set: itemSchema.omit({ id: true }).partial() }),
  z.object({ op: z.literal("removeItem"), id }),
  z.object({ op: z.literal("setStyle"), style: styleSchema }),
  z.object({ op: z.literal("setNorth"), side: z.enum(["N", "E", "S", "W"]).nullable() }),
  z.object({ op: z.literal("setSurface"), roomId: id, part: z.enum(SURFACE_PARTS), finish: finishSchema.nullable() }),
  z.object({ op: z.literal("setLights"), roomId: id, lights: z.array(lightSchema).max(LIGHT_LIMITS.perRoom) }),
]);
const linkFields = { propertyId: z.string().max(80).nullable().default(null), useReportData: z.boolean().default(false) };
const createSchema = z.object({
  title: z.string().max(200),
  template: z.string().max(20).default("blank"),
  /** Use this property's report (measured rooms, findings). Needs useReportData: true, the owner's consent. */
  ...linkFields,
  /** The first message in the chat, and the changes it led to, saved together as version 1. */
  request: z.string().trim().max(L.requestChars).nullable().default(null),
  patch: z.array(opSchema).max(L.patchOps).default([]),
  summary: z.string().trim().max(400).default(""),
});
const versionSchema = z.object({
  baseVersion: z.number().int().positive(),
  summary: z.string().trim().max(400).default(""),
  request: z.string().trim().max(L.requestChars).nullable().default(null),
  patch: z.array(opSchema).max(L.patchOps).optional(),
  data: dataSchema.optional(),
});
const messageSchema = z.object({ baseVersion: z.number().int().positive(), message: z.string().trim().min(1).max(L.requestChars), selectedId: id.nullable().default(null) });
const briefSchema = z.object({ brief: z.string().trim().min(1).max(L.requestChars), ...linkFields });
const partsQuery = z.object({ city: z.string().trim().max(60).optional() });
const renameSchema = z.object({ title: z.string().max(200) });

/** Plan data is security-sensitive (SSOT 137.13, 59): never in events, logs or the audit trail; only ids and counts. */
export type DesignView = {
  design: Pick<Design, "id" | "title" | "status" | "link" | "latestVersion" | "createdAt" | "updatedAt">;
  version: Pick<DesignVersion, "version" | "source" | "summary" | "request" | "createdAt"> & { data: DesignData };
  check: DesignCheck;
  labels: ReturnType<typeof designLabels>;
  summary: ReturnType<typeof designSummary>;
  rulesVersion: string;
  /** Whether chat messages the fixed rules cannot read go to an AI model. */
  ai: boolean;
  /** The linked property's report, while the owner agrees: its open findings and what they mean here. Never stored in the design. */
  report: { propertyId: string; title: string; url: string; notes: ConditionNote[] } | null;
};

/** The answer to a chat message: what was said, and the new version when the design changed. */
export type DesignAnswer = { by: "rules" | "ai"; notes: string; view: DesignView | null };

export const versionKey = (designId: string, version: number) => `${designId}.${String(version).padStart(5, "0")}`;

/**
 * Design Studio (SSOT 137): an owner's designs and their saved versions. Every save is a new version, so going back
 * is instant and nothing is generated twice. A version is saved only when the geometry checks pass; warnings come
 * back with it. Open unless STUDIO_ENABLED=false: while closed every route answers 404, as if it did not exist.
 */
export function designRouter(deps: { enabled: boolean; /** Deletes the photos kept with a design, files first. */ deleteImages: (designId: string) => Promise<void>; designs: AggregateStore<Design>; versions: AggregateStore<DesignVersion>; properties: DesignProperties; assistant: DesignAssistant; report: ReportSource; customerAppUrl: string; rates: Pick<AggregateStore<CostItem>, "find">; /** Catalogue products a design uses, as customers may see them. */ products: (ids: readonly string[], city: string | null) => Promise<ShownProduct[]>; openQuotes: (designId: string) => Promise<boolean> }) {
  const router = Router();
  const now = () => new Date().toISOString();

  const gate = (_req: Request, _res: Response, next: NextFunction) => {
    if (!deps.enabled) throw notFound("This page");
    next();
  };
  router.use("/v1/designs", gate);
  router.use("/v1/design-templates", gate);
  router.use("/v1/design-briefs", gate);
  router.use("/v1/design-properties", gate);

  async function own(actor: Actor, designId: string) {
    const d = await deps.designs.get(designId);
    if (!d || d.data.ownerId !== actor.id || d.data.state !== "ACTIVE") throw notFound(`Design ${designId}`);
    return d;
  }
  /** Changes are made to the latest version only, so two tabs never overwrite each other silently. */
  function current(d: Design, baseVersion: number) {
    if (baseVersion !== d.latestVersion) throw new ProblemError(409, "version-conflict", "This design changed", `Version ${d.latestVersion} was saved after the version you edited. Reload it and apply your change again.`);
    if (d.latestVersion >= 99_999) throw new ProblemError(409, "too-many-versions", "Too many versions", "Start a copy of this design to keep going.");
  }
  async function versionOf(design: Design, version: number) {
    const v = await deps.versions.get(versionKey(design.id, version));
    if (!v || !v.data.data) throw notFound(`Version ${version}`);
    return v.data as DesignVersion & { data: DesignData };
  }
  /**
   * The rooms the inspector measured enter a design only with version 1, so version 1 is what later ones are checked
   * against. Going back to an old version then works too.
   */
  const checkAgainstFirst = async (d: Design, data: DesignData) => checkDesign(data, { base: (await deps.versions.get(versionKey(d.id, 1)))?.data.data ?? null });

  /** The report behind a design: only for the customer's own property, and only with their agreement. */
  async function linked(actor: Actor, body: { propertyId: string | null; useReportData: boolean }): Promise<{ link: NonNullable<Design["link"]>; report: PropertyReport } | null> {
    if (!body.propertyId) return null;
    if (!body.useReportData) throw new ProblemError(422, "consent-needed", "Your agreement is needed", "Using the report's rooms and findings in a design needs your agreement.", [{ field: "useReportData", code: "required", message: "Agree to use the report in this design." }]);
    const p = await deps.properties.get(body.propertyId);
    if (!p || p.data.createdBy !== actor.id) throw notFound(`Property ${body.propertyId}`);
    const report = await deps.report(body.propertyId);
    if (!report) throw new ProblemError(409, "no-report-yet", "No report yet", "This property has no delivered report yet. You can start a design without it.");
    return { link: { propertyId: body.propertyId, consentAt: now() }, report };
  }
  async function reportFor(d: Design, data: DesignData): Promise<DesignView["report"]> {
    if (!d.link) return null;
    // The report is kept elsewhere. When that part is away, the design still opens and can be worked on, without its notes.
    const [p, report] = await Promise.all([deps.properties.get(d.link.propertyId), deps.report(d.link.propertyId)]).catch((e: unknown) => {
      if (e instanceof ProblemError && e.code === "service-unavailable") return [null, null];
      throw e;
    });
    if (!report || p?.data.createdBy !== d.ownerId) return null;
    return { propertyId: d.link.propertyId, title: report.title, url: `${deps.customerAppUrl.replace(/\/$/, "")}/properties/${encodeURIComponent(d.link.propertyId)}/report`, notes: conditionNotes(data, report.findings) };
  }
  const view = async (d: Design, v: DesignVersion & { data: DesignData }, check: DesignCheck): Promise<DesignView> => ({
    design: { id: d.id, title: d.title, status: d.status, link: d.link, latestVersion: d.latestVersion, createdAt: d.createdAt, updatedAt: d.updatedAt },
    version: { version: v.version, source: v.source, summary: v.summary, request: v.request ?? null, createdAt: v.createdAt, data: v.data },
    check, labels: designLabels(v.data), summary: designSummary(v.data), rulesVersion: DESIGN_RULES_VERSION, ai: deps.assistant.ai,
    report: await reportFor(d, v.data),
  });
  const invalid = (check: DesignCheck, extra: { code: string; message: string; ids: string[] }[] = []) => {
    const all = [...extra, ...check.errors];
    return new ProblemError(422, "invalid-design", "This change does not fit", all.map((p) => p.message).join(" "), all.map((p) => ({ field: p.ids.join(",") || "design", code: p.code, message: p.message })));
  };
  const noStore = (res: Response) => res.setHeader("cache-control", "private, no-store");

  router.get("/v1/design-templates", requireRole("customer"), (_req, res) => {
    res.json({ templates: DESIGN_TEMPLATES.map((t) => ({ id: t.id, name: t.name, description: t.description, summary: designSummary(t.data) })) });
  });

  /** The customer's properties with a delivered report, to offer when a design starts. Counts only, before they agree. */
  router.get("/v1/design-properties", requireRole("customer"), async (_req, res) => {
    const actor = res.locals.actor as Actor;
    const mine = (await deps.properties.find({ createdBy: actor.id }, { limit: 50 })).map((p) => p.data).filter((p) => !p.mergedInto);
    const reports = await Promise.all(mine.map(async (p) => ({ id: p.id, report: await deps.report(p.id) })));
    noStore(res);
    res.json({ properties: reports.flatMap(({ id, report }) => (report ? [{ propertyId: id, title: report.title, location: report.location, measuredRooms: measuredRooms(report.rooms).length, openFindings: openFindings(report.findings).length }] : [])) });
  });

  router.get("/v1/designs", requireRole("customer"), async (_req, res) => {
    const actor = res.locals.actor as Actor;
    const mine = (await deps.designs.find({ ownerId: actor.id, state: "ACTIVE" }, { limit: 500 })).map((d) => d.data).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    noStore(res);
    res.json({ ai: deps.assistant.ai, designs: mine.map((d) => ({ id: d.id, title: d.title, status: d.status, linkedPropertyId: d.link?.propertyId ?? null, latestVersion: d.latestVersion, updatedAt: d.updatedAt })) });
  });

  router.post("/v1/designs", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const body = parse(createSchema, req.body);
    const titleProblem = designTitleProblem(body.title);
    if (titleProblem) throw new ProblemError(422, "invalid-title", "Check the name", titleProblem, [{ field: "title", code: "invalid", message: titleProblem }]);
    const template = templateById(body.template);
    if (!template) throw new ProblemError(422, "unknown-template", "Unknown starting point", `There is no template ${body.template}.`, [{ field: "template", code: "unknown", message: "Unknown template." }]);
    const mine = await linked(actor, body);
    const measured = mine && designFromInspection(mine.report.rooms);
    const from = measured ? { id: "inspection", name: "Your inspection", data: measured } : template;
    const next = applyDesignPatch(structuredClone(from.data), body.patch as DesignPatchOp[]);
    const made = await saveFirst(res, actor, { designId: `DES-${randomUUID()}`, title: body.title, from, link: mine?.link ?? null, next, source: body.request ? "PROMPT" : "TEMPLATE", summary: body.summary, request: body.request || null });
    noStore(res);
    res.status(201).json(made);
  });

  async function saveFirst(res: Response, actor: Actor, n: { designId: string; title: string; from: { id: string; name: string; data: DesignData }; link: Design["link"]; next: ReturnType<typeof applyDesignPatch> } & Pick<DesignVersion, "source" | "summary" | "request">): Promise<DesignView> {
    const { designId, from } = n;
    const check = checkDesign(n.next.data, { base: from.data });
    if (n.next.problems.length || check.errors.length) throw invalid(check, n.next.problems);
    const at = now();
    const design: Design = { id: designId, ownerId: actor.id, title: n.title.trim(), status: "CONCEPT", link: n.link, latestVersion: 1, createdAt: at, updatedAt: at, state: "ACTIVE" };
    const version = { designId, ownerId: actor.id, version: 1, data: n.next.data, source: n.source, summary: `${n.link && from.id === "inspection" ? "Started from the room sizes your inspector measured." : `Started from “${from.name}”.`} ${n.summary}`.trim().slice(0, 400), request: n.request, createdBy: actor.id, createdAt: at };
    await deps.versions.save(versionKey(designId, 1), version, 0);
    await deps.designs.save(designId, design, 0, [newEvent("DesignCreated", "design", designId, { designId, template: from.id, linked: n.link !== null, propertyId: n.link?.propertyId ?? null }, res.locals.correlationId)]);
    auditDetail(res, { action: n.link ? "Design created; the owner agreed to use the property's report" : "Design created", entityType: "design", entityId: designId });
    return view(design, version, check);
  }

  router.get("/v1/designs/:designId", requireRole("customer"), async (req, res) => {
    const d = (await own(res.locals.actor as Actor, param(req, "designId"))).data;
    const v = await versionOf(d, d.latestVersion);
    noStore(res);
    res.json(await view(d, v, await checkAgainstFirst(d, v.data)));
  });

  router.patch("/v1/designs/:designId", requireRole("customer"), async (req, res) => {
    const stored = await own(res.locals.actor as Actor, param(req, "designId"));
    const { title } = parse(renameSchema, req.body);
    const problem = designTitleProblem(title);
    if (problem) throw new ProblemError(422, "invalid-title", "Check the name", problem, [{ field: "title", code: "invalid", message: problem }]);
    const design = { ...stored.data, title: title.trim(), updatedAt: now() };
    await deps.designs.save(design.id, design, stored.version);
    noStore(res);
    res.json({ id: design.id, title: design.title, updatedAt: design.updatedAt });
  });

  router.delete("/v1/designs/:designId", requireRole("customer"), async (req, res) => {
    const stored = await own(res.locals.actor as Actor, param(req, "designId"));
    if (await deps.openQuotes(stored.id)) throw conflict("Makers are quoting on this design. Close the quote request first, then delete it.");
    await deps.deleteImages(stored.id);
    await clearVersions(stored.data.id);
    await deps.designs.save(stored.id, { ...stored.data, state: "DELETED", link: null, updatedAt: now() }, stored.version, [newEvent("DesignDeleted", "design", stored.id, { designId: stored.id }, res.locals.correlationId)]);
    auditDetail(res, { action: "Design deleted by the owner", entityType: "design", entityId: stored.id });
    res.status(204).end();
  });

  /**
   * The owner stops using the report: the findings leave the design at once. The rooms keep their sizes, which are part
   * of the plan they made; deleting the design removes those too.
   */
  router.delete("/v1/designs/:designId/report", requireRole("customer"), async (req, res) => {
    const stored = await own(res.locals.actor as Actor, param(req, "designId"));
    if (stored.data.link) {
      await deps.designs.save(stored.id, { ...stored.data, link: null, updatedAt: now() }, stored.version, [newEvent("DesignReportUnlinked", "design", stored.id, { designId: stored.id }, res.locals.correlationId)]);
      auditDetail(res, { action: "The owner stopped using the property's report in a design", entityType: "design", entityId: stored.id });
    }
    res.status(204).end();
  });

  router.get("/v1/designs/:designId/versions", requireRole("customer"), async (req, res) => {
    const d = (await own(res.locals.actor as Actor, param(req, "designId"))).data;
    const all = (await findEvery(deps.versions, { designId: d.id })).map((v) => v.data).filter((v) => v.data).sort((a, b) => b.version - a.version);
    noStore(res);
    res.json({ versions: all.map((v) => ({ version: v.version, source: v.source, summary: v.summary, request: v.request ?? null, createdAt: v.createdAt, ...designSummary(v.data!) })) });
  });

  router.get("/v1/designs/:designId/versions/:version", requireRole("customer"), async (req, res) => {
    const d = (await own(res.locals.actor as Actor, param(req, "designId"))).data;
    const n = Number(param(req, "version"));
    if (!Number.isInteger(n) || n < 1 || n > d.latestVersion) throw notFound(`Version ${param(req, "version")}`);
    const v = await versionOf(d, n);
    noStore(res);
    res.json(await view(d, v, await checkAgainstFirst(d, v.data)));
  });

  /**
   * What a version needs and what it may cost (SSOT 137.10): quantities from the design, prices only from the cost
   * library. Worked out on every read, so it always uses today's rates. The city comes from the request, or from the
   * linked property while the owner agrees; without one only rates for every city are used.
   */
  router.get("/v1/designs/:designId/versions/:version/parts", requireRole("customer"), async (req, res) => {
    const d = (await own(res.locals.actor as Actor, param(req, "designId"))).data;
    const n = Number(param(req, "version"));
    if (!Number.isInteger(n) || n < 1 || n > d.latestVersion) throw notFound(`Version ${param(req, "version")}`);
    const v = await versionOf(d, n);
    const { city } = parse(partsQuery, req.query);
    const property = !city && d.link ? (await deps.properties.get(d.link.propertyId))?.data : null;
    const place = city || (property?.createdBy === d.ownerId ? cityOf(property.location) : "");
    const chosen = v.data ? [...new Set(v.data.items.flatMap((i) => (i.product ? [i.product.id] : [])))].slice(0, 100) : [];
    noStore(res);
    res.json({ version: n, pricedAt: now(), ...pricedParts(v.data, (await findEvery(deps.rates, {})).map((r) => r.data), place || null, await deps.products(chosen, place || null)) });
  });

  /**
   * Save a new version from the latest one, as a patch (only what changed) or a whole design file. baseVersion must be
   * the latest version, so two tabs never overwrite each other silently (409 names the latest version).
   */
  router.post("/v1/designs/:designId/versions", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const stored = await own(actor, param(req, "designId"));
    const d = stored.data;
    const body = parse(versionSchema, req.body);
    if ((body.patch ? 1 : 0) + (body.data ? 1 : 0) !== 1) throw new ProblemError(400, "patch-or-data", "Send one change", "Send either patch or data, not both or neither.");
    current(d, body.baseVersion);
    const base = await versionOf(d, d.latestVersion);
    const next = body.patch ? applyDesignPatch(base.data, body.patch as DesignPatchOp[]) : { data: body.data as DesignData, problems: [] };
    const saved = await saveNext(res, stored, base.data, next, { source: body.request ? "PROMPT" : "MANUAL", summary: body.summary || "Edited by you.", request: body.request || null });
    noStore(res);
    res.status(201).json(saved);
  });

  /** Checks the result and saves it as the next version. */
  async function saveNext(res: Response, stored: Stored<Design>, base: DesignData, next: ReturnType<typeof applyDesignPatch>, by: Pick<DesignVersion, "source" | "summary" | "request">): Promise<DesignView> {
    const d = stored.data;
    // How the rooms were laid out is the platform's to say: a whole design file cannot drop the notice.
    const { layout: _sent, ...rest } = next.data;
    next = { ...next, data: base.layout ? { layout: layoutOf(rest.rooms), ...rest } : rest };
    const check = await checkAgainstFirst(d, next.data);
    if (next.problems.length || check.errors.length) throw invalid(check, next.problems);
    const at = now(), n = d.latestVersion + 1;
    // A version can exist without its design knowing it: a save that stopped half-way, or another tab saving right now.
    // The first is replaced; the second (recent) is a conflict, so two saves can never mix.
    const orphan = await deps.versions.get(versionKey(d.id, n));
    if (orphan && Date.parse(at) - Date.parse(orphan.data.createdAt) < 60_000) throw new ProblemError(409, "version-conflict", "This design is being saved", "Another change is being saved. Reload in a minute and apply your change again.");
    const version = { designId: d.id, ownerId: d.ownerId, version: n, data: next.data, ...by, createdBy: d.ownerId, createdAt: at };
    await deps.versions.save(versionKey(d.id, n), version, orphan?.version ?? 0);
    const design: Design = { ...d, latestVersion: n, updatedAt: at };
    await deps.designs.save(d.id, design, stored.version, [newEvent("DesignVersionSaved", "design", d.id, { designId: d.id, version: n, source: by.source, ...designSummary(next.data) }, res.locals.correlationId)]);
    return view(design, version, check);
  }

  /**
   * A chat message about the latest version. Done by the fixed rules when they understand it completely, otherwise by
   * the AI model when it is available. The answer always says what was not done; the design changes only when it fits.
   */
  router.post("/v1/designs/:designId/messages", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const { baseVersion, message, selectedId } = parse(messageSchema, req.body);
    const stored = await own(actor, param(req, "designId"));
    const d = stored.data;
    current(d, baseVersion);
    const base = await versionOf(d, d.latestVersion);
    const a = await deps.assistant.answer({ designId: d.id, userId: actor.id, data: base.data, message, selectedId });
    const v = a.ops.length ? await saveNext(res, stored, base.data, applyDesignPatch(base.data, a.ops), { source: a.by === "ai" ? "AI" : "PROMPT", summary: a.done.join(" ").slice(0, 400), request: message }) : null;
    noStore(res);
    const notes = [a.notes, v?.report ? notesForChange(v.report.notes, base.data) : ""].filter(Boolean).join("\n");
    res.json({ by: a.by, notes: notes || (v ? "" : "There is nothing to change."), view: v } satisfies DesignAnswer);
  });

  /** Starts a design from the customer's first message: picks the starting plan, then answers like any other message. */
  router.post("/v1/design-briefs", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const body = parse(briefSchema, req.body), { brief } = body;
    const mine = await linked(actor, body);
    const measured = mine && designFromInspection(mine.report.rooms);
    const read = readDesignBrief(brief, (t) => templateById(t)!.data, measured);
    const from = measured ? { id: "inspection", name: "Your inspection", data: measured } : templateById(read.templateId)!;
    const designId = `DES-${randomUUID()}`;
    // The rules' reading of a brief knows which words chose the plan; the assistant is asked only when words are left.
    const a = read.result.notUnderstood.length && deps.assistant.ai
      ? await deps.assistant.answer({ designId, userId: actor.id, data: from.data, message: brief })
      : { by: "rules" as const, ops: read.result.ops, done: read.result.done, notes: requestNotes(read.result) };
    const next = applyDesignPatch(structuredClone(from.data), a.ops);
    const made = await saveFirst(res, actor, { designId, title: read.title, from, link: mine?.link ?? null, next, source: a.by === "ai" ? "AI" : "PROMPT", summary: a.done.join(" "), request: brief });
    const unmeasured = mine && !measured ? "The inspection did not record room sizes, so the plan's sizes are estimates." : null;
    noStore(res);
    res.status(201).json({ by: a.by, notes: [unmeasured, read.templateNote, a.notes].filter(Boolean).join("\n"), view: made } satisfies DesignAnswer);
  });

  async function clearVersions(designId: string) {
    for (const v of await findEvery(deps.versions, { designId })) if (v.data.data) await deps.versions.save(v.id, { ...v.data, data: null, summary: "", request: null }, v.version);
  }

  return router;
}

/** For the data export: the owner's designs with the latest version of each. */
export async function exportDesigns(deps: { designs: AggregateStore<Design>; versions: AggregateStore<DesignVersion> }, ownerId: string) {
  const out: { id: string; title: string; linkedPropertyId: string | null; versions: number; latest: DesignData | null; messages: string[]; updatedAt: string }[] = [];
  for (const d of await findEvery(deps.designs, { ownerId, state: "ACTIVE" })) {
    const v = await deps.versions.get(versionKey(d.id, d.data.latestVersion));
    const messages = (await findEvery(deps.versions, { designId: d.id })).map((x) => x.data).sort((a, b) => a.version - b.version).flatMap((x) => (x.request ? [x.request] : []));
    out.push({ id: d.id, title: d.data.title, linkedPropertyId: d.data.link?.propertyId ?? null, versions: d.data.latestVersion, latest: v?.data.data ?? null, messages, updatedAt: d.data.updatedAt });
  }
  return out;
}

/** Account deletion: every version's plan data is cleared and the designs are no longer tied to the person. */
export async function eraseDesigns(deps: { designs: AggregateStore<Design>; versions: AggregateStore<DesignVersion> }, ownerId: string, pseudonym: string) {
  let n = 0;
  for (const d of await findEvery(deps.designs, { ownerId })) {
    for (const v of await findEvery(deps.versions, { designId: d.id })) await deps.versions.save(v.id, { ...v.data, ownerId: pseudonym, createdBy: pseudonym, data: null, summary: "", request: null }, v.version);
    if (d.data.state === "ACTIVE") n++;
    await deps.designs.save(d.id, { ...d.data, ownerId: pseudonym, title: "", link: null, state: "ERASED" }, d.version);
  }
  return n;
}
