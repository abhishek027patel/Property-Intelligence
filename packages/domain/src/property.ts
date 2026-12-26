import type { ReportCorrectionNote } from "./report-corrections.ts";
import type { CustomerDocumentSummary } from "./ai-document-review.ts";
import type {
  AssessmentCoverage,
  Confidence,
  InrRange,
  IssueLifecycle,
  Severity,
  VerificationLevel,
} from "./trust.ts";

/** Property is the central object (SSOT 3, 13). */
export type PropertySummary = {
  id: string;
  title: string;
  location: string;
  type: "Apartment" | "Independent home" | "Villa" | "Plot";
};

export type SystemName = "Structure" | "Electrical" | "Plumbing" | "Interior" | "Exterior" | "Documents";

/** One inspected system. Coverage and findings — never a numeric health score. */
export type SystemAssessment = {
  system: SystemName;
  coverage: AssessmentCoverage;
  issueCount: number;
  note: string;
  /** Visual tone only; derived from the findings, not an independent judgement. */
  tone: "good" | "warn" | "blue";
};

export type EvidenceKind = "PHOTO" | "VIDEO" | "MEASUREMENT" | "DOCUMENT" | "AI_ANALYSIS";

export type EvidenceItem = {
  id: string;
  kind: EvidenceKind;
  caption: string;
  capturedAt: string; // ISO 8601
  capturedBy: string;
  verification: VerificationLevel;
  /** API path of the stored file (signed-in viewers only). Absent for sample evidence. */
  contentPath?: string;
};

export type ReviewStatus = "NOT_REQUIRED" | "REQUIRED" | "COMPLETED";

export type ConclusionStep = { label: "Observation" | "Correlation" | "Finding" | "Professional review" | "Source"; text: string };

export type Finding = {
  id: string;
  title: string;
  system: SystemName;
  location: string;
  summary: string;
  severity: Severity;
  confidence: Confidence;
  verification: VerificationLevel;
  issue: IssueLifecycle;
  estimate: InrRange | null;
  /** Assumptions, exclusions, source and date behind the estimate (SSOT 14), when recorded. */
  estimateBasis?: string;
  professionalReview: ReviewStatus;
  recommendation: string;
  evidence: EvidenceItem[];
  conclusionChain: ConclusionStep[];
};

/** What kind of statement a recommendation is (SSOT 8: never blur these). */
export type StatementType = "Professional opinion" | "Recommendation" | "Platform estimate";

export type RecommendedAction = {
  order: number;
  title: string;
  timing: string;
  type: StatementType;
};

export type HealthReport = {
  issuedAt: string; // ISO date
  reviewerLabel: string;
  confidence: Confidence;
  evidenceCount: number;
  documentCount: number;
  sourceCount: number;
  decisionSignal: string;
  decisionDetail: string;
  decisionPoints: string[];
  whatWeKnow: string;
  nextSteps: string;
  remediation: InrRange;
  remediationNote: string;
  /** Null when no AI synthesis exists (a reviewer-written report is never labelled as AI). */
  aiSynthesis: { title: string; text: string; findingId: string } | null;
  systems: SystemAssessment[];
  findings: Finding[];
  actions: RecommendedAction[];
  basis: string;
  /** Set when the report was corrected after it was first issued, oldest first. */
  corrections?: ReportCorrectionNote[];
};

export type PropertyWorkspace = {
  property: PropertySummary;
  report: HealthReport;
  records: PropertyRecords;
  /** True for illustrative records. The UI must label these as sample data. */
  isSample: boolean;
  lastUpdated: string; // ISO 8601
};

/* ---------------- Evidence library (SSOT 9, Phase 6) ---------------- */

export type EvidenceRecord = EvidenceItem & {
  location: string;
  relatedFindingId: string | null;
  /** Optional measured value, e.g. a moisture reading. */
  reading?: { value: string; label: string };
};

/* ---------------- Documents (SSOT 21) ---------------- */

/** Document processing states. None of them means "title guaranteed". */
export type DocumentStatus =
  | "UPLOADED"
  | "EXTRACTED"
  | "SOURCE_CHECKED"
  | "MATCHED"
  | "PROFESSIONALLY_REVIEWED"
  | "ISSUE_IDENTIFIED"
  | "INCOMPLETE"
  | "EXPIRED";

export type PropertyDocument = {
  id: string;
  type: string;
  status: DocumentStatus;
  source: string;
  documentDate: string | null; // ISO date
  relatedEvent: string;
  extraction: "Complete" | "Partial" | "Not started";
  note?: string;
  /** Summary and key details prepared with AI and accepted by staff; never shown before that. */
  aiSummary?: CustomerDocumentSummary;
};

export type MissingDocument = { type: string; why: string };

/* ---------------- Costs and decision (SSOT 14–16, Phase 7) ---------------- */

/** Estimate ≠ quote ≠ actual cost. */
export type CostSource = "PLATFORM_ESTIMATE" | "VENDOR_QUOTE" | "ACCEPTED_QUOTE" | "ACTUAL_COST";

export type CostLine = {
  label: string;
  range: InrRange;
  source: CostSource;
  findingId?: string;
  timing: "Before commitment" | "Before occupancy" | "Within 6 months" | "Within 5 years";
};

export type OwnershipCostItem = {
  label: string;
  range: InrRange;
  horizon: "CASH_NOW" | "FIVE_YEAR";
  basis: string;
  /** Optional spend the buyer may choose; shown but excluded from totals. */
  optional?: boolean;
};

export type NegotiationView = {
  /** Null when the customer has not told us the asking price. */
  askingPrice: number | null;
  remediation: InrRange;
  comparableCount: number | null;
  comparableRange: InrRange | null;
  indicativeRange: InrRange | null;
  confidence: Confidence;
  discussionPoints: string[];
};

export type CostIntelligence = {
  lines: CostLine[];
  ownership: OwnershipCostItem[];
  excluded: string[];
  negotiation: NegotiationView;
  estimateDate: string;
};

/* ---------------- Passport (SSOT 12, Phase 8) ---------------- */

export type RecordVerification = "OWNER_REPORTED" | "DOCUMENT_RECORDED" | "INSPECTOR_OBSERVED" | "PROFESSIONALLY_VERIFIED";

/** How a Passport record is known (never merged with the report's evidence verification). */
export const recordVerificationLabel: Record<RecordVerification, string> = {
  OWNER_REPORTED: "Owner-reported · not verified",
  DOCUMENT_RECORDED: "Document on record",
  INSPECTOR_OBSERVED: "Inspector observed",
  PROFESSIONALLY_VERIFIED: "Professionally verified",
};

export type PassportEvent = {
  id: string;
  date: string; // ISO date
  title: string;
  kind: "Construction" | "Transaction" | "Renovation" | "Repair" | "Inspection" | "Report" | "Maintenance" | "Warranty";
  verification: RecordVerification;
  provider: string | null;
  actualCost: number | null;
  documents: string[];
  evidenceCount: number;
  warranty: string | null;
  /** Added by the owner (shown as owner reported until staff check it); the owner may withdraw it. */
  ownerEntry?: boolean;
  /** Corrections accepted by staff after an owner's request, shown with the record (never a silent rewrite). */
  corrections?: { acceptedAt: string; text: string }[];
};

/* ---------------- Transformation (SSOT 17, Phase 9) ---------------- */

export type TransformationScope = {
  room: string;
  headline: string;
  description: string;
  estimate: InrRange;
  timeline: string;
  scopeConfidence: Confidence;
  linkedFindingId: string | null;
  prerequisite: string | null;
  steps: { title: string; text: string; status: "Ready" | "Needs input" | "Not available yet" }[];
};

/* ---------------- Assistant (Phase 10) ---------------- */

export type AnswerState = "GROUNDED" | "PARTIAL_EVIDENCE" | "INSUFFICIENT_DATA" | "REVIEW_REQUIRED";

/** How well an assistant answer is supported (shown with every answer). */
export const answerStateLabel: Record<AnswerState, string> = {
  GROUNDED: "Grounded in property records",
  PARTIAL_EVIDENCE: "Partial evidence",
  INSUFFICIENT_DATA: "Not enough data",
  REVIEW_REQUIRED: "Professional review required",
};

export type AssistantAnswer = {
  question: string;
  state: AnswerState;
  headline: string;
  body: string;
  citations: { id: string; label: string; findingId?: string }[];
  confidence: Confidence;
  needsProfessionalReview: boolean;
};

export type PropertyRecords = {
  evidence: EvidenceRecord[];
  documents: PropertyDocument[];
  missingDocuments: MissingDocument[];
  costs: CostIntelligence;
  passport: PassportEvent[];
  transformations: TransformationScope[];
  assistant: AssistantAnswer[];
};
