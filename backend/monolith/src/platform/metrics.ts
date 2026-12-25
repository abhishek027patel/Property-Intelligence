// Application metrics (no-op unless telemetry is on — see src/telemetry.ts). Attributes never carry personal data
// or property ids, only low-cardinality labels.
import { metrics, trace } from "@opentelemetry/api";
import type { AiRequestLog } from "../modules/intelligence/intelligence-module.ts";
import type { DomainEvent } from "./events.ts";

const meter = metrics.getMeter("pi-api");

const aiRequests = meter.createCounter("pi.ai.requests", { description: "AI model calls by feature, provider, model and outcome" });
const aiDuration = meter.createHistogram("pi.ai.duration", { description: "AI model call latency", unit: "ms" });
const aiTokens = meter.createCounter("pi.ai.tokens", { description: "AI tokens used, by direction" });
const domainEvents = meter.createCounter("pi.domain.events", {
  description: "Business events delivered from the outbox (bookings, payments, inspections, reports, disputes)",
});

const eventsGivenUp = meter.createCounter("pi.outbox.given_up", { description: "Events set aside after too many failed deliveries, by type (docs/operations/events.md)" });
export function recordEventGivenUp(event: DomainEvent): void {
  eventsGivenUp.add(1, { type: event.eventType });
}

const databaseUp = meter.createObservableGauge("pi.database.up", { description: "1 when the business area's database answers, 0 when not" });
let databases: { area: string; up: boolean }[] = [];
databaseUp.addCallback((result) => { for (const d of databases) result.observe(d.up ? 1 : 0, { area: d.area }); });
export function recordDatabases(state: { area: string; up: boolean }[]): void {
  databases = state;
}

const servicePaused = meter.createObservableGauge("pi.service.paused", { description: "1 while an outside service is not called because it keeps failing (circuit breaker), else 0" });
const paused = new Map<string, boolean>();
servicePaused.addCallback((result) => { for (const [service, on] of paused) result.observe(on ? 1 : 0, { service }); });
export function recordCircuit(service: string, on: boolean): void {
  paused.set(service, on);
}

const serverErrors = meter.createCounter("pi.http.server_errors", { description: "Requests that failed with an unexpected server error (500)" });
const clientErrors = meter.createCounter("pi.client.errors", { description: "Errors reported by the web apps' browsers, by app and kind" });

export function recordServerError(): void {
  serverErrors.add(1);
}

export function recordClientError(app: string, kind: string): void {
  clientErrors.add(1, { app, kind });
}

export function recordAiCall(entry: AiRequestLog): void {
  const attributes = { feature: entry.feature, provider: entry.provider, model: entry.model ?? "none", outcome: entry.status };
  aiRequests.add(1, attributes);
  if (entry.latencyMs !== null) aiDuration.record(entry.latencyMs, attributes);
  if (entry.inputTokens) aiTokens.add(entry.inputTokens, { ...attributes, direction: "input" });
  if (entry.outputTokens) aiTokens.add(entry.outputTokens, { ...attributes, direction: "output" });
}

export function recordDomainEvent(event: DomainEvent): void {
  domainEvents.add(1, { type: event.eventType });
}

/** Trace id of the current request, for joining logs and traces. Null when telemetry is off. */
export function currentTraceId(): string | null {
  const ctx = trace.getActiveSpan()?.spanContext();
  return ctx && trace.isSpanContextValid(ctx) ? ctx.traceId : null;
}
