/**
 * Property documents (SSOT 21): statuses, what a resale purchase usually needs, and review rules.
 * Document review is evidence intelligence, not a title guarantee (SSOT 21, 22).
 */
import type { DocumentStatus, MissingDocument, PropertyDocument } from "./property.ts";
import { customerSummary, type AiDocumentReview } from "./ai-document-review.ts";

export const DOCUMENT_TYPES = [
  "Sale deed",
  "Previous title chain",
  "Encumbrance certificate",
  "Approved building plan",
  "Occupancy / completion certificate",
  "Property tax receipts",
  "Khata / mutation record",
  "Society NOC and share certificate",
  "RERA registration",
  "Electricity and water bills",
  "Other",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** Usually needed to buy a resale home, and why (shown to customers as "what is missing"). */
export const EXPECTED_FOR_RESALE: { type: DocumentType; why: string }[] = [
  { type: "Sale deed", why: "Shows the seller owns the property." },
  { type: "Previous title chain", why: "Shows how ownership passed over time." },
  { type: "Encumbrance certificate", why: "Shows registered loans or claims on the property." },
  { type: "Approved building plan", why: "Shows the building was approved as built." },
  { type: "Occupancy / completion certificate", why: "Shows the building was completed and allowed to be occupied." },
  { type: "Property tax receipts", why: "Shows taxes are paid up to date." },
];

export const documentStatusLabel: Record<DocumentStatus, string> = {
  UPLOADED: "Uploaded",
  EXTRACTED: "Details extracted",
  SOURCE_CHECKED: "Source checked",
  MATCHED: "Matches property",
  PROFESSIONALLY_REVIEWED: "Professionally reviewed",
  ISSUE_IDENTIFIED: "Issue identified",
  INCOMPLETE: "Incomplete",
  EXPIRED: "Expired",
};

export type StoredDocument = {
  id: string;
  propertyId: string;
  type: DocumentType;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  objectKey: string;
  stored: boolean;
  /** Never finished, so what had arrived was deleted. The customer sends the file again. */
  clearedAt?: string;
  status: DocumentStatus;
  documentDate: string | null;
  uploadedBy: string;
  uploadedAt: string;
  reviewer: string | null;
  notes: { at: string; author: string; text: string; status: DocumentStatus }[];
  /** The latest AI review (suggested, accepted or rejected by staff). */
  aiReview?: AiDocumentReview;
};

/** Which status changes are allowed and what they need. */
export function statusChangeProblem(doc: StoredDocument, to: DocumentStatus, note: string, reviewer: string | null): string | null {
  if (!doc.stored) return "The file has not finished uploading.";
  if (to === doc.status) return "The document already has this status.";
  if (to === "PROFESSIONALLY_REVIEWED" && !(reviewer ?? doc.reviewer)) return "Assign the professional who reviewed it.";
  if ((to === "PROFESSIONALLY_REVIEWED" || to === "ISSUE_IDENTIFIED" || to === "INCOMPLETE" || to === "EXPIRED") && note.trim().length < 5) return "Add a note explaining the status.";
  return null;
}

/** Expected documents not yet received (or only received in a state that does not count). */
export function missingDocuments(docs: StoredDocument[]): MissingDocument[] {
  const usable = new Set(docs.filter((d) => d.stored && d.status !== "EXPIRED" && d.status !== "INCOMPLETE").map((d) => d.type));
  return EXPECTED_FOR_RESALE.filter((e) => !usable.has(e.type)).map((e) => ({ type: e.type, why: e.why }));
}

/** The customer-facing shape used in the workspace's Documents section. */
export function toPropertyDocument(d: StoredDocument): PropertyDocument {
  const last = d.notes[d.notes.length - 1];
  const aiSummary = customerSummary(d.aiReview);
  return {
    id: d.id,
    type: d.type,
    status: d.status,
    source: d.reviewer ? `Uploaded by you · reviewed by ${d.reviewer}` : "Uploaded by you",
    documentDate: d.documentDate,
    relatedEvent: "",
    extraction: d.status === "UPLOADED" ? "Not started" : "Complete",
    ...(last ? { note: last.text } : {}),
    ...(aiSummary ? { aiSummary } : {}),
  };
}
