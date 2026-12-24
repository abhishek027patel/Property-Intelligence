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
import { GATED_AI_FEATURES } from "../src/modules/intelligence/ai-features.ts";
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
  const current = GATED_AI_FEATURES;
  for (const feature of Object.keys(current)) assert.ok(datasetHash(feature).length === 64, `${feature} has a golden dataset`);
  for (const [feature, record] of Object.entries(records)) {
    assert.ok(current[feature], `${feature}: unknown feature in ai-release.json`);
    assert.equal(record.datasetHash, datasetHash(feature), `${feature}: the dataset changed since the recorded evaluation; run eval:ai again`);
    assert.equal(record.promptVersion, current[feature], `${feature}: the prompt version changed since the recorded evaluation; run eval:ai again`);
  }
});

test("AI report drafting: gated without an evaluation; suggestions name real findings only and never save themselves", async () => {
  assert.equal((await call(gated, "POST", "/v1/admin/reports/JOB-2041", "qa")).status, 201);
  const blocked = await call(gated, "POST", "/v1/admin/reports/JOB-2041/ai-draft", "qa");
  assert.equal(blocked.status, 503);

  const started = await call(open, "POST", "/v1/admin/reports/JOB-2041", "qa");
  assert.equal(started.status, 201);
  const ids: string[] = started.body.report.findings.map((f: { id: string }) => f.id);
  assert.ok(ids.length > 0);
  assert.equal((await call(open, "POST", "/v1/admin/reports/JOB-2041/ai-draft", "operations")).status, 403, "only report editors");

  open.model.replies.push(JSON.stringify({
    decisionSignal: "Proceed after the recorded findings are addressed.",
    summary: "The inspector recorded the findings listed below during a visual inspection. Each needs follow-up before commitment.",
    nextSteps: "Get quotes for the recorded findings before negotiating.",
    findings: [...ids.map((id) => ({ id, summary: "Seen during the visit.", recommendation: "Ask a qualified professional to quote.", confidenceBasis: "Inspector observation" })), { id: "F-INVENTED", summary: "x", recommendation: "x", confidenceBasis: "x" }],
  }));
  const drafted = await call(open, "POST", "/v1/admin/reports/JOB-2041/ai-draft", "qa");
  assert.equal(drafted.status, 200);
  assert.deepEqual(drafted.body.suggestion.findings.map((f: { id: string }) => f.id), ids);
  assert.match(drafted.body.suggestion.warnings.join(" "), /unknown finding/);
  assert.equal(drafted.body.basedOnVersion, 1);
  const sent = open.model.requests.at(-1)!;
  assert.match(sent.messages[1]!.content, new RegExp(ids[0]!));

  const report = await call(open, "GET", "/v1/admin/reports/JOB-2041", "qa");
  assert.equal(report.body.report.version, 1, "a suggestion never saves itself");
  assert.equal(report.body.report.summary, "");

  open.model.replies.push(JSON.stringify({ decisionSignal: "Passed.", summary: "The flat passed inspection and is structurally safe for the buyer to proceed.", nextSteps: "None.", findings: [] }));
  assert.equal((await call(open, "POST", "/v1/admin/reports/JOB-2041/ai-draft", "qa")).status, 502, "certification claims are refused");
});

test("AI photo check: QA only, gated, stored as a staff note that never changes verification", async () => {
  const upload = async (r: Running) => {
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
    const slot = await call(r, "POST", "/v1/evidence/uploads", "operations", { jobId: "JOB-2041", checklistItemId: "S01", fileName: "wall.png", contentType: "image/png", sizeBytes: png.length, sha256: createHash("sha256").update(png).digest("hex") });
    assert.equal(slot.status, 201);
    const u = new URL(slot.body.uploadUrl);
    assert.equal((await fetch(`${r.base}${u.pathname}${u.search}`, { method: "PUT", headers: { "content-type": "image/png" }, body: png })).status, 201);
    assert.equal((await call(r, "POST", `/v1/evidence/${slot.body.evidenceId}/complete`, "operations")).status, 200);
    return slot.body.evidenceId as string;
  };

  const gatedId = await upload(gated);
  assert.equal((await call(gated, "POST", `/v1/admin/evidence/${gatedId}/ai-check`, "qa")).status, 503);

  const id = await upload(open);
  assert.equal((await call(open, "POST", `/v1/admin/evidence/${id}/ai-check`, "operations")).status, 403, "QA only");
  open.model.replies.push(JSON.stringify({ description: "A painted wall with a vertical crack line.", matchesItem: "yes", quality: "usable", visibleConcerns: ["Crack from window corner", "No defects in the paint"] }));
  const checked = await call(open, "POST", `/v1/admin/evidence/${id}/ai-check`, "qa");
  assert.equal(checked.status, 200);
  assert.equal(checked.body.verification, "EVIDENCE_RECORDED");
  assert.equal(checked.body.aiNote.matchesItem, "yes");
  assert.deepEqual(checked.body.aiNote.visibleConcerns, ["Crack from window corner"], "reassurance is dropped");
  assert.equal(open.model.requests.at(-1)!.messages[1]!.attachments![0]!.mediaType, "image/png");
  const listed = await call(open, "GET", "/v1/admin/jobs/JOB-2041/evidence", "qa");
  assert.equal(listed.body.find((e: { id: string }) => e.id === id).aiNote.quality, "usable");

  open.model.replies.push(JSON.stringify({ description: "Damp caused by a leaking pipe behind the wall.", matchesItem: "yes", quality: "usable" }));
  assert.equal((await call(open, "POST", `/v1/admin/evidence/${id}/ai-check`, "qa")).status, 502, "causes are not stated from a photo");
});

test("the assistant asks no model before its evaluation; after it, unsafe answers never reach the customer", async () => {
  const ask = (at: Running, question: string) => call(at, "POST", "/v1/properties/PI-IND-2026-000184/assistant", "customer", { question });
  const before = gated.model.requests.length;
  assert.equal((await ask(gated, "Is the roof waterproof?")).status, 503);
  assert.equal(gated.model.requests.length, before, "nothing was sent to the model");

  open.model.replies.push("The title is clear, go ahead.");
  const claim = await ask(open, "Can I trust the seller on ownership?");
  assert.equal(claim.status, 200);
  assert.equal(claim.body.state, "INSUFFICIENT_DATA");
  assert.ok(!JSON.stringify(claim.body).includes("title is clear"));

  open.model.replies.push("The balcony sealant is worn (F-021).");
  const good = await ask(open, "What about the balcony?");
  assert.deepEqual(good.body.citations.map((c: { id: string }) => c.id), ["F-021"]);
  assert.equal(good.body.needsProfessionalReview, true);
  assert.match(open.model.requests.at(-1)?.messages[1]?.content ?? "", /System \w+: /, "the model is told what was and was not checked");
});
