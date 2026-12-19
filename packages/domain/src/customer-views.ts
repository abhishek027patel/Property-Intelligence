/**
 * Customer workspace, search and comparison (SSOT 130.14–130.15, 131.14–131.15). Shared by both customer frontends.
 * Rules: no invented counts or urgency; missing or not-assessed values are said explicitly, never treated as zero.
 */
import type { JobStatus, PaymentStatus } from "./operations.ts";
import type { MissingDocument, PropertyWorkspace } from "./property.ts";
import { confidenceLabel, coverageLabel, formatInr, formatInrRange, sumRanges, type AssessmentCoverage } from "./trust.ts";

export type CustomerJobView = { id: string; product: string; priceInr: number; status: JobStatus; payment: PaymentStatus; requestedAt: string; scheduledAt: string | null; payOnline: boolean };
export type CustomerPropertyView = { id: string; title: string; location: string; type: string; createdAt: string; reportAvailable: boolean; jobs: CustomerJobView[] };

/* ---------------- Next action per property ---------------- */

export type NextAction =
  | { kind: "BOOK"; label: string }
  | { kind: "PAY"; label: string; jobId: string }
  | { kind: "WAIT"; label: string }
  | { kind: "OPEN_REPORT"; label: string };

const latest = (p: CustomerPropertyView) => [...p.jobs].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0] ?? null;

export function nextAction(p: CustomerPropertyView): NextAction {
  const job = latest(p);
  if (p.reportAvailable && (!job || job.status === "DELIVERED")) return { kind: "OPEN_REPORT", label: "Open the report" };
  if (!job || job.status === "CANCELLED") return { kind: "BOOK", label: job ? "Book again" : "Book an inspection" };
  if (job.payment === "PENDING" && job.payOnline) return { kind: "PAY", label: `Pay ${formatInr(job.priceInr)}`, jobId: job.id };
  const wait: Record<JobStatus, string> = {
    REQUESTED: job.payment === "PENDING" ? "We will confirm payment and a time with you" : "We are scheduling your inspection",
    SCHEDULED: "Inspection scheduled",
    IN_PROGRESS: "Inspection under way",
    SUBMITTED: "Report being prepared",
    QA_REVIEW: "Report in quality review",
    APPROVED: "Report being delivered",
    DELIVERED: "Report delivered",
    CANCELLED: "Cancelled",
  };
  return { kind: "WAIT", label: wait[job.status] };
}

/* ---------------- Dashboard groups ---------------- */

export type AttentionItem = { propertyId: string; title: string; text: string; kind: "PAY" | "DOCUMENTS" | "REPORT" };

/**
 * What needs the customer now, from real data only. `missing` holds the missing-document list per property where loaded;
 * a property without an entry is skipped rather than guessed.
 */
export function attentionItems(properties: readonly CustomerPropertyView[], missing: Readonly<Record<string, readonly MissingDocument[]>> = {}): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const p of properties) {
    const action = nextAction(p);
    if (action.kind === "PAY") items.push({ propertyId: p.id, title: p.title, text: `${action.label} to confirm the inspection`, kind: "PAY" });
    const m = missing[p.id];
    if (m && m.length > 0 && latest(p)?.status !== "CANCELLED") items.push({ propertyId: p.id, title: p.title, text: `${m.length} document${m.length === 1 ? "" : "s"} usually needed for a resale purchase not uploaded yet`, kind: "DOCUMENTS" });
  }
  return items;
}

export type DashboardGroups<P extends CustomerPropertyView = CustomerPropertyView> = { inProgress: P[]; reportsReady: P[]; notBooked: P[] };

export function dashboardGroups<P extends CustomerPropertyView>(properties: readonly P[]): DashboardGroups<P> {
  const groups: DashboardGroups<P> = { inProgress: [], reportsReady: [], notBooked: [] };
  for (const p of properties) {
    const a = nextAction(p).kind;
    if (a === "OPEN_REPORT") groups.reportsReady.push(p);
    else if (a === "BOOK") groups.notBooked.push(p);
    else groups.inProgress.push(p);
  }
  return groups;
}

/* ---------------- Search ---------------- */

export type SearchKind = "property" | "finding" | "document" | "passport";
export type SearchEntry = { kind: SearchKind; propertyId: string; title: string; detail: string; path: string };

export const searchKindLabel: Record<SearchKind, string> = { property: "Properties", finding: "Findings", document: "Documents", passport: "Passport" };

/** Builds the searchable list from the customer's own properties and their delivered reports. Paths are relative to a property. */
export function searchIndex(properties: readonly CustomerPropertyView[], workspaces: readonly PropertyWorkspace[]): SearchEntry[] {
  const entries: SearchEntry[] = properties.map((p) => ({ kind: "property", propertyId: p.id, title: p.title, detail: `${p.id} · ${p.location} · ${p.type}`, path: "" }));
  for (const w of workspaces) {
    const id = w.property.id;
    for (const f of w.report.findings) entries.push({ kind: "finding", propertyId: id, title: f.title, detail: `${f.id} · ${f.system} · ${f.location}`, path: `report#${f.id}` });
    for (const d of w.records.documents) entries.push({ kind: "document", propertyId: id, title: d.type, detail: `${d.id} · ${d.source}`, path: "documents" });
    for (const e of w.records.passport) entries.push({ kind: "passport", propertyId: id, title: e.title, detail: `${e.date} · ${e.kind}`, path: "passport" });
  }
  return entries;
}

/** Every word must match the title or detail (case-insensitive). Empty query returns nothing. */
export function searchEntries(entries: readonly SearchEntry[], query: string, kinds: readonly SearchKind[] = ["property", "finding", "document", "passport"]): SearchEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return entries.filter((e) => kinds.includes(e.kind) && words.every((w) => `${e.title} ${e.detail}`.toLowerCase().includes(w)));
}

/* ---------------- Comparison ---------------- */

export const NOT_AVAILABLE = "Not available";

export type ComparisonRow = { label: string; values: string[]; note?: string };

function coverageSummary(w: PropertyWorkspace): string {
  const counts = new Map<AssessmentCoverage, number>();
  for (const s of w.report.systems) counts.set(s.coverage, (counts.get(s.coverage) ?? 0) + 1);
  const order: AssessmentCoverage[] = ["ASSESSED", "LIMITED", "NOT_ACCESSIBLE", "NOT_ASSESSED"];
  const parts = order.filter((c) => counts.get(c)).map((c) => `${counts.get(c)} ${coverageLabel[c].toLowerCase()}`);
  return parts.length ? `${parts.join(", ")} (of ${w.report.systems.length} systems)` : NOT_AVAILABLE;
}

/** Rows for 2–4 delivered reports. Only fields the data supports; nothing missing is shown as zero. */
export function comparisonRows(workspaces: readonly PropertyWorkspace[]): ComparisonRow[] {
  const col = (f: (w: PropertyWorkspace) => string) => workspaces.map(f);
  return [
    { label: "Property", values: col((w) => `${w.property.title}, ${w.property.location}`) },
    { label: "Type", values: col((w) => w.property.type) },
    { label: "Asking price", values: col((w) => (w.records.costs.negotiation.askingPrice === null ? "Not provided" : formatInr(w.records.costs.negotiation.askingPrice))) },
    { label: "Assessment coverage", values: col(coverageSummary), note: "Not assessed is not the same as no problem found." },
    { label: "Critical or high findings", values: col((w) => String(w.report.findings.filter((f) => f.severity === "CRITICAL" || f.severity === "HIGH").length)) },
    { label: "All findings", values: col((w) => String(w.report.findings.length)) },
    { label: "Needing professional review", values: col((w) => String(w.report.findings.filter((f) => f.professionalReview === "REQUIRED").length)) },
    { label: "Evidence items", values: col((w) => String(w.report.evidenceCount)) },
    { label: "Documents", values: col((w) => `${w.records.documents.length} received · ${w.records.missingDocuments.length} usually needed not received`) },
    { label: "Estimated remediation", values: col((w) => (w.report.remediation.max > 0 ? formatInrRange(w.report.remediation) : NOT_AVAILABLE)), note: "Platform estimates, not quotes." },
    {
      label: "Five-year ownership cost",
      note: "Price, buying costs, repairs and five years of running costs, from your figures. Optional spend is left out.",
      values: col((w) => {
        const counted = w.records.costs.ownership.filter((o) => !o.optional);
        // Without the price the total would understate the cost, so it is not shown.
        if (!counted.some((o) => o.horizon === "CASH_NOW" && o.label.startsWith("Purchase price"))) return NOT_AVAILABLE;
        return formatInrRange(sumRanges(counted.map((o) => o.range)));
      }),
    },
    { label: "Report confidence", values: col((w) => `${confidenceLabel[w.report.confidence.band]}: ${w.report.confidence.basis}`) },
    { label: "Report issued", values: col((w) => w.report.issuedAt) },
  ];
}

export function compareProblem(count: number): string | null {
  if (count < 2) return "Choose at least two properties with a delivered report.";
  if (count > 4) return "Compare up to four properties at a time.";
  return null;
}
