/**
 * Passport sharing and correction requests (SSOT 12, 59, 130.11).
 *
 * Sharing: the owner gives one named recipient read-only access through a secret link for a set time, then can
 * withdraw it. Every view is logged for the owner. What is shared is chosen by scope; sensitive material never is:
 * the owner's purchase figures, contact details, payments, quotes, evidence photos (interior photos of an
 * identifiable home are security-sensitive) and document files. Document names and statuses only when the owner
 * ticks the box. The Passport is a structured record, not a legal title certificate.
 *
 * Corrections: the owner asks for a published Passport event to be corrected. Staff accept or decline with a note.
 * An accepted correction is shown on the event; the original record is never silently rewritten.
 */
import type { Finding, PassportEvent, PropertyWorkspace, SystemAssessment } from "./property.ts";
import type { Confidence, InrRange } from "./trust.ts";

export const SHARE_RELATIONSHIPS = ["Buyer", "Lender", "Broker", "Tenant", "Insurer", "Lawyer", "Family", "Other"] as const;
export type ShareRelationship = (typeof SHARE_RELATIONSHIPS)[number];

export const SHARE_DURATIONS_DAYS = [1, 7, 30, 90] as const;
export type ShareDuration = (typeof SHARE_DURATIONS_DAYS)[number];

export type ShareScope = "PASSPORT" | "PASSPORT_AND_REPORT";
export const SHARE_SCOPES: ShareScope[] = ["PASSPORT", "PASSPORT_AND_REPORT"];

/** How many recent views are kept on a share (the count keeps going). */
export const SHARE_VIEW_LOG = 50;
/** Active shares per property at once. */
export const MAX_ACTIVE_SHARES = 10;

export const shareScopeLabel: Record<ShareScope, string> = {
  PASSPORT: "Passport only",
  PASSPORT_AND_REPORT: "Passport and Health Report",
};

export const shareScopeDetail: Record<ShareScope, string> = {
  PASSPORT: "The property's record: inspections, repairs, renovations, maintenance and warranties, each with how it is known.",
  PASSPORT_AND_REPORT: "The Passport plus the report's findings, what was and was not assessed, and repair estimates.",
};

/** Said on the sharing form and the shared page, so neither side is surprised. */
export const NEVER_SHARED = [
  "Your purchase figures (price, loan, comparable sales)",
  "Your name, phone number, e-mail and payments",
  "Vendor quotes and projects",
  "Inspection photos and document files",
] as const;

export const PASSPORT_NOTICE =
  "The Property Passport is a structured record of what we know about this property and how it is known. It is not a legal title certificate and not a guarantee that the history is complete.";

export type ShareInput = {
  recipientName: string;
  relationship: ShareRelationship;
  scope: ShareScope;
  includeDocuments: boolean;
  days: ShareDuration;
  /** The owner confirms they want to share this with this recipient. */
  consent: boolean;
};

export type PassportShare = {
  id: string;
  propertyId: string;
  ownerId: string;
  recipientName: string;
  relationship: ShareRelationship;
  scope: ShareScope;
  includeDocuments: boolean;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  /** SHA-256 of the secret in the link. The secret itself is shown once and never stored. */
  tokenHash: string;
  viewCount: number;
  /** Most recent first, at most SHARE_VIEW_LOG. Time only: no addresses or device details. */
  views: string[];
  status: "LIVE" | "ERASED";
};

export type ShareStatus = "ACTIVE" | "EXPIRED" | "REVOKED";
export const shareStatusLabel: Record<ShareStatus, string> = { ACTIVE: "Active", EXPIRED: "Expired", REVOKED: "Withdrawn" };

export function shareStatus(s: Pick<PassportShare, "expiresAt" | "revokedAt">, nowIso: string): ShareStatus {
  if (s.revokedAt) return "REVOKED";
  return s.expiresAt <= nowIso ? "EXPIRED" : "ACTIVE";
}

/** What the owner sees about a share (never the hash). */
export type OwnerShareView = Omit<PassportShare, "tokenHash" | "ownerId" | "status"> & { shareStatus: ShareStatus };

export function ownerShareView(s: PassportShare, nowIso: string): OwnerShareView {
  return {
    id: s.id,
    propertyId: s.propertyId,
    recipientName: s.recipientName,
    relationship: s.relationship,
    scope: s.scope,
    includeDocuments: s.includeDocuments,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    revokedAt: s.revokedAt,
    viewCount: s.viewCount,
    views: s.views,
    shareStatus: shareStatus(s, nowIso),
  };
}

export function shareInputProblems(i: ShareInput): string[] {
  const out: string[] = [];
  const name = i.recipientName.trim();
  if (name.length < 2 || name.length > 80) out.push("Say who you are sharing with (2 to 80 characters).");
  if (/[@]|\d{6,}/.test(name)) out.push("Use the recipient's name only, not an e-mail address or phone number.");
  if (!SHARE_RELATIONSHIPS.includes(i.relationship)) out.push("Choose who the recipient is to you.");
  if (!SHARE_SCOPES.includes(i.scope)) out.push("Choose what to share.");
  if (!SHARE_DURATIONS_DAYS.includes(i.days)) out.push(`Choose how long the link works: ${SHARE_DURATIONS_DAYS.join(", ")} days.`);
  if (!i.consent) out.push("Confirm that you want to share this with this person.");
  return out;
}

export const shareExpiry = (createdAtIso: string, days: ShareDuration) => new Date(Date.parse(createdAtIso) + days * 86_400_000).toISOString();

/** Records a view: newest first, capped. */
export function withView(s: PassportShare, atIso: string): PassportShare {
  return { ...s, viewCount: s.viewCount + 1, views: [atIso, ...s.views].slice(0, SHARE_VIEW_LOG) };
}

/* ---------------- What the recipient sees ---------------- */

export type SharedEvent = Omit<PassportEvent, "ownerEntry" | "documents"> & { ownerReported: boolean; documentCount: number; documents?: string[] };

export type SharedFinding = Pick<Finding, "id" | "title" | "system" | "location" | "summary" | "severity" | "confidence" | "verification" | "issue" | "estimate" | "professionalReview" | "recommendation"> & {
  evidenceCount: number;
};

export type SharedReport = {
  issuedAt: string;
  reviewerLabel: string;
  confidence: Confidence;
  decisionSignal: string;
  decisionDetail: string;
  remediation: InrRange;
  remediationNote: string;
  systems: SystemAssessment[];
  findings: SharedFinding[];
  basis: string;
};

export type SharedDocument = { type: string; status: string; documentDate: string | null };

export type SharedPassportView = {
  recipientName: string;
  relationship: ShareRelationship;
  scope: ShareScope;
  sharedOn: string;
  expiresAt: string;
  property: { id: string; title: string; location: string; type: string };
  passport: SharedEvent[];
  report: SharedReport | null;
  documents: SharedDocument[] | null;
  missingDocuments: string[] | null;
  notice: string;
  neverShared: readonly string[];
};

/**
 * Builds the recipient's view from the current workspace. Allow-list only: a field is shared because it is named
 * here, never because it exists on the workspace.
 */
export function toSharedView(w: PropertyWorkspace, s: PassportShare): SharedPassportView {
  const passport: SharedEvent[] = [...w.records.passport]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((e) => ({
      id: e.id,
      date: e.date,
      title: e.title,
      kind: e.kind,
      verification: e.verification,
      provider: e.provider,
      actualCost: e.actualCost,
      evidenceCount: e.evidenceCount,
      warranty: e.warranty,
      ownerReported: e.ownerEntry === true,
      documentCount: e.documents.length,
      ...(s.includeDocuments ? { documents: e.documents } : {}),
      ...(e.corrections?.length ? { corrections: e.corrections } : {}),
    }));
  const r = w.report;
  const report: SharedReport | null =
    s.scope === "PASSPORT_AND_REPORT"
      ? {
          issuedAt: r.issuedAt,
          reviewerLabel: r.reviewerLabel,
          confidence: r.confidence,
          decisionSignal: r.decisionSignal,
          decisionDetail: r.decisionDetail,
          remediation: r.remediation,
          remediationNote: r.remediationNote,
          systems: r.systems,
          findings: r.findings.map((f) => ({
            id: f.id,
            title: f.title,
            system: f.system,
            location: f.location,
            summary: f.summary,
            severity: f.severity,
            confidence: f.confidence,
            verification: f.verification,
            issue: f.issue,
            estimate: f.estimate,
            professionalReview: f.professionalReview,
            recommendation: f.recommendation,
            evidenceCount: f.evidence.length,
          })),
          basis: r.basis,
        }
      : null;
  return {
    recipientName: s.recipientName,
    relationship: s.relationship,
    scope: s.scope,
    sharedOn: s.createdAt,
    expiresAt: s.expiresAt,
    property: { id: w.property.id, title: w.property.title, location: w.property.location, type: w.property.type },
    passport,
    report,
    documents: s.includeDocuments ? w.records.documents.map((d) => ({ type: d.type, status: d.status, documentDate: d.documentDate })) : null,
    missingDocuments: s.includeDocuments ? w.records.missingDocuments.map((d) => d.type) : null,
    notice: PASSPORT_NOTICE,
    neverShared: NEVER_SHARED,
  };
}

/* ---------------- Correction requests ---------------- */

export type CorrectionStatus = "OPEN" | "ACCEPTED" | "DECLINED" | "WITHDRAWN";
export const correctionStatusLabel: Record<CorrectionStatus, string> = {
  OPEN: "Waiting for our team",
  ACCEPTED: "Correction accepted",
  DECLINED: "Not changed",
  WITHDRAWN: "Withdrawn",
};

export type CorrectionInput = { eventId: string; text: string; documentIds: string[] };

export type PassportCorrection = {
  id: string;
  propertyId: string;
  ownerId: string;
  eventId: string;
  eventTitle: string;
  text: string;
  documentIds: string[];
  status: CorrectionStatus;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  /** Shown to the owner; for an accepted correction, also shown on the event. */
  staffNote: string | null;
};

export const CORRECTION_TEXT_MAX = 1200;

export function correctionProblems(i: CorrectionInput, events: Pick<PassportEvent, "id" | "ownerEntry">[], knownDocumentIds: readonly string[]): string[] {
  const out: string[] = [];
  const event = events.find((e) => e.id === i.eventId);
  if (!event) out.push("Choose the Passport record to correct.");
  else if (event.ownerEntry) out.push("This is your own entry: withdraw it and add it again instead.");
  const t = i.text.trim();
  if (t.length < 10 || t.length > CORRECTION_TEXT_MAX) out.push(`Say what is wrong and what it should say (10 to ${CORRECTION_TEXT_MAX} characters).`);
  if (i.documentIds.length > 5) out.push("Attach up to 5 documents.");
  if (i.documentIds.some((d) => !knownDocumentIds.includes(d))) out.push("Attach documents you have uploaded for this property.");
  return out;
}

export function correctionDecisionProblem(c: PassportCorrection, decision: "ACCEPTED" | "DECLINED", note: string): string | null {
  if (c.status !== "OPEN") return "This request has already been decided or withdrawn.";
  const n = note.trim();
  if (n.length < 10) return decision === "ACCEPTED" ? "Write the correction as it should appear on the record (at least 10 characters)." : "Tell the owner why the record stays as it is (at least 10 characters).";
  if (n.length > 600) return "Keep the note under 600 characters.";
  return null;
}

/** Adds accepted corrections to their events, oldest first; nothing else about the event changes. */
export function withCorrections(events: PassportEvent[], corrections: PassportCorrection[]): PassportEvent[] {
  const accepted = corrections.filter((c) => c.status === "ACCEPTED" && c.decidedAt && c.staffNote).sort((a, b) => (a.decidedAt ?? "").localeCompare(b.decidedAt ?? ""));
  if (!accepted.length) return events;
  return events.map((e) => {
    const mine = accepted.filter((c) => c.eventId === e.id).map((c) => ({ acceptedAt: c.decidedAt as string, text: c.staffNote as string }));
    return mine.length ? { ...e, corrections: [...(e.corrections ?? []), ...mine] } : e;
  });
}
