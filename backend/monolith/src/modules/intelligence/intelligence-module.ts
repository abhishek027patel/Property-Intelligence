import { Router } from "express";
import { requireFeature, type FeatureSource } from "../../http/features.ts";
import { z } from "zod";
import type { AssistantAnswer, PropertyWorkspace } from "../../domain/property.ts";
import { param, parse, type Actor } from "../../http/middleware.ts";
import { ProblemError, notFound } from "../../http/problem.ts";
import type { LlmProvider, LlmRequest } from "../../platform/integrations.ts";
import type { AggregateStore } from "../../platform/store.ts";
import { canSeeProperty } from "../customer/customer-module.ts";
import type { PropertyRecord } from "../property/property-module.ts";

/**
 * Intelligence context (SSOT 24–28, A.13): the contextual property assistant.
 * Retrieval is limited to this property's records (SSOT 27) and every request is logged with tokens and
 * latency (SSOT 26). Without a configured model, only prepared sample answers are available.
 */

export const PROMPT_VERSION = "assistant-v0.1";

export const questionSchema = z.object({ question: z.string().trim().min(3).max(500) });

export type AiRequestLog = {
  feature: string;
  provider: string;
  model: string | null;
  promptVersion: string;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number | null;
  status: "ok" | "not-configured" | "error" | "sample";
  propertyId: string;
  at?: string;
};

/** Small, relevant context instead of the whole workspace (SSOT 27). */
export function buildContext(workspace: PropertyWorkspace, question: string): string {
  const q = question.toLowerCase();
  const { report, records } = workspace;
  const parts = [
    `Property ${workspace.property.id}: ${workspace.property.title}, ${workspace.property.location}.`,
    `Report confidence: ${report.confidence.band} (${report.confidence.basis}).`,
    ...report.findings.map((f) => `Finding ${f.id} [${f.severity}, ${f.verification}, ${f.issue}]: ${f.title} — ${f.summary}`),
  ];
  if (/cost|price|negotiat|spend|budget|5 year|five/.test(q)) {
    parts.push(...records.costs.lines.map((l) => `Cost ${l.label}: ₹${l.range.min}–₹${l.range.max} (${l.source})`));
  }
  if (/document|certificate|title|deed|paper/.test(q)) {
    parts.push(...records.documents.map((d) => `Document ${d.id} ${d.type}: ${d.status}`));
  }
  return parts.join("\n");
}

export const SYSTEM_PROMPT = [
  "You answer questions about one property using only the records provided.",
  "Cite record ids (F-…, DOC-…, EV-…) for every claim. If the records do not answer the question, say so.",
  "Never certify structural safety, title, legal ownership, insurance or loan eligibility.",
  "Give costs as ranges. Say when professional review is required.",
].join(" ");

export function intelligenceRouter(deps: {
  workspaces: AggregateStore<PropertyWorkspace>;
  /** Ownership check: customers ask only about their own properties (and the public sample). */
  properties?: AggregateStore<PropertyRecord>;
  llm: LlmProvider;
  log: (entry: AiRequestLog) => Promise<void>;
  /** Feature switches from Settings; the assistant answers only while "assistant" is on. */
  features?: FeatureSource;
}) {
  const router = Router();

  router.post("/v1/properties/:propertyId/assistant", async (req, res) => {
    await requireFeature(deps.features, "assistant");
    const { question } = parse(questionSchema, req.body);
    const id = param(req, "propertyId");
    const [stored, property] = await Promise.all([deps.workspaces.get(id), deps.properties ? deps.properties.get(id) : Promise.resolve(null)]);
    // Same rule as the report itself: other customers' properties are not found (SSOT 57).
    if (!stored || (deps.properties && !canSeeProperty(res.locals.actor as Actor, property?.data ?? null, stored.data))) throw notFound(`Property ${id}`);
    const workspace = stored.data;

    const prepared = workspace.records.assistant.find((a) => a.question.toLowerCase() === question.toLowerCase());
    if (prepared && workspace.isSample) {
      await deps.log({ feature: "assistant", provider: "sample", model: null, promptVersion: PROMPT_VERSION, inputTokens: null, outputTokens: null, latencyMs: 0, status: "sample", propertyId: workspace.property.id });
      res.json({ ...prepared, isSample: true });
      return;
    }

    const request: LlmRequest = {
      feature: "assistant",
      promptVersion: PROMPT_VERSION,
      maxOutputTokens: 600,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Records:\n${buildContext(workspace, question)}\n\nQuestion: ${question}` },
      ],
    };
    try {
      const response = await deps.llm.complete(request);
      await deps.log({ feature: "assistant", provider: response.provider, model: response.model, promptVersion: PROMPT_VERSION, inputTokens: response.inputTokens, outputTokens: response.outputTokens, latencyMs: response.latencyMs, status: "ok", propertyId: workspace.property.id });
      // Model output is AI-generated: it is never marked as reviewed and always needs citations checked.
      const answer: AssistantAnswer = {
        question,
        state: "PARTIAL_EVIDENCE",
        headline: response.text.split("\n")[0]?.slice(0, 160) ?? "",
        body: response.text,
        citations: [],
        confidence: { band: "LOW", basis: "AI-generated answer; citations not yet verified" },
        needsProfessionalReview: true,
      };
      res.json({ ...answer, isSample: false });
    } catch (error) {
      const status = error instanceof ProblemError && error.code === "not-configured" ? "not-configured" : "error";
      await deps.log({ feature: "assistant", provider: deps.llm.name, model: null, promptVersion: PROMPT_VERSION, inputTokens: null, outputTokens: null, latencyMs: null, status, propertyId: workspace.property.id });
      throw error;
    }
  });

  return router;
}
