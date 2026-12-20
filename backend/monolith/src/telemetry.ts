// OpenTelemetry for the API (SSOT 66–67): traces for HTTP, Express and PostgreSQL, plus metrics, sent over OTLP to
// any backend (Grafana, Jaeger, Honeycomb, Datadog, an OpenTelemetry Collector…). Vendor-neutral by design.
//
// Loaded before the app: `node --import ./dist/backend/monolith/src/telemetry.js dist/backend/monolith/src/server.js`.
// Off unless OTEL_EXPORTER_OTLP_ENDPOINT is set. Standard variables apply: OTEL_SERVICE_NAME (default pi-api),
// OTEL_EXPORTER_OTLP_HEADERS (for a hosted backend's key — keep it in a secret), OTEL_TRACES_SAMPLER(_ARG).
// Request and response bodies are never recorded (they can hold personal data).
import { register } from "node:module";

const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;

if (endpoint && process.env.NODE_ENV !== "test") {
  // ESM modules (express, pg) can only be instrumented through this loader hook, registered before they load.
  register("@opentelemetry/instrumentation/hook.mjs", import.meta.url);

  const { NodeSDK } = await import("@opentelemetry/sdk-node");
  const { PeriodicExportingMetricReader } = await import("@opentelemetry/sdk-metrics");
  const { OTLPTraceExporter } = await import("@opentelemetry/exporter-trace-otlp-http");
  const { OTLPMetricExporter } = await import("@opentelemetry/exporter-metrics-otlp-http");
  const { HttpInstrumentation } = await import("@opentelemetry/instrumentation-http");
  const { ExpressInstrumentation } = await import("@opentelemetry/instrumentation-express");
  const { PgInstrumentation } = await import("@opentelemetry/instrumentation-pg");

  process.env.OTEL_SERVICE_NAME ??= "pi-api";
  const sdk = new NodeSDK({
    traceExporter: new OTLPTraceExporter(),
    metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter(), exportIntervalMillis: 30_000 })],
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (req) => req.url === "/healthz" || req.url === "/readyz",
        // A shared Passport link carries its secret in the path: keep it out of traces.
        requestHook: (span, req) => {
          const url = "url" in req && typeof req.url === "string" ? req.url : "";
          if (url.startsWith("/v1/shared/passport/")) {
            const safe = url.replace(/^(\/v1\/shared\/passport\/)[^/?#]+/, "$1:token");
            span.setAttribute("http.target", safe);
            span.setAttribute("url.path", safe);
            span.updateName("GET /v1/shared/passport/:token");
          }
        },
      }),
      new ExpressInstrumentation(),
      // Statement text only, never the parameter values.
      new PgInstrumentation({ enhancedDatabaseReporting: false }),
    ],
  });
  sdk.start();
  console.log(JSON.stringify({ level: "info", msg: "telemetry on", endpoint, service: process.env.OTEL_SERVICE_NAME }));

  const stop = () => void sdk.shutdown().catch(() => undefined);
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
