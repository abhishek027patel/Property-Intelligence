import type {
  AssessmentCoverage,
  Confidence,
  InrRange,
  IssueLifecycle,
  Severity,
  VerificationLevel,
} from "./trust";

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

export type EvidenceKind = "PHOTO" | "MEASUREMENT" | "DOCUMENT" | "AI_ANALYSIS";

export type EvidenceItem = {
  id: string;
  kind: EvidenceKind;
  caption: string;
  capturedAt: string; // ISO 8601
  capturedBy: string;
  verification: VerificationLevel;
};

export type ReviewStatus = "NOT_REQUIRED" | "REQUIRED" | "COMPLETED";

export type ConclusionStep = { label: "Observation" | "Correlation" | "Finding" | "Source"; text: string };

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
  aiSynthesis: { title: string; text: string; findingId: string };
  systems: SystemAssessment[];
  findings: Finding[];
  actions: RecommendedAction[];
  basis: string;
};

export type PropertyWorkspace = {
  property: PropertySummary;
  report: HealthReport;
  /** True for illustrative records. The UI must label these as sample data. */
  isSample: boolean;
  lastUpdated: string; // ISO 8601
};
