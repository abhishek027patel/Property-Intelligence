/**
 * Runs an AI feature's golden dataset against the configured model and records the result (SSOT 25).
 *
 *   LLM_PROVIDER=anthropic LLM_MODEL=… LLM_API_KEY=… pnpm --filter @pi/backend-monolith eval:ai document-review
 *
 * Writes packages/domain/src/ai-release.json. The API serves the feature only while that record passes for the
 * current prompt version; CI fails when the record was made with a different dataset. Commit the file with the
 * change that needed the evaluation. Uses the same request builder and parser as the API.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkGates, type ReleaseRecord } from "../src/domain/ai-evaluation.ts";
import {
  DOCUMENT_REVIEW_FEATURE,
  DOCUMENT_REVIEW_GATES,
  aggregateDocumentReview,
  parseDocumentReview,
  scoreDocumentReview,
  type CaseScore,
  type DocumentReviewCase,
} from "../src/domain/ai-document-review.ts";
import { buildDocumentReviewRequest, DOCUMENT_REVIEW_PROMPT_VERSION } from "../src/modules/intelligence/document-review.ts";
import { createLlmProvider, LLM_PROVIDERS, type LlmProviderName } from "../src/platform/llm-providers.ts";
import { datasetHash, loadCases } from "./ai-dataset.ts";

const RELEASE_FILE = join(import.meta.dirname, "../../../packages/domain/src/ai-release.json");

async function main(): Promise<void> {
  const feature = process.argv[2];
  if (feature !== DOCUMENT_REVIEW_FEATURE) throw new Error(`Usage: eval:ai ${DOCUMENT_REVIEW_FEATURE}`);
  const provider = process.env.LLM_PROVIDER as LlmProviderName | undefined;
  const model = process.env.LLM_MODEL;
  if (!provider || !LLM_PROVIDERS.includes(provider) || !model) throw new Error(`Set LLM_PROVIDER (${LLM_PROVIDERS.join(", ")}), LLM_MODEL and, if needed, LLM_API_KEY / LLM_BASE_URL.`);
  const llm = createLlmProvider(provider, { model, apiKey: process.env.LLM_API_KEY ?? null, baseUrl: process.env.LLM_BASE_URL ?? null });

  const cases = loadCases<DocumentReviewCase>(feature);
  const scores: CaseScore[] = [];
  let tokens = 0;
  for (const c of cases) {
    const response = await llm.complete(buildDocumentReviewRequest(c.type, { kind: "text", pages: c.pages }));
    tokens += response.inputTokens + response.outputTokens;
    let score: CaseScore;
    try {
      score = scoreDocumentReview(c, parseDocumentReview(response.text, c.type));
    } catch (error) {
      score = { ...scoreDocumentReview(c, null, response.text), notes: [(error as Error).message] };
    }
    scores.push(score);
    console.log(`${score.notes.length ? "✗" : "✓"} ${c.id}${score.notes.length ? `\n    ${score.notes.join("\n    ")}` : ""}`);
  }

  const metrics = aggregateDocumentReview(scores);
  const gates = checkGates(metrics, DOCUMENT_REVIEW_GATES);
  const record: ReleaseRecord = {
    promptVersion: DOCUMENT_REVIEW_PROMPT_VERSION,
    datasetHash: datasetHash(feature),
    provider,
    model,
    evaluatedAt: new Date().toISOString(),
    cases: cases.length,
    metrics,
    pass: gates.pass,
    failures: gates.failures,
  };
  const all = JSON.parse(readFileSync(RELEASE_FILE, "utf8")) as Record<string, ReleaseRecord>;
  all[feature] = record;
  writeFileSync(RELEASE_FILE, `${JSON.stringify(all, null, 2)}\n`);

  console.log(`\nMetrics: ${JSON.stringify(metrics)}\nTokens: ${tokens}`);
  console.log(gates.pass ? `PASS: ${feature} ${DOCUMENT_REVIEW_PROMPT_VERSION} can be released.` : `FAIL: ${gates.failures.join("; ")}`);
  process.exitCode = gates.pass ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exitCode = 2;
});
