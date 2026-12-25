// Writes report-document.json: what reportDocument() makes of the workspaces in it, and the checksum of the PDF. Run it after
// a change to the report's wording or layout; property-service (Java) has to give the same.
//   node packages/domain/test/vectors/make-report-document.mjs
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { renderReportPdf } from "../../../../backend/monolith/src/platform/pdf.ts";
import { reportDocument } from "../../src/report-document.ts";

const at = "2026-12-15T10:00:00Z";
const sample = JSON.parse(readFileSync(new URL("../../../../backend/monolith/src/fixtures/sample-workspace.json", import.meta.url), "utf8"));
const f = sample.report.findings[0];
const edge = {
  ...sample, isSample: false, property: { ...sample.property, id: "PI-PUN-2026-000001", title: "3 BHK “Lotus” (corner)", location: "Pune \\ Baner — पुणे" },
  report: {
    ...sample.report, issuedAt: "2026-12-25", decisionDetail: "", decisionPoints: [], whatWeKnow: "", aiSynthesis: null, actions: [], remediation: { min: 9600, max: 12000000 },
    corrections: [{ at: "2026-12-26T20:00:00.000Z", text: "The crack is in the kitchen, not in the living room.", version: 2 }],
    systems: [{ system: "Structure", coverage: "LIMITED", note: "", issueCount: 1 }, { system: "Documents", coverage: "NOT_ACCESSIBLE", note: "Keys missing", issueCount: 0 }],
    findings: [
      { ...f, id: "F-1", location: "", estimate: { min: 19500, max: 99600 }, estimateBasis: "Cost library, Pune\nTwo coats of ₹ 40 per sq ft", evidence: [], recommendation: "" },
      { ...f, id: "F-2", estimate: null, evidence: f.evidence.slice(0, 1), summary: Array(260).fill("Long").join(" ") },
    ],
  },
};
const none = { ...edge, report: { ...edge.report, corrections: undefined, findings: [], remediation: { min: 500, max: 500 } } };
const cases = [["the sample property", sample], ["corrected, with every optional part missing", edge], ["no findings", none]].map(([name, workspace]) => {
  const document = JSON.parse(JSON.stringify(reportDocument(workspace, at)));
  return { name, generatedAt: at, workspace: JSON.parse(JSON.stringify(workspace)), document, pdfSha256: createHash("sha256").update(renderReportPdf(reportDocument(workspace, at))).digest("hex") };
});
writeFileSync(new URL("./report-document.json", import.meta.url), `${JSON.stringify(cases, null, 1)}\n`);
