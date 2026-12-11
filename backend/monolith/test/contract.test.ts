// Contract test: the routes the monolith serves and the operations in the OpenAPI contract must
// match in both directions. Fails CI when either side drifts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp, memoryStores } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { createIntegrations } from "../src/platform/integrations.ts";

process.env.NODE_ENV = "test";

const here = dirname(fileURLToPath(import.meta.url));
const contractPath = join(here, "../../contracts/openapi/property-intelligence.v1.yaml");
const METHODS = new Set(["get", "post", "put", "patch", "delete"]);

/** Every optional route switched on, so the whole surface is visible. Values are test-only placeholders. */
const config: Config = {
  port: 0,
  storage: "memory",
  databaseUrl: null,
  authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [],
  seedSampleData: false,
  llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-contract-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null },
  paymentGateway: { provider: "razorpay", keyId: "rzp_test_placeholder", keySecret: "test-only", webhookSecret: "test-only" },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
};

/** "METHOD /path/{param}" for every operation under `paths:` (indentation-based; no YAML dependency). */
export function contractOperations(yaml: string): Set<string> {
  const ops = new Set<string>();
  let inPaths = false;
  let current: string | null = null;
  for (const line of yaml.split("\n")) {
    if (/^\S/.test(line)) {
      inPaths = line.startsWith("paths:");
      current = null;
      continue;
    }
    if (!inPaths) continue;
    const path = /^ {2}(\/\S*):\s*$/.exec(line);
    if (path) {
      current = path[1] ?? null;
      continue;
    }
    const method = /^ {4}([a-z]+):/.exec(line);
    const verb = method?.[1];
    if (current && verb && METHODS.has(verb)) ops.add(`${verb.toUpperCase()} ${current}`);
  }
  return ops;
}

type Layer = { route?: { path: string | string[]; methods: Record<string, boolean> }; handle?: { stack?: Layer[] } };

/** "METHOD /path/{param}" for every route registered on the Express app, nested routers included. */
function appOperations(stack: Layer[]): Set<string> {
  const ops = new Set<string>();
  const walk = (layers: Layer[]) => {
    for (const layer of layers) {
      if (layer.route) {
        const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
        for (const p of paths) {
          for (const [m, on] of Object.entries(layer.route.methods)) {
            if (on && METHODS.has(m)) ops.add(`${m.toUpperCase()} ${p.replace(/:([A-Za-z0-9_]+)/g, "{$1}")}`);
          }
        }
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack);
      }
    }
  };
  walk(stack);
  return ops;
}

test("contract parser reads paths and methods", () => {
  const ops = contractOperations("paths:\n  /a/{id}:\n    get: { x: 1 }\n    put:\n      summary: y\n    parameters: []\ncomponents:\n  /not/a/path:\n    get: {}\n");
  assert.deepEqual([...ops].sort(), ["GET /a/{id}", "PUT /a/{id}"]);
});

test("API routes and the OpenAPI contract match in both directions", () => {
  const { app } = createApp(config, memoryStores(), createIntegrations(config));
  const router = (app as unknown as { router: { stack: Layer[] } }).router;
  const served = appOperations(router.stack);
  const documented = contractOperations(readFileSync(contractPath, "utf8"));

  assert.ok(served.size > 40, `expected to find the app's routes, found ${served.size}`);
  const missingInContract = [...served].filter((o) => !documented.has(o)).sort();
  const missingInCode = [...documented].filter((o) => !served.has(o)).sort();
  assert.deepEqual(
    { missingInContract, missingInCode },
    { missingInContract: [], missingInCode: [] },
    "Update backend/contracts/openapi/property-intelligence.v1.yaml or the routes so they agree",
  );
});
