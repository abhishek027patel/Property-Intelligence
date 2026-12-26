import { Router } from "express";
import { z } from "zod";
import { aiUsage, analytics, type AiCall } from "../../domain/analytics.ts";
import { PRODUCTS, type OpsJob } from "../../domain/operations.ts";
import { defaultSettings, settingsProblems, withDefaults, type PlatformSettings } from "../../domain/settings.ts";
import type { SupportCase } from "../../domain/support.ts";
import type { Config } from "../../config.ts";
import { parse, requirePermission, type Actor } from "../../http/middleware.ts";
import { ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import type { Cache } from "../../platform/cache.ts";
import type { Integrations, Service } from "../../platform/integrations.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";
import type { PaymentRecord } from "../payments/payments-module.ts";
import type { PropertyRecord } from "../property/property-module.ts";
import { SITE_CACHE } from "../site/site-module.ts";

/** W3 management (SSOT 140.5): analytics, AI usage and cost, settings, integrations status. */

export const SETTINGS_ID = "platform";

type Deps = {
  config: Config;
  integrations: Integrations;
  settings: AggregateStore<PlatformSettings>;
  cache: Cache;
  properties: AggregateStore<PropertyRecord>;
  jobs: AggregateStore<OpsJob>;
  payments: AggregateStore<PaymentRecord>;
  cases: AggregateStore<SupportCase>;
  aiCalls: () => Promise<AiCall[]>;
};

export async function currentSettings(store: AggregateStore<PlatformSettings>): Promise<{ data: PlatformSettings; version: number }> {
  const s = await store.get(SETTINGS_ID);
  return s ? { data: withDefaults(s.data), version: s.version } : { data: defaultSettings(), version: 0 };
}

/** An ISO time, stored in the one UTC form the rules compare as text. */
const isoTime = z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), "Not a time.").transform((v) => new Date(v).toISOString());

/** The same body as document-service's settings endpoint. Fields left out keep their current values (older clients). */
const settingsSchema = z.object({
  products: z.array(z.object({
    name: z.string().trim().max(60),
    priceInr: z.number().int(),
    description: z.string().trim().max(400),
    available: z.boolean(),
    siteVisit: z.boolean().optional(),
    cityPrices: z.array(z.object({ city: z.string().trim().max(60), priceInr: z.number().int() })).max(50).optional(),
  })).max(20),
  aiPrices: z.array(z.object({ provider: z.string().trim().min(1).max(40), model: z.string().trim().min(1).max(120), inputPerMillionInr: z.number().min(0).max(1_000_000), outputPerMillionInr: z.number().min(0).max(1_000_000) })).max(50),
  policies: z.object({ termsVersion: z.string().trim(), privacyNoticeVersion: z.string().trim(), reviewedByCounsel: z.boolean() }).optional(),
  offers: z.array(z.object({
    id: z.string().trim().min(1).max(40),
    label: z.string().trim().max(60),
    code: z.string().max(20).nullable().transform((c) => (c === null ? null : c.trim().toUpperCase() || null)),
    kind: z.enum(["PERCENT", "FLAT"]),
    value: z.number().int(),
    products: z.array(z.string().trim().max(60)).max(20),
    cities: z.array(z.string().trim().max(60)).max(50),
    validFrom: isoTime.nullable(),
    validTo: isoTime.nullable(),
    maxUses: z.number().int().nullable(),
    active: z.boolean(),
  })).max(100).optional(),
  cities: z.array(z.string().trim().max(60)).max(50).optional(),
  announcement: z.object({ text: z.string().trim().max(400), tone: z.enum(["info", "warning"]), active: z.boolean(), startsAt: isoTime.nullable(), endsAt: isoTime.nullable() }).nullable().optional(),
  features: z.object({ bookings: z.boolean(), onlinePayments: z.boolean(), assistant: z.boolean(), documentUploads: z.boolean() }).partial().optional(),
});

/** The settings to save: the body, with what it leaves out taken from the current settings. */
function merged(body: z.infer<typeof settingsSchema>, current: PlatformSettings): Omit<PlatformSettings, "updatedAt" | "updatedBy"> {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return {
    products: body.products.map((p) => {
      const was = current.products.find((c) => same(c.name, p.name));
      return {
        name: p.name, description: p.description, priceInr: p.priceInr, available: p.available,
        siteVisit: p.siteVisit ?? was?.siteVisit ?? PRODUCTS[p.name]?.siteVisit ?? true,
        cityPrices: p.cityPrices ?? was?.cityPrices ?? [],
      };
    }),
    offers: body.offers ?? current.offers,
    cities: body.cities ?? current.cities,
    announcement: body.announcement === undefined ? current.announcement : body.announcement,
    features: { ...current.features, ...(body.features ?? {}) },
    aiPrices: body.aiPrices,
    policies: body.policies ?? current.policies,
  };
}

function range(q: Record<string, unknown>): { from: string | null; to: string | null } {
  const d = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
  return { from: d(q.from), to: d(q.to) };
}

export function managementRouter(deps: Deps) {
  const router = Router();

  /** Products and prices for booking (any signed-in user). */
  router.get("/v1/products", async (_req, res) => {
    res.json((await currentSettings(deps.settings)).data.products.filter((p) => p.available));
  });

  router.get("/v1/admin/settings", requirePermission("settings.manage"), async (_req, res) => {
    const s = await currentSettings(deps.settings);
    res.setHeader("etag", `"${s.version}"`);
    res.json(s.data);
  });

  router.put("/v1/admin/settings", requirePermission("settings.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const current = await currentSettings(deps.settings);
    const ifMatch = Number(/^"?(\d+)"?$/.exec(req.header("if-match") ?? "")?.[1] ?? NaN);
    if (ifMatch !== current.version) throw new ProblemError(412, "stale", "Settings changed since you opened them", "Reload and try again.");
    const body = parse(settingsSchema, req.body);
    const next: PlatformSettings = { ...merged(body, current.data), updatedAt: new Date().toISOString(), updatedBy: actor.name };
    const problems = settingsProblems(next);
    if (problems.length) throw new ProblemError(422, "invalid-settings", "Settings are not valid", problems[0], problems.map((message) => ({ field: "settings", code: "invalid", message })));
    const saved = await deps.settings.save(SETTINGS_ID, next, current.version);
    await deps.cache.drop(SITE_CACHE);
    auditDetail(res, { action: "Platform settings changed", entityType: "settings", entityId: SETTINGS_ID, before: { products: current.data.products, aiPrices: current.data.aiPrices.length }, after: { products: next.products, aiPrices: next.aiPrices.length } });
    res.setHeader("etag", `"${saved.version}"`);
    res.json(saved.data);
  });

  router.get("/v1/admin/analytics", requirePermission("analytics.view"), async (req, res) => {
    const { from, to } = range(req.query);
    // Only the period asked for, a page at a time, so that other requests are answered in between.
    const since = (field: string) => (from ? { field, at: from } : undefined);
    const [properties, jobs, payments, cases] = await Promise.all([
      findEvery(deps.properties, {}, since("createdAt")), findEvery(deps.jobs, {}, since("requestedAt")), findEvery(deps.payments, {}, since("recordedAt")), findEvery(deps.cases, { kind: "DISPUTE" }, since("createdAt")),
    ]);
    res.json({
      from, to,
      ...analytics({
        propertiesCreatedAt: properties.filter((p) => !p.data.mergedInto).map((p) => p.data.createdAt),
        jobs: jobs.map((j) => j.data),
        payments: payments.map((p) => ({ jobId: p.data.jobId, kind: p.data.kind, amountInr: p.data.amountInr, recordedAt: p.data.recordedAt })),
        cases: cases.map((c) => c.data),
        from, to,
      }),
    });
  });

  router.get("/v1/admin/ai-usage", requirePermission("settings.manage", "integrations.view"), async (req, res) => {
    const { from, to } = range(req.query);
    const [calls, settings] = await Promise.all([deps.aiCalls(), currentSettings(deps.settings)]);
    res.json({ from, to, ...aiUsage(calls, settings.data.aiPrices, from, to), pricesSetFor: settings.data.aiPrices.length });
  });

  /** What is connected, without any secret (SSOT 140.5 "integrations status"). */
  router.get("/v1/admin/integrations", requirePermission("integrations.view"), async (_req, res) => {
    const c = deps.config;
    const i = deps.integrations;
    // `pausedUntil`: this copy of the API is not calling the service for now, because it keeps failing.
    const pausedUntil = (area: string) => i.breakers?.[area as Service]?.pausedUntil ?? null;
    const push = c.push?.provider ?? null, scanner = i.scanner?.provider ?? "not-configured";
    res.json([
      { area: "Sign-in", provider: c.authMode === "oidc" ? "Keycloak (OIDC)" : c.authMode, configured: c.authMode === "oidc", detail: c.authMode === "oidc" ? [c.oidc.staffIssuer ? "staff realm" : null, c.oidc.customerIssuer ? "customer realm" : null, c.oidc.partnerIssuer ? "partner realm" : null].filter(Boolean).join(", ") : "Development headers — not for real users" },
      { area: "Database", provider: c.storage, configured: c.storage === "postgres", detail: c.storage === "postgres" ? "PostgreSQL" : "In memory — data is lost on restart" },
      { area: "File storage", provider: i.storage.provider, configured: i.storage.provider !== "none", detail: i.storage.provider === "local" ? "This server's disk — back it up" : i.storage.provider === "s3" ? `S3-compatible bucket ${c.objectStorage.bucket ?? ""}` : "Uploads disabled" },
      { area: "AI model", provider: c.llm.provider ?? "none", configured: c.llm.provider !== null, detail: c.llm.provider ? `Model ${c.llm.model ?? "?"}${c.llm.baseUrl ? ` at ${new URL(c.llm.baseUrl).host}` : ""}` : "Assistant answers prepared sample questions only" },
      { area: "Online payment", provider: i.payments.provider, configured: i.payments.provider !== "none", detail: i.payments.provider === "none" ? "Operations record payments manually" : "Payment links + signed webhook" },
      { area: "Email", provider: c.notifications.email.provider ?? "none", configured: c.notifications.email.provider !== null, detail: c.notifications.email.provider ? `From ${c.notifications.email.from}` : "Messages are logged, not sent" },
      { area: "WhatsApp", provider: c.notifications.whatsapp.provider ?? "none", configured: c.notifications.whatsapp.provider !== null, detail: c.notifications.whatsapp.provider ? "Approved templates, opt-in customers only" : "Not sent" },
      { area: "Event broker", provider: c.eventBroker.brokers ? "Kafka" : "in-process", configured: true, detail: c.eventBroker.brokers ? "Transactional outbox → Kafka" : "Transactional outbox, in-process delivery" },
      { area: "Phone notifications", provider: push ?? "none", configured: push !== null, detail: push ? "Through Expo to Android and iPhone" : "Logged, not sent" },
      { area: "Staff accounts", provider: i.staff?.configured ? "Keycloak" : "none", configured: i.staff?.configured ?? false, detail: i.staff?.configured ? "Invited and changed on the Staff page" : "Managed in Keycloak itself" },
      { area: "Virus check", provider: scanner, configured: scanner === "clamav", detail: scanner === "clamav" ? "Every uploaded file is checked before use" : "Uploads are not checked for viruses" },
    ].map((row) => ({ ...row, pausedUntil: pausedUntil(row.area) })));
  });

  return router;
}

