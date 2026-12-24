import { ASSISTANT_FEATURE } from "../../domain/ai-assistant.ts";
import { DOCUMENT_REVIEW_FEATURE } from "../../domain/ai-document-review.ts";
import { REPORT_DRAFT_FEATURE } from "../../domain/ai-report-draft.ts";
import { PHOTO_CHECK_FEATURE } from "../../domain/ai-photo-check.ts";
import { DESIGN_CHANGE_FEATURE } from "../../domain/ai-design-change.ts";
import { DESIGN_CHANGE_PROMPT_VERSION } from "../design/design-assistant.ts";
import { PROMPT_VERSION as ASSISTANT_PROMPT_VERSION } from "./intelligence-module.ts";
import { PHOTO_CHECK_PROMPT_VERSION } from "./photo-check.ts";
import { DOCUMENT_REVIEW_PROMPT_VERSION } from "./document-review.ts";
import { REPORT_DRAFT_PROMPT_VERSION } from "./report-draft.ts";

/** Every AI feature behind a release gate, with its current prompt version (SSOT 25). */
export const GATED_AI_FEATURES: Record<string, string> = {
  [ASSISTANT_FEATURE]: ASSISTANT_PROMPT_VERSION,
  [DOCUMENT_REVIEW_FEATURE]: DOCUMENT_REVIEW_PROMPT_VERSION,
  [REPORT_DRAFT_FEATURE]: REPORT_DRAFT_PROMPT_VERSION,
  [PHOTO_CHECK_FEATURE]: PHOTO_CHECK_PROMPT_VERSION,
  [DESIGN_CHANGE_FEATURE]: DESIGN_CHANGE_PROMPT_VERSION,
};
