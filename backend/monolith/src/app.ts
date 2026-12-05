import express, { type Express } from "express";
import type pg from "pg";
import type { Config } from "./config.ts";
import type { ChecklistItem, InspectionJob } from "./domain/inspection.ts";
import type { OpsJob } from "./domain/operations.ts";
import type { PropertyWorkspace } from "./domain/property.ts";
import { authenticate, correlationId, errorHandler, idempotency, notFoundHandler, requestLog } from "./http/middleware.ts";
import { evidenceRouter, type EvidenceRecord } from "./modules/evidence/evidence-module.ts";
import { inspectionRouter } from "./modules/inspection/inspection-module.ts";
import { intelligenceRouter, type AiRequestLog } from "./modules/intelligence/intelligence-module.ts";
import { registerNotifications } from "./modules/notifications/notifications-module.ts";
import { operationsRouter } from "./modules/operations/operations-module.ts";
import { propertyRouter, type PropertyRecord } from "./modules/property/property-module.ts";
import { EventBus, KafkaPublisherNotConfigured, NoopPublisher } from "./platform/events.ts";
import type { Integrations } from "./platform/integrations.ts";
import { OutboxRelay } from "./platform/outbox-relay.ts";
import { MemoryOutbox, MemoryStore, PgOutbox, PgStore, type AggregateStore, type Outbox } from "./platform/store.ts";
import inspectionFixture from "./fixtures/sample-inspection.json" with { type: "json" };
import operationsFixture from "./fixtures/sample-operations.json" with { type: "json" };
import workspaceFixture from "./fixtures/sample-workspace.json" with { type: "json" };

type DraftData = Parameters<typeof inspectionRouter>[0]["drafts"] extends AggregateStore<infer D> ? D : never;

export type Stores = {
  properties: AggregateStore<PropertyRecord>;
  workspaces: AggregateStore<PropertyWorkspace>;
  inspectionJobs: AggregateStore<InspectionJob>;
  drafts: AggregateStore<DraftData>;
  opsJobs: AggregateStore<OpsJob>;
  evidence: AggregateStore<EvidenceRecord>;
  outbox: Outbox;
  logAi: (entry: AiRequestLog) => Promise<void>;
};

export function memoryStores(): Stores & { aiLog: AiRequestLog[] } {
  const outbox = new MemoryOutbox();
  const aiLog: AiRequestLog[] = [];
  return {
    properties: new MemoryStore(outbox),
    workspaces: new MemoryStore(outbox),
    inspectionJobs: new MemoryStore(outbox),
    drafts: new MemoryStore(outbox),
    opsJobs: new MemoryStore(outbox),
    evidence: new MemoryStore(outbox),
    outbox,
    aiLog,
    logAi: async (entry) => {
      aiLog.push(entry);
    },
  };
}

export function postgresStores(pool: pg.Pool): Stores {
  return {
    properties: new PgStore(pool, "property.properties"),
    workspaces: new PgStore(pool, "reports.workspaces"),
    inspectionJobs: new PgStore(pool, "inspection.jobs"),
    drafts: new PgStore(pool, "inspection.drafts"),
    opsJobs: new PgStore(pool, "operations.jobs"),
    evidence: new PgStore(pool, "evidence.items"),
    outbox: new PgOutbox(pool),
    logAi: async (e) => {
      await pool.query(
        "insert into intelligence.ai_requests (feature, provider, model, prompt_version, input_tokens, output_tokens, latency_ms, status, property_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [e.feature, e.provider, e.model, e.promptVersion, e.inputTokens, e.outputTokens, e.latencyMs, e.status, e.propertyId],
      );
    },
  };
}

/** Loads the sample property, jobs and checklist if they are not there yet. */
export async function seedSampleData(stores: Stores): Promise<void> {
  const workspace = workspaceFixture as unknown as PropertyWorkspace;
  if (!(await stores.workspaces.get(workspace.property.id))) await stores.workspaces.save(workspace.property.id, workspace, 0);
  for (const job of (operationsFixture as unknown as { jobs: OpsJob[] }).jobs) {
    if (!(await stores.opsJobs.get(job.id))) await stores.opsJobs.save(job.id, job, 0);
  }
  for (const job of (inspectionFixture as unknown as { jobs: InspectionJob[] }).jobs) {
    if (!(await stores.inspectionJobs.get(job.id))) await stores.inspectionJobs.save(job.id, job, 0);
  }
}

export const checklist = (inspectionFixture as unknown as { checklist: ChecklistItem[] }).checklist;

export function createApp(config: Config, stores: Stores, integrations: Integrations): { app: Express; relay: OutboxRelay; bus: EventBus } {
  const bus = new EventBus(config.eventBroker.brokers ? new KafkaPublisherNotConfigured() : new NoopPublisher());
  registerNotifications(bus, integrations.notifier);
  const relay = new OutboxRelay(stores.outbox, bus);

  const app = express();
  app.disable("x-powered-by");
  app.use(correlationId);
  app.use(requestLog);
  app.use(express.json({ limit: "256kb" }));

  app.get("/healthz", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/readyz", async (_req, res) => {
    try {
      await stores.outbox.pending(1);
      res.json({ status: "ready", storage: config.storage });
    } catch {
      res.status(503).json({ status: "not-ready" });
    }
  });

  app.use(authenticate(config));
  app.use(idempotency());
  app.use(propertyRouter({ properties: stores.properties, workspaces: stores.workspaces }));
  app.use(inspectionRouter({ jobs: stores.inspectionJobs, drafts: stores.drafts, checklist, opsJobs: stores.opsJobs }));
  app.use(operationsRouter({ jobs: stores.opsJobs }));
  app.use(evidenceRouter({ evidence: stores.evidence, storage: integrations.storage }));
  app.use(intelligenceRouter({ workspaces: stores.workspaces, llm: integrations.llm, log: stores.logAi }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, relay, bus };
}
