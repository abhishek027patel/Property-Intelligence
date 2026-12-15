import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp, memoryStores, seedSampleData } from "../src/app.ts";
import type { Config } from "../src/config.ts";
import { createIntegrations, type LlmProvider, type LlmRequest } from "../src/platform/integrations.ts";
import { DOCUMENT_REVIEW_PROMPT_VERSION } from "../src/modules/intelligence/document-review.ts";
import type { ReleaseRecord } from "../src/domain/ai-evaluation.ts";
import { datasetHash } from "../scripts/ai-dataset.ts";

process.env.NODE_ENV = "test";

const baseConfig: Config = {
  port: 0,
  storage: "memory",
  databaseUrl: null,
  authMode: "dev-header",
  oidc: { staffIssuer: null, customerIssuer: null, audience: "pi-api", internalBaseUrl: null },
  corsOrigins: [],
  seedSampleData: true,
  llm: { provider: null, apiKey: null, model: null, baseUrl: null },
  objectStorage: { provider: "local", localDir: mkdtempSync(join(tmpdir(), "pi-review-")), publicBaseUrl: "http://storage.placeholder", signingKey: "test-only-signing-key", bucket: null, region: null, endpoint: null, accessKeyId: null, secretAccessKey: null, forcePathStyle: false },
  eventBroker: { brokers: null },
  paymentGateway: { provider: null, keyId: null, keySecret: null, webhookSecret: null },
  customerAppUrl: "http://localhost:3000",
  notifications: { email: { provider: null, apiKey: null, from: null }, whatsapp: { provider: null, token: null, phoneNumberId: null, apiVersion: null, language: null } },
};

/** A model stand-in: returns the next prepared reply and remembers what it was asked. */
class ScriptedModel implements LlmProvider {
  readonly name = "scripted";
  replies: string[] = [];
  requests: LlmRequest[] = [];
  async complete(request: LlmRequest) {
    this.requests.push(request);
    return { text: this.replies.shift() ?? "", provider: "scripted", model: "scripted-1", inputTokens: 100, outputTokens: 50, latencyMs: 5 };
  }
}

type Running = { base: string; server: Server; model: ScriptedModel; stores: ReturnType<typeof memoryStores> };

async function start(allowUnevaluated: boolean): Promise<Running> {
  const config: Config = { ...baseConfig, ai: { allowUnevaluated } };
  const stores = memoryStores();
  await seedSampleData(stores);
  const model = new ScriptedModel();
  const { app } = createApp(config, stores, { ...createIntegrations(config), llm: model });
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server, model, stores };
}

let gated: Running;
let open: Running;
before(async () => {
  gated = await start(false);
  open = await start(true);
});
after(() => {
  gated.server.close();
  open.server.close();
});

async function call(r: Running, method: string, path: string, role: string, body?: unknown, actor = `test-${role}`) {
  const res = await fetch(r.base + path, {
    method,
    headers: { "content-type": "application/json", "x-actor-role": role, "x-actor-id": actor, "idempotency-key": randomUUID() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

/** A customer uploads a document to one of their properties; returns its id and property. */
async function uploadDocument(r: Running, content: string): Promise<{ id: string; propertyId: string }> {
  const created = await call(r, "POST", "/v1/properties", "customer", { sourceMode: "address", source: `Flat ${randomUUID().slice(0, 8)}, Sahyadri Heights, Baner Road`, propertyType: "Apartment", intent: "Considering purchase", city: "Pune", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } }, "cust-review");
  assert.equal(created.status, 201);
  const propertyId = created.body.id as string;
  const bytes = Buffer.from(content);
  const slot = await call(r, "POST", `/v1/properties/${propertyId}/documents/uploads`, "customer", { type: "Sale deed", fileName: "deed.pdf", contentType: "application/pdf", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }, "cust-review");
  const u = new URL(slot.body.uploadUrl);
  assert.equal((await fetch(`${r.base}${u.pathname}${u.search}`, { method: "PUT", headers: { "content-type": "application/pdf" }, body: bytes })).status, 201);
  assert.equal((await call(r, "POST", `/v1/documents/${slot.body.documentId}/complete`, "customer", undefined, "cust-review")).status, 200);
  return { id: slot.body.documentId as string, propertyId };
}

const goodReply = JSON.stringify({
  summary: "A registered sale deed for Flat 402 in Sahyadri Heights, Pune, from Arvind Gokhale to Nandini Kulkarni in March 2019.",
  fields: [
    { key: "seller", value: "Shri Arvind Keshav Gokhale", page: 1, quote: "between Shri Arvind Keshav Gokhale" },
    { key: "registrationNumber", value: "HVL11-2417-2019", page: 2, quote: "Document Registration No. HVL11-2417-2019" },
  ],
  warnings: [],
});

test("without a passing evaluation the feature does not run (SSOT 25 release gate)", async () => {
  const doc = await uploadDocument(gated, "%PDF-1.4 gated");
  const res = await call(gated, "POST", `/v1/admin/documents/${doc.id}/ai-review`, "qa");
  assert.equal(res.status, 503);
  assert.equal(res.body.code ?? res.body.type?.split("/").pop(), "ai-not-released");
  assert.equal(gated.model.requests.length, 0, "the model is never called");
});

test("staff prepare an AI review; customers see it only once accepted, labelled as not a title review", async () => {
  const doc = await uploadDocument(open, "%PDF-1.4 sale deed");
  assert.equal((await call(open, "POST", `/v1/admin/documents/${doc.id}/ai-review`, "customer", undefined, "cust-review")).status, 403);

  open.model.replies.push(goodReply);
  const made = await call(open, "POST", `/v1/admin/documents/${doc.id}/ai-review`, "qa");
  assert.equal(made.status, 201);
  assert.equal(made.body.state, "AI_SUGGESTED");
  assert.equal(made.body.fields.length, 2);
  assert.equal(made.body.promptVersion, DOCUMENT_REVIEW_PROMPT_VERSION);
  const sent = open.model.requests.at(-1)!;
  assert.equal(sent.messages[1]?.attachments?.[0]?.mediaType, "application/pdf");
  assert.equal(Buffer.from(sent.messages[1]!.attachments![0]!.base64, "base64").toString(), "%PDF-1.4 sale deed");
  assert.ok(open.stores.aiLog.some((e) => e.feature === "document-review" && e.status === "ok"));

  const workspace = async () => (await call(open, "GET", `/v1/properties/${doc.propertyId}/documents`, "customer", undefined, "cust-review")).body.documents.find((d: { id: string }) => d.id === doc.id);
  assert.equal((await workspace()).aiSummary, undefined, "not shown before a person accepts it");

  const decide = (body: unknown) => call(open, "PUT", `/v1/admin/documents/${doc.id}/ai-review`, "qa", body);
  assert.equal((await decide({ decision: "accept", summary: "Registered sale deed; the title is clear and the flat is safe to buy." })).status, 422);
  const accepted = await decide({ decision: "accept", summary: "A registered sale deed for Flat 402, Sahyadri Heights, Pune, dated 14 March 2019." });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.state, "REVIEWED");
  assert.equal(accepted.body.reviewedBy.length > 0, true);
  assert.equal((await decide({ decision: "reject", note: "Changed my mind" })).status, 422, "a decided review is final");

  const shown = await workspace();
  assert.match(shown.aiSummary.summary, /Flat 402/);
  assert.match(shown.aiSummary.label, /not a legal title review/);
  assert.deepEqual(shown.aiSummary.fields.map((x: { label: string }) => x.label), ["Seller", "Registration number"]);
});

test("unusable model output is refused and logged, and a rejected review stays hidden", async () => {
  const doc = await uploadDocument(open, "%PDF-1.4 another deed");
  open.model.replies.push("Sorry, I cannot help with that.");
  const bad = await call(open, "POST", `/v1/admin/documents/${doc.id}/ai-review`, "qa");
  assert.equal(bad.status, 502);
  assert.ok(open.stores.aiLog.some((e) => e.feature === "document-review" && e.status === "error"));

  open.model.replies.push(JSON.stringify({ summary: "The title is clear and marketable for this flat in Pune.", fields: [] }));
  assert.equal((await call(open, "POST", `/v1/admin/documents/${doc.id}/ai-review`, "qa")).status, 502, "a title claim from the model is never stored");

  open.model.replies.push(goodReply);
  assert.equal((await call(open, "POST", `/v1/admin/documents/${doc.id}/ai-review`, "qa")).status, 201);
  assert.equal((await call(open, "PUT", `/v1/admin/documents/${doc.id}/ai-review`, "qa", { decision: "reject", note: "Details belong to another flat." })).body.state, "REJECTED");
  const listed = (await call(open, "GET", `/v1/properties/${doc.propertyId}/documents`, "customer", undefined, "cust-review")).body.documents.find((d: { id: string }) => d.id === doc.id);
  assert.equal(listed.aiSummary, undefined);
});

test("recorded evaluations match the current prompt and dataset (stale results fail CI)", () => {
  const records = JSON.parse(readFileSync(join(import.meta.dirname, "../../../packages/domain/src/ai-release.json"), "utf8")) as Record<string, ReleaseRecord>;
  const current: Record<string, string> = { "document-review": DOCUMENT_REVIEW_PROMPT_VERSION };
  for (const [feature, record] of Object.entries(records)) {
    assert.ok(current[feature], `${feature}: unknown feature in ai-release.json`);
    assert.equal(record.datasetHash, datasetHash(feature), `${feature}: the dataset changed since the recorded evaluation; run eval:ai again`);
    assert.equal(record.promptVersion, current[feature], `${feature}: the prompt version changed since the recorded evaluation; run eval:ai again`);
  }
});
