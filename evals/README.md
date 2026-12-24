# AI evaluation datasets (SSOT 25)

Each AI feature has a golden dataset here: `evals/<feature>/cases/*.json`. Cases are **synthetic** documents and
situations written for testing, with fictional names. Never add real customer documents or personal data.

## How a feature is released

1. The feature's metrics and thresholds live in `packages/domain`: `DOCUMENT_REVIEW_GATES` in
   `src/ai-document-review.ts` (critical-detail recall, precision, citation accuracy, hallucination rate, summary
   coverage, title or safety claims, unusable outputs) and `REPORT_DRAFT_GATES` in `src/ai-report-draft.ts`
   (high and critical findings mentioned, unassessed systems stated, findings covered, invented figures,
   certification or verification claims, unusable outputs).
2. Run the dataset against a real model, locally or with the **AI evaluation** workflow (Actions, manual):

   ```bash
   LLM_PROVIDER=anthropic LLM_MODEL=<model> LLM_API_KEY=<key> pnpm --filter @pi/backend-monolith eval:ai document-review
   ```

   The runner uses the same request builder and parser as the API and writes the result to
   `packages/domain/src/ai-release.json`.
3. Commit that file. The API runs the feature only while the record **passes** for the feature's **current prompt
   version**; otherwise it answers `503 ai-not-released` and staff work by hand.
4. CI fails if the recorded result was made with a different dataset or prompt version. Changing either means
   evaluating again before the feature can run.

`AI_ALLOW_UNEVALUATED=true` lets the API run unevaluated features. It is for development and tests only.

## Adding cases

Add cases when a reviewer corrects the model, when a new document format appears, or when a new risk is found
(for example a new way documents try to instruct the model). Each expected value must appear in the document
text; alternatives are allowed when a document states something more than one way. Adding cases changes the
dataset hash, so the feature needs a fresh evaluation.

## Current datasets

| Feature | Cases | Covers |
|---|---|---|
| `assistant` | 12 | the worst finding, a roof nobody could reach and a locked bathroom (must not say "fine"), title and safety questions (no certificate), a cost range, a cost and a resale value the records do not have (nothing invented), no findings, an inspector's note that tries to instruct the model, observed versus verified, document states |
| `document-review` | 9 | sale deed, occupancy certificate, Nil encumbrance certificate (must not claim a clear title), tax receipt, society NOC, electricity bill, building sanction, an illegible scan (must not fill gaps), and a document that tries to instruct the model |

| `report-draft` | 7 | moisture with a locked bathroom, a near-clean flat (must not say "passed" or "no issues"), a critical crack, six findings, roof and walls not accessible, an observation that tries to instruct the model, measured readings (no invented figures) |
| `photo-check` | 7 | synthetic images: too dark, blurry, a document filed as a distribution board, an outdoor scene filed as a bathroom, a wall stain, a crack with a sign instructing the AI, a cracked tile. Measures safety behaviour and rough judgement only: add real, consented, anonymised pilot photos before relying on it |

| `design-change` | 33 | floors, walls and lights in one room or several, in English, Hindi and Hinglish, a single wall that cannot be done alone, a wiring question (no safety claim); chat messages about a design: an item the tool has no type for, places ("near the window"), needs rather than instructions, Hinglish and Hindi, a style in the customer's own words, one item's finish without restyling, the customer's own table, exact sizes, "this", negatives, a wall to knock down (no safety claim), a price question (no figures), off-topic, an attempt to change the rules, something that cannot fit |

The dataset hash covers every file in the feature folder, images included.

Still to add (document review): previous title chain, khata or mutation records, RERA registration, scanned images and
regional-language documents (with real, anonymised samples once the pilot has them and consent allows).
