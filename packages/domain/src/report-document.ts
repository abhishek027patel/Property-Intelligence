/**
 * The Property Health Report as a printable document (SSOT 84 "report", 5, 130.8): the same content the customer
 * sees in the workspace, arranged as plain blocks that a PDF or print renderer lays out.
 *
 * Trust stays three separate dimensions: assessment coverage per system, and verification level and issue status
 * per finding. Confidence is a labelled band with its basis. Estimates are INR ranges and are never called quotes.
 * Sample reports say so at the top of the document.
 */
import type { PropertyWorkspace } from "./property.ts";
import { confidenceLabel, coverageLabel, formatInrRange, issueLabel, repairsText, verificationLabel } from "./trust.ts";

export type DocBlock =
  | { kind: "notice"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string; muted?: boolean }
  | { kind: "bullets"; items: string[] }
  | { kind: "facts"; rows: [string, string][] }
  | { kind: "finding"; title: string; meta: string; rows: [string, string][]; paragraphs: string[] };

export type ReportDocument = { title: string; subtitle: string; blocks: DocBlock[]; footer: string; fileName: string };

const severityText = { CRITICAL: "Critical", HIGH: "High", MEDIUM: "Medium", LOW: "Low" } as const;
const reviewText = { NOT_REQUIRED: "Not required", REQUIRED: "Required before relying on this finding", COMPLETED: "Completed" } as const;

export const REPORT_LIMITS =
  "Not assessed is not passed: areas that were not assessed or not accessible may have issues. Estimates are indicative ranges, not quotes, and quotes are not actual costs. Document review is not a legal title guarantee. This report is not a certification.";

const longDate = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
};

export function reportDocument(ws: PropertyWorkspace, generatedAt: string): ReportDocument {
  const r = ws.report;
  const p = ws.property;
  const blocks: DocBlock[] = [];

  if (ws.isSample) blocks.push({ kind: "notice", text: "SAMPLE DATA. This is an illustrative report for a sample property, not a real inspection." });

  for (const c of r.corrections ?? []) blocks.push({ kind: "notice", text: `Corrected ${longDate(c.at)}: ${c.text}` });

  blocks.push({
    kind: "facts",
    rows: [
      ["Property ID", p.id],
      ["Issued", longDate(r.issuedAt)],
      ["Reviewed by", r.reviewerLabel],
      ["Overall confidence", `${confidenceLabel[r.confidence.band]}. ${r.confidence.basis}`],
      ["Evidence", `${r.evidenceCount} evidence items, ${r.documentCount} documents, ${r.sourceCount} sources`],
    ],
  });

  blocks.push({ kind: "heading", text: "Decision signal" });
  blocks.push({ kind: "paragraph", text: r.decisionSignal });
  if (r.decisionDetail) blocks.push({ kind: "paragraph", text: r.decisionDetail });
  if (r.decisionPoints.length) blocks.push({ kind: "bullets", items: r.decisionPoints });

  if (r.whatWeKnow) {
    blocks.push({ kind: "heading", text: "What we know" });
    blocks.push({ kind: "paragraph", text: r.whatWeKnow });
  }
  if (r.nextSteps) {
    blocks.push({ kind: "heading", text: "What to do next" });
    blocks.push({ kind: "paragraph", text: r.nextSteps });
  }

  blocks.push({ kind: "heading", text: "Assessment coverage" });
  blocks.push({ kind: "paragraph", text: "What the inspection covered, system by system. Coverage is separate from what was found.", muted: true });
  blocks.push({
    kind: "facts",
    rows: r.systems.map((s) => [s.system, `${coverageLabel[s.coverage]}${s.issueCount ? ` · ${s.issueCount} finding${s.issueCount === 1 ? "" : "s"}` : ""}${s.note ? `. ${s.note}` : ""}`]),
  });

  blocks.push({ kind: "heading", text: `Findings (${r.findings.length})` });
  if (r.findings.length === 0) blocks.push({ kind: "paragraph", text: "No issue was observed in the assessed areas. Areas not assessed are listed above." });
  for (const f of r.findings) {
    blocks.push({
      kind: "finding",
      title: f.title,
      meta: [f.id, f.system, f.location].filter(Boolean).join(" · "),
      rows: [
        ["Severity", severityText[f.severity]],
        ["Verification", verificationLabel[f.verification]],
        ["Issue status", issueLabel[f.issue]],
        ["Confidence", `${confidenceLabel[f.confidence.band]}. ${f.confidence.basis}`],
        ["Estimate", f.estimate ? `${formatInrRange(f.estimate)} (platform estimate, not a quote)` : "Needs a vendor quote"],
        ...(f.estimate && f.estimateBasis ? ([["Estimate basis", f.estimateBasis]] as [string, string][]) : []),
        ["Professional review", reviewText[f.professionalReview]],
        ["Evidence", f.evidence.length ? `${f.evidence.length} item${f.evidence.length === 1 ? "" : "s"}: ${f.evidence.map((e) => e.id).join(", ")}` : "None attached"],
      ],
      paragraphs: [f.summary, f.recommendation ? `Recommendation: ${f.recommendation}` : ""].filter(Boolean),
    });
  }

  if (r.aiSynthesis) {
    blocks.push({ kind: "heading", text: "AI synthesis" });
    blocks.push({ kind: "paragraph", text: "AI-generated and not professionally verified.", muted: true });
    blocks.push({ kind: "paragraph", text: `${r.aiSynthesis.title.replace(/[.\s]+$/, "")}. ${r.aiSynthesis.text}` });
  }

  blocks.push({ kind: "heading", text: "Estimated remediation" });
  blocks.push({ kind: "paragraph", text: `${repairsText(r.remediation)}. ${r.remediationNote}` });

  if (r.actions.length) {
    blocks.push({ kind: "heading", text: "Recommended actions" });
    blocks.push({ kind: "bullets", items: [...r.actions].sort((a, b) => a.order - b.order).map((a) => `${a.title} (${a.timing}; ${a.type.toLowerCase()})`) });
  }

  blocks.push({ kind: "heading", text: "Basis and limitations" });
  blocks.push({ kind: "paragraph", text: r.basis });
  blocks.push({ kind: "paragraph", text: REPORT_LIMITS, muted: true });

  return {
    title: "Property Health Report",
    subtitle: `${p.title} · ${p.location}`,
    blocks,
    footer: `Property Intelligence · ${p.id}${ws.isSample ? " · SAMPLE DATA" : ""} · Generated ${longDate(generatedAt)}`,
    fileName: `Property-Health-Report-${p.id.replace(/[^A-Za-z0-9-]/g, "")}.pdf`,
  };
}
