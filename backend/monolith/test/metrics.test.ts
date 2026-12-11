import { test } from "node:test";
import assert from "node:assert/strict";
import { currentTraceId, recordAiCall, recordDomainEvent } from "../src/platform/metrics.ts";

test("metrics are safe no-ops when telemetry is off", () => {
  assert.equal(currentTraceId(), null);
  recordAiCall({ feature: "assistant", provider: "openai", model: null, promptVersion: "v", inputTokens: 10, outputTokens: null, latencyMs: 5, status: "ok", propertyId: "PI-BLR-2026-000001" });
  recordDomainEvent({ eventType: "ReportPublished" } as Parameters<typeof recordDomainEvent>[0]);
});
