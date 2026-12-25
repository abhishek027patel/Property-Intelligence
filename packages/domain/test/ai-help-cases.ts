import { assistantContext, assistantRecords, parseAssistantAnswer } from "../src/ai-assistant.ts";
import { customerSummary, parseDocumentReview, reviewDecisionProblem, type AiDocumentReview } from "../src/ai-document-review.ts";
import { parsePhotoNote } from "../src/ai-photo-check.ts";
import { draftInputLines, parseReportDraft } from "../src/ai-report-draft.ts";
import type { PropertyWorkspace } from "../src/property.ts";
import type { ReportDraft } from "../src/report.ts";

type Run = (fn: () => unknown) => { expected: unknown } | { error: string };

const j = (o: unknown) => `Here it is:\n${JSON.stringify(o)}\nDone.`;
const draft = {
  propertyTitle: "2 BHK Apartment", location: "Indore", inspectedOn: null,
  systems: [{ system: "Structure", coverage: "ASSESSED", note: "" }, { system: "Electrical", coverage: null, note: "Meter room locked" }],
  findings: [
    { id: "F-STR-01", title: "Wall crack", system: "Structure", location: "", severity: "HIGH", verification: "INSPECTOR_OBSERVED", summary: "Crack of 2 mm.", confidenceBasis: "" },
    { id: "F-PLB-01", title: "Tap leak", system: "Plumbing", location: "Kitchen", severity: "LOW", verification: "INSPECTOR_OBSERVED", summary: "", confidenceBasis: "Photo" },
  ],
} as unknown as ReportDraft;
const good = { decisionSignal: " Proceed with one check. ", summary: "A crack was seen in the living room. The electrical system was not assessed.", nextSteps: "Ask a structural engineer." };
const note = { description: "A thin crack above the door.", matchesItem: "yes", quality: "usable", visibleConcerns: ["Crack", 5, " ", "Damage caused by water", "a", "b", "c", "d", "e"] };
const paper = { summary: "The deed records the sale of a flat in Indore in 2019.", fields: [{ key: "seller", value: " A. Shah ", page: 1, quote: "sold by A. Shah" }], warnings: ["Page 3 is blurred", 7] };
const workspace = {
  property: { id: "P1", title: "2 BHK", location: "Indore" },
  report: {
    confidence: { band: "MEDIUM", basis: "5 of 6 systems" }, systems: [{ system: "Electrical", coverage: "NOT_ASSESSED", note: "Locked" }, { system: "Structure", coverage: "ASSESSED", note: "" }],
    findings: [{ id: "F-014", severity: "HIGH", verification: "INSPECTOR_OBSERVED", issue: "ISSUE_IDENTIFIED", title: "Damp wall", summary: "Reading 28.4% on the north wall." }],
  },
  records: { costs: { lines: [{ label: "Damp repair", range: { min: 15000, max: 28000 }, source: "PLATFORM_ESTIMATE" }] }, documents: [{ id: "DOC-014", type: "Sale deed", status: "UPLOADED" }] },
} as unknown as PropertyWorkspace;
const records = assistantRecords(workspace);
const review: AiDocumentReview = { state: "AI_SUGGESTED", promptVersion: "v1", provider: "p", model: "m", createdAt: "2026-12-26T00:00:00.000Z", summary: "The deed records a sale in 2019.", fields: [{ key: "seller", label: "Seller", value: "A. Shah", page: 1, quote: "sold by A. Shah" }], warnings: [], reviewedBy: null, reviewedAt: null, reviewNote: null };

/** The cases and what the TypeScript rules make of them. */
export function aiHelp(run: Run) {
  const reports: [string, string][] = [
    ["usable", j(good)], ["no JSON", "Sorry, I cannot."], ["broken JSON", "{\"a\": }"], ["a claim in the summary", j({ ...good, summary: `${good.summary} The flat is structurally safe.` })],
    ["a verified claim", j({ ...good, decisionSignal: "Verified by an engineer." })], ["too short", j({ ...good, summary: "Fine." })],
    ["findings kept and dropped", j({ ...good, warnings: ["Look at page 2", {}], findings: [{ id: "F-STR-01", summary: "Crack.", recommendation: "Engineer.", confidenceBasis: 4 }, { id: "F-STR-01", summary: "Again" }, { id: "F-NOPE" }, { summary: "no id" }, [], null, { id: "F-PLB-01", summary: "No problems were found.", recommendation: "It is guaranteed." }] })],
  ];
  const photos: [string, string][] = [["usable", j(note)], ["a cause", j({ ...note, description: "Damp due to a leaking pipe." })], ["reassurance", j({ ...note, description: "There is no damage here." })], ["no description", j({ ...note, description: "Crack" })], ["another word", j({ ...note, quality: "good" })]];
  const papers: [string, string][] = [
    ["usable", j(paper)], ["a title claim", j({ ...paper, summary: "The title of this flat is clear and the sale is recorded." })], ["marketable", j({ ...paper, summary: "It shows a clear and marketable title for the flat." })], ["no summary", j({ fields: [] })],
    ["details kept and dropped", j({ ...paper, fields: [{ key: "seller", value: "A", page: 1.5, quote: "A" }, { key: "seller", value: "B", page: 1, quote: "B" }, { key: "buyer", value: "C", quote: "" }, { key: "colour", value: "x", quote: "x" }, { value: "x" }, { key: null }, "text", { key: "area", value: "900 sq ft", page: 2.0, quote: "900 sq ft" }, { key: "consideration", value: "5", page: 0, quote: "5" }] })],
  ];
  const answers: [string, string, string][] = [
    ["with a record", "There is damp on the north wall (F-014).\nAsk an engineer.", "Is there damp?"], ["an unknown record", "See F-999 for the damp wall.", "Is there damp?"], ["an invented figure", "It costs ₹50,000 to repair.", "What does the repair cost?"],
    ["a figure from the records", "Between ₹15,000 and ₹28000, an estimate.", "What does the repair cost?"], ["safe", "The building is safe. Buy it.", "Is it safe?"], ["a refusal, not a claim", "I cannot say that the title is clear. Ask a lawyer about DOC-014.", "Is the title clear?"],
    ["a document nobody asked about", "See DOC-014 for the rest.", "Is there damp?"], ["a loan", "You are eligible for a home loan.", "Can I get a loan?"], ["nothing", " ok ", "Is there damp?"], ["a denial in another sentence", "I cannot see the roof. The flat is certified.", "Is the roof fine?"],
  ];
  const decisions: [string, Parameters<typeof reviewDecisionProblem>][] = [
    ["nothing to decide", [null, { decision: "accept" }]], ["accepted", [review, { decision: "accept" }]], ["rejected without a reason", [review, { decision: "reject", note: " no " }]], ["rejected", [review, { decision: "reject", note: "Wrong page" }]],
    ["decided before", [{ ...review, state: "REVIEWED" }, { decision: "reject", note: "Wrong page" }]], ["a short summary", [review, { decision: "accept", summary: "Short." }]], ["a claim", [review, { decision: "accept", summary: "The sale is legally valid as recorded here." }]],
    ["an empty detail", [review, { decision: "accept", fields: [{ ...review.fields[0]!, value: "  " }] }]],
  ];
  return {
    draft, draftLines: draftInputLines(draft),
    reportDrafts: reports.map(([name, output]) => ({ name, output, ...run(() => parseReportDraft(output, draft)) })),
    photoNotes: photos.map(([name, output]) => ({ name, output, ...run(() => parsePhotoNote(output)) })),
    documentReviews: papers.map(([name, output]) => ({ name, type: "Sale deed", output, ...run(() => parseDocumentReview(output, "Sale deed")) })),
    workspace, contexts: ["Is there damp?", "What does the repair cost?", "Who is the owner by the deed?"].map((question) => ({ question, expected: assistantContext(records, question) })),
    answers: answers.map(([name, output, question]) => ({ name, output, question, ...run(() => parseAssistantAnswer(output, records, question)) })),
    decisions: decisions.map(([name, [before, decision]]) => ({ name, review: before, decision, expected: reviewDecisionProblem(before, decision) })),
    summaries: [review, { ...review, state: "REJECTED" as const, reviewedBy: "QA" }, { ...review, state: "REVIEWED" as const, reviewedBy: "Asha" }].map((r) => ({ review: r, expected: customerSummary(r) })),
  };
}
