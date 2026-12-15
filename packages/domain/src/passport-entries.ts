/**
 * Owner entries in the Property Passport (SSOT 12, 130.11). Owners add what happened to their property after the
 * report: repairs, renovations, maintenance, warranties. Each entry says honestly how far it is verified: owner
 * reported until staff have checked it against an attached document. The Passport is a structured record, not a
 * legal title certificate or a guarantee of completeness.
 */
import type { PassportEvent, RecordVerification } from "./property.ts";

export const OWNER_ENTRY_KINDS = ["Repair", "Renovation", "Maintenance", "Warranty"] as const;
export type OwnerEntryKind = (typeof OWNER_ENTRY_KINDS)[number];

export type OwnerEntryInput = {
  date: string; // ISO date, not in the future
  kind: OwnerEntryKind;
  title: string;
  provider: string | null;
  /** What the owner says they paid, in rupees. An actual cost as reported, never an estimate. */
  actualCost: number | null;
  warranty: string | null;
  /** Ids of documents already uploaded to this property (invoice, warranty card, completion letter). */
  documentIds: string[];
};

export type PassportEntry = OwnerEntryInput & {
  id: string;
  propertyId: string;
  ownerId: string;
  createdAt: string;
  verification: Extract<RecordVerification, "OWNER_REPORTED" | "DOCUMENT_RECORDED">;
  verifiedBy: string | null;
  verifiedAt: string | null;
  verificationNote: string | null;
  status: "ACTIVE" | "WITHDRAWN" | "ERASED";
};

/** Everything wrong with an entry, in plain words. `knownDocumentIds` are the property's uploaded documents. */
export function ownerEntryProblems(input: OwnerEntryInput, today: string, knownDocumentIds: string[]): string[] {
  const problems: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date))) problems.push("Give the date the work was done.");
  else if (input.date > today) problems.push("The date is in the future. Add work once it is done.");
  else if (input.date < "1950-01-01") problems.push("The date looks too early.");
  if (!OWNER_ENTRY_KINDS.includes(input.kind)) problems.push("Choose what kind of record this is.");
  if (input.title.trim().length < 5) problems.push("Say briefly what was done.");
  if (input.actualCost !== null && (!Number.isFinite(input.actualCost) || input.actualCost <= 0 || input.actualCost > 10_00_00_000)) problems.push("The amount paid must be a positive amount in rupees.");
  if (input.kind === "Warranty" && !input.warranty?.trim()) problems.push("Say what the warranty covers and until when.");
  const unknown = input.documentIds.filter((id) => !knownDocumentIds.includes(id));
  if (unknown.length) problems.push("Attach only documents uploaded to this property.");
  return problems;
}

/** Why staff cannot mark an entry as document recorded, or null. */
export function verifyProblem(entry: PassportEntry, level: PassportEntry["verification"], note: string): string | null {
  if (entry.status !== "ACTIVE") return "This entry was withdrawn or erased.";
  if (level === "DOCUMENT_RECORDED" && entry.documentIds.length === 0) return "Only an entry with an attached document can be marked as document recorded.";
  if (note.trim().length < 5) return "Say what you checked.";
  return null;
}

/** An active entry as a Passport timeline event. */
export function entryToEvent(entry: PassportEntry): PassportEvent {
  return {
    id: entry.id,
    date: entry.date,
    title: entry.title,
    kind: entry.kind,
    verification: entry.verification,
    provider: entry.provider,
    actualCost: entry.actualCost,
    documents: entry.documentIds,
    evidenceCount: 0,
    warranty: entry.warranty,
    ownerEntry: true,
  };
}

/** The published Passport plus the owner's active entries, oldest first. */
export function mergePassport(published: PassportEvent[], entries: PassportEntry[]): PassportEvent[] {
  return [...published, ...entries.filter((e) => e.status === "ACTIVE").map(entryToEvent)].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/** An entry with the owner's content removed (account deletion). */
export function eraseEntry(entry: PassportEntry): PassportEntry {
  return { ...entry, title: "Erased", provider: null, actualCost: null, warranty: null, documentIds: [], verificationNote: null, status: "ERASED" };
}
