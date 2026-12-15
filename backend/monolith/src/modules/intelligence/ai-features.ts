import { DOCUMENT_REVIEW_FEATURE } from "../../domain/ai-document-review.ts";
import { REPORT_DRAFT_FEATURE } from "../../domain/ai-report-draft.ts";
import { PHOTO_CHECK_FEATURE } from "../../domain/ai-photo-check.ts";
import { PHOTO_CHECK_PROMPT_VERSION } from "./photo-check.ts";
import { DOCUMENT_REVIEW_PROMPT_VERSION } from "./document-review.ts";
import { REPORT_DRAFT_PROMPT_VERSION } from "./report-draft.ts";

/** Every AI feature behind a release gate, with its current prompt version (SSOT 25). */
export const GATED_AI_FEATURES: Record<string, string> = {
  [DOCUMENT_REVIEW_FEATURE]: DOCUMENT_REVIEW_PROMPT_VERSION,
  [REPORT_DRAFT_FEATURE]: REPORT_DRAFT_PROMPT_VERSION,
  [PHOTO_CHECK_FEATURE]: PHOTO_CHECK_PROMPT_VERSION,
};
