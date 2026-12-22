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
  MEASUREMENT_SOURCES,
  OPENING_KINDS,
  ROOM_TYPES,
  templateById,
  WALLS,
  type Design,
  type DesignCheck,
  type DesignData,
  type DesignPatchOp,
  type DesignTemplate,
  type DesignVersion,
} from "../../domain/design.ts";
import { readDesignBrief, requestNotes } from "../../domain/design-requests.ts";
import { param, parse, requireRole, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { newEvent } from "../../platform/events.ts";
import { findEvery, type AggregateStore, type Stored } from "../../platform/store.ts";
import type { PropertyRecord } from "../property/property-module.ts";
import type { DesignAssistant } from "./design-assistant.ts";

/* ---------- Request shapes (sizes from DESIGN_LIMITS) ---------- */
const L = DESIGN_LIMITS;
const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "Ids are letters, digits, - and _ (up to 40).");
const mm = z.number().int();
const roomSchema = z.object({ id, name: z.string().max(60), type: z.enum(ROOM_TYPES), x: mm, y: mm, width: mm, depth: mm, ceilingHeight: mm.nullable(), measurement: z.enum(MEASUREMENT_SOURCES) });
const openingSchema = z.object({ id, roomId: id, kind: z.enum(OPENING_KINDS), wall: z.enum(WALLS), offset: mm, width: mm });
const rotation = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
const itemSchema = z.object({
  id, roomId: id, type: z.enum(ITEM_TYPE_KEYS as [string, ...string[]]), name: z.string().max(60), x: mm, y: mm, width: mm, depth: mm, height: mm, rotation,
  status: z.enum(["EXISTING", "PROPOSED"]), finish: z.string().max(80).nullable(),
});
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const styleSchema = z.object({ name: z.string().max(60), notes: z.string().max(400), palette: z.object({ floor: hex, tile: hex, wood: hex, fabric: hex, stone: hex }).nullable().optional() }).nullable();
const dataSchema = z.object({ rooms: z.array(roomSchema).max(L.rooms), openings: z.array(openingSchema).max(L.openings), items: z.array(itemSchema).max(L.items), style: styleSchema });
const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("addRoom"), room: roomSchema }),
  z.object({ op: z.literal("updateRoom"), id, set: roomSchema.omit({ id: true }).partial() }),
  z.object({ op: z.literal("removeRoom"), id }),
  z.object({ op: z.literal("addOpening"), opening: openingSchema }),
  z.object({ op: z.literal("removeOpening"), id }),
  z.object({ op: z.literal("addItem"), item: itemSchema }),
  z.object({ op: z.literal("updateItem"), id, set: itemSchema.omit({ id: true }).partial() }),
  z.object({ op: z.literal("removeItem"), id }),
  z.object({ op: z.literal("setStyle"), style: styleSchema }),
]);
const createSchema = z.object({
  title: z.string().max(200),
  template: z.string().max(20).default("blank"),
  /** Use this property's report (measured rooms, findings). Needs useReportData: true, the owner's consent. */
  propertyId: z.string().max(80).nullable().default(null),
  useReportData: z.boolean().default(false),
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
const briefSchema = z.object({ brief: z.string().trim().min(1).max(L.requestChars) });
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
};

/** The answer to a chat message: what was said, and the new version when the design changed. */
export type DesignAnswer = { by: "rules" | "ai"; notes: string; view: DesignView | null };

export const versionKey = (designId: string, version: number) => `${designId}.${String(version).padStart(5, "0")}`;

/**
 * Design Studio (SSOT 137): an owner's designs and their saved versions. Every save is a new version, so going back
 * is instant and nothing is generated twice. A version is saved only when the geometry checks pass; warnings come
 * back with it. Off unless STUDIO_ENABLED=true: while off every route answers 404, as if it did not exist.
 */
export function designRouter(deps: { enabled: boolean; designs: AggregateStore<Design>; versions: AggregateStore<DesignVersion>; properties: AggregateStore<PropertyRecord>; assistant: DesignAssistant }) {
  const router = Router();
  const now = () => new Date().toISOString();

  const gate = (_req: Request, _res: Response, next: NextFunction) => {
    if (!deps.enabled) throw notFound("This page");
    next();
  };
  router.use("/v1/designs", gate);
  router.use("/v1/design-templates", gate);
  router.use("/v1/design-briefs", gate);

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
  const view = (d: Design, v: DesignVersion & { data: DesignData }, check: DesignCheck): DesignView => ({
    design: { id: d.id, title: d.title, status: d.status, link: d.link, latestVersion: d.latestVersion, createdAt: d.createdAt, updatedAt: d.updatedAt },
    version: { version: v.version, source: v.source, summary: v.summary, request: v.request ?? null, createdAt: v.createdAt, data: v.data },
    check, labels: designLabels(v.data), summary: designSummary(v.data), rulesVersion: DESIGN_RULES_VERSION, ai: deps.assistant.ai,
  });
  const invalid = (check: DesignCheck, extra: { code: string; message: string; ids: string[] }[] = []) => {
    const all = [...extra, ...check.errors];
    return new ProblemError(422, "invalid-design", "This change does not fit", all.map((p) => p.message).join(" "), all.map((p) => ({ field: p.ids.join(",") || "design", code: p.code, message: p.message })));
  };
  const noStore = (res: Response) => res.setHeader("cache-control", "private, no-store");

  router.get("/v1/design-templates", requireRole("customer"), (_req, res) => {
    res.json({ templates: DESIGN_TEMPLATES.map((t) => ({ id: t.id, name: t.name, description: t.description, summary: designSummary(t.data) })) });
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
    let link: Design["link"] = null;
    if (body.propertyId) {
      if (!body.useReportData) throw new ProblemError(422, "consent-needed", "Your agreement is needed", "Using the report's rooms and findings in a design needs your agreement.", [{ field: "useReportData", code: "required", message: "Agree to use the report in this design." }]);
      const p = await deps.properties.get(body.propertyId);
      if (!p || p.data.createdBy !== actor.id) throw notFound(`Property ${body.propertyId}`);
      link = { propertyId: body.propertyId, consentAt: now() };
    }
    const next = applyDesignPatch(structuredClone(template.data), body.patch as DesignPatchOp[]);
    const made = await saveFirst(res, actor, { designId: `DES-${randomUUID()}`, title: body.title, template, link, next, source: body.request ? "PROMPT" : "TEMPLATE", summary: body.summary, request: body.request || null });
    noStore(res);
    res.status(201).json(made);
  });

  async function saveFirst(res: Response, actor: Actor, n: { designId: string; title: string; template: DesignTemplate; link: Design["link"]; next: ReturnType<typeof applyDesignPatch> } & Pick<DesignVersion, "source" | "summary" | "request">): Promise<DesignView> {
    const { designId, template } = n;
    const check = checkDesign(n.next.data, { base: template.data });
    if (n.next.problems.length || check.errors.length) throw invalid(check, n.next.problems);
    const at = now();
    const design: Design = { id: designId, ownerId: actor.id, title: n.title.trim(), status: "CONCEPT", link: n.link, latestVersion: 1, createdAt: at, updatedAt: at, state: "ACTIVE" };
    const version = { designId, ownerId: actor.id, version: 1, data: n.next.data, source: n.source, summary: `Started from “${template.name}”. ${n.summary}`.trim().slice(0, 400), request: n.request, createdBy: actor.id, createdAt: at };
    await deps.versions.save(versionKey(designId, 1), version, 0);
    await deps.designs.save(designId, design, 0, [newEvent("DesignCreated", "design", designId, { designId, template: template.id, linked: n.link !== null }, res.locals.correlationId)]);
    auditDetail(res, { action: "Design created", entityType: "design", entityId: designId });
    return view(design, version, check);
  }

  router.get("/v1/designs/:designId", requireRole("customer"), async (req, res) => {
    const d = (await own(res.locals.actor as Actor, param(req, "designId"))).data;
    const v = await versionOf(d, d.latestVersion);
    const base = v.version > 1 ? (await deps.versions.get(versionKey(d.id, v.version - 1)))?.data.data ?? null : null;
    noStore(res);
    res.json(view(d, v, checkDesign(v.data, { base })));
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
    await clearVersions(stored.data.id);
    await deps.designs.save(stored.id, { ...stored.data, state: "DELETED", link: null, updatedAt: now() }, stored.version, [newEvent("DesignDeleted", "design", stored.id, { designId: stored.id }, res.locals.correlationId)]);
    auditDetail(res, { action: "Design deleted by the owner", entityType: "design", entityId: stored.id });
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
    res.json(view(d, v, checkDesign(v.data)));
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
    const check = checkDesign(next.data, { base });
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
    const saved = a.ops.length ? await saveNext(res, stored, base.data, applyDesignPatch(base.data, a.ops), { source: a.by === "ai" ? "AI" : "PROMPT", summary: a.done.join(" ").slice(0, 400), request: message }) : null;
    noStore(res);
    res.json({ by: a.by, notes: a.notes || (saved ? "" : "There is nothing to change."), view: saved } satisfies DesignAnswer);
  });

  /** Starts a design from the customer's first message: picks the starting plan, then answers like any other message. */
  router.post("/v1/design-briefs", requireRole("customer"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const { brief } = parse(briefSchema, req.body);
    const read = readDesignBrief(brief, (t) => templateById(t)!.data);
    const template = templateById(read.templateId)!;
    const designId = `DES-${randomUUID()}`;
    // The rules' reading of a brief knows which words chose the plan; the assistant is asked only when words are left.
    const a = read.result.notUnderstood.length && deps.assistant.ai
      ? await deps.assistant.answer({ designId, userId: actor.id, data: template.data, message: brief })
      : { by: "rules" as const, ops: read.result.ops, done: read.result.done, notes: requestNotes(read.result) };
    const next = applyDesignPatch(structuredClone(template.data), a.ops);
    const made = await saveFirst(res, actor, { designId, title: read.title, template, link: null, next, source: a.by === "ai" ? "AI" : "PROMPT", summary: a.done.join(" "), request: brief });
    noStore(res);
    res.status(201).json({ by: a.by, notes: [read.templateNote, a.notes].filter(Boolean).join("\n"), view: made } satisfies DesignAnswer);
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
