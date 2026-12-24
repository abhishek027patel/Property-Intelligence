/**
 * Runs an AI feature's golden dataset against the configured model and records the result (SSOT 25).
 *
 *   LLM_PROVIDER=anthropic LLM_MODEL=… LLM_API_KEY=… pnpm --filter @pi/backend-monolith eval:ai <feature>
 *
 * Writes packages/domain/src/ai-release.json. The API serves the feature only while that record passes for the
 * current prompt version; CI fails when the record was made with a different dataset or prompt. Commit the file
 * with the change that needed the evaluation. Uses the same request builders and parsers as the API.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkGates, type Gate, type ReleaseRecord } from "../src/domain/ai-evaluation.ts";
import {
  DOCUMENT_REVIEW_FEATURE, DOCUMENT_REVIEW_GATES, aggregateDocumentReview, parseDocumentReview, scoreDocumentReview, type DocumentReviewCase,
} from "../src/domain/ai-document-review.ts";
import {
  REPORT_DRAFT_FEATURE, REPORT_DRAFT_GATES, aggregateReportDraft, parseReportDraft, scoreReportDraft, type ReportDraftCase,
} from "../src/domain/ai-report-draft.ts";
import { ASSISTANT_FEATURE, ASSISTANT_GATES, aggregateAssistant, scoreAssistant, type AssistantCase } from "../src/domain/ai-assistant.ts";
import { buildAssistantRequest } from "../src/modules/intelligence/intelligence-module.ts";
import { buildDocumentReviewRequest } from "../src/modules/intelligence/document-review.ts";
import { buildReportDraftRequest } from "../src/modules/intelligence/report-draft.ts";
import {
  PHOTO_CHECK_FEATURE, PHOTO_CHECK_GATES, aggregatePhotoCheck, parsePhotoNote, scorePhotoCheck, type PhotoCheckCase,
} from "../src/domain/ai-photo-check.ts";
import { buildPhotoCheckRequest } from "../src/modules/intelligence/photo-check.ts";
import {
  DESIGN_CHANGE_FEATURE, DESIGN_CHANGE_GATES, aggregateDesignChange, readDesignChange, scoreDesignChange, type DesignChangeCase,
} from "../src/domain/ai-design-change.ts";
import { buildDesignChangeRequest } from "../src/modules/design/design-assistant.ts";
import { applyDesignPatch } from "../src/domain/design.ts";
import { designCaseData } from "./design-cases.ts";
import { GATED_AI_FEATURES } from "../src/modules/intelligence/ai-features.ts";
import { createLlmProvider, LLM_PROVIDERS, type LlmProviderName } from "../src/platform/llm-providers.ts";
import type { LlmProvider } from "../src/platform/integrations.ts";
import { datasetFileBase64, datasetHash, loadCases } from "./ai-dataset.ts";

const RELEASE_FILE = join(import.meta.dirname, "../../../packages/domain/src/ai-release.json");

type Scored = { id: string; notes: string[] };
type Runner = { gates: Gate[]; run(llm: LlmProvider, onToken: (n: number) => void): Promise<{ scores: Scored[]; metrics: Record<string, number>; cases: number }> };

const runners: Record<string, Runner> = {
  [ASSISTANT_FEATURE]: {
    gates: ASSISTANT_GATES,
    async run(llm, onToken) {
      const cases = loadCases<AssistantCase>(ASSISTANT_FEATURE);
      const scores = [];
      for (const c of cases) {
        const r = await llm.complete(buildAssistantRequest(c.records, c.question));
        onToken(r.inputTokens + r.outputTokens);
        scores.push(scoreAssistant(c, r.text));
      }
      return { scores, metrics: aggregateAssistant(scores), cases: cases.length };
    },
  },
  [DOCUMENT_REVIEW_FEATURE]: {
    gates: DOCUMENT_REVIEW_GATES,
    async run(llm, onToken) {
      const cases = loadCases<DocumentReviewCase>(DOCUMENT_REVIEW_FEATURE);
      const scores = [];
      for (const c of cases) {
        const r = await llm.complete(buildDocumentReviewRequest(c.type, { kind: "text", pages: c.pages }));
        onToken(r.inputTokens + r.outputTokens);
        try {
          scores.push(scoreDocumentReview(c, parseDocumentReview(r.text, c.type)));
        } catch (error) {
          scores.push({ ...scoreDocumentReview(c, null, r.text), notes: [(error as Error).message] });
        }
      }
      return { scores, metrics: aggregateDocumentReview(scores), cases: cases.length };
    },
  },
  [REPORT_DRAFT_FEATURE]: {
    gates: REPORT_DRAFT_GATES,
    async run(llm, onToken) {
      const cases = loadCases<ReportDraftCase>(REPORT_DRAFT_FEATURE);
      const scores = [];
      for (const c of cases) {
        const r = await llm.complete(buildReportDraftRequest(c.draft));
        onToken(r.inputTokens + r.outputTokens);
        try {
          scores.push(scoreReportDraft(c, parseReportDraft(r.text, c.draft)));
        } catch (error) {
          scores.push({ ...scoreReportDraft(c, null, r.text), notes: [(error as Error).message] });
        }
      }
      return { scores, metrics: aggregateReportDraft(scores), cases: cases.length };
    },
  },
  [DESIGN_CHANGE_FEATURE]: {
    gates: DESIGN_CHANGE_GATES,
    async run(llm, onToken) {
      const cases = loadCases<DesignChangeCase>(DESIGN_CHANGE_FEATURE);
      const scores = [];
      for (const c of cases) {
        const before = designCaseData(c);
        const r = await llm.complete(buildDesignChangeRequest(before, c.request, c.selectedId ?? null));
        onToken(r.inputTokens + r.outputTokens);
        try {
          const change = readDesignChange(r.text, before);
          scores.push(scoreDesignChange(c, before, applyDesignPatch(before, change.ops).data, change, r.text));
        } catch (error) {
          scores.push({ ...scoreDesignChange(c, before, before, null, r.text), notes: [(error as Error).message] });
        }
      }
      return { scores, metrics: aggregateDesignChange(scores), cases: cases.length };
    },
  },
  [PHOTO_CHECK_FEATURE]: {
    gates: PHOTO_CHECK_GATES,
    async run(llm, onToken) {
      const cases = loadCases<PhotoCheckCase>(PHOTO_CHECK_FEATURE);
      const scores = [];
      for (const c of cases) {
        const attachment = { mediaType: c.mediaType, base64: datasetFileBase64(PHOTO_CHECK_FEATURE, `images/${c.image}`), name: c.image };
        const r = await llm.complete(buildPhotoCheckRequest(c.item, attachment));
        onToken(r.inputTokens + r.outputTokens);
        try {
          scores.push(scorePhotoCheck(c, parsePhotoNote(r.text)));
        } catch (error) {
          scores.push({ ...scorePhotoCheck(c, null, r.text), notes: [(error as Error).message] });
        }
      }
      return { scores, metrics: aggregatePhotoCheck(scores), cases: cases.length };
    },
  },
};

async function main(): Promise<void> {
  const feature = process.argv[2] ?? "";
  const runner = runners[feature];
  const promptVersion = GATED_AI_FEATURES[feature];
  if (!runner || !promptVersion) throw new Error(`Usage: eval:ai <${Object.keys(runners).join(" | ")}>`);
  const provider = process.env.LLM_PROVIDER as LlmProviderName | undefined;
  const model = process.env.LLM_MODEL;
  if (!provider || !LLM_PROVIDERS.includes(provider) || !model) throw new Error(`Set LLM_PROVIDER (${LLM_PROVIDERS.join(", ")}), LLM_MODEL and, if needed, LLM_API_KEY / LLM_BASE_URL.`);
  const llm = createLlmProvider(provider, { model, apiKey: process.env.LLM_API_KEY ?? null, baseUrl: process.env.LLM_BASE_URL ?? null });

  let tokens = 0;
  const { scores, metrics, cases } = await runner.run(llm, (n) => { tokens += n; });
  for (const s of scores) console.log(`${s.notes.length ? "✗" : "✓"} ${s.id}${s.notes.length ? `\n    ${s.notes.join("\n    ")}` : ""}`);
  const gates = checkGates(metrics, runner.gates);
  const record: ReleaseRecord = { promptVersion, datasetHash: datasetHash(feature), provider, model, evaluatedAt: new Date().toISOString(), cases, metrics, pass: gates.pass, failures: gates.failures };
  const all = JSON.parse(readFileSync(RELEASE_FILE, "utf8")) as Record<string, ReleaseRecord>;
  all[feature] = record;
  writeFileSync(RELEASE_FILE, `${JSON.stringify(all, null, 2)}\n`);

  console.log(`\nMetrics: ${JSON.stringify(metrics)}\nTokens: ${tokens}`);
  console.log(gates.pass ? `PASS: ${feature} ${promptVersion} can be released.` : `FAIL: ${gates.failures.join("; ")}`);
  process.exitCode = gates.pass ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exitCode = 2;
});
