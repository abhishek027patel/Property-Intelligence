import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { approveAndPublish, itemsProblems, newDraftFrom, returnToDraft, submitForReview, type ChecklistVersion, type ChecklistVersionItem } from "../src/checklists.ts";
import { checkSubmission } from "../src/inspection-rules.ts";
import { coverageFromInspection, qaItemsFromInspection, reportFindingsFromInspection } from "../src/inspection-handoff.ts";
import { publishWorkspace } from "../src/publish.ts";
import { duplicateCandidates, mergeProblem, searchProperties, similarity, type PropertyRecordView } from "../src/property-records.ts";
import { dashboardMetrics } from "../src/metrics.ts";
import { aiUsage, analytics, type AiCall, type AiPrice } from "../src/analytics.ts";
import * as support from "../src/support.ts";
import * as privacy from "../src/privacy.ts";
import { missingDocuments, statusChangeProblem, type StoredDocument } from "../src/documents.ts";
import type { DocumentStatus } from "../src/property.ts";
import { coverageProblems, forbiddenWording, reportProblems, type ReportDraft } from "../src/report.ts";
import type { ChecklistItem, InspectionDraft } from "../src/inspection.ts";
import { schedulingProblems, workload, type InspectorProfile } from "../src/inspectors.ts";
import type { OpsJob } from "../src/operations.ts";
import { defaultSettings, settingsProblems, withDefaults, type PlatformSettings } from "../src/settings.ts";
import { quote, type Offer, type Product } from "../src/pricing.ts";
import { cityServed, visibleAnnouncement, type Announcement } from "../src/site.ts";
import { enabledChangeProblem, inviteProblems, isEmail, roleChangeProblem, type Invite, type StaffAccount } from "../src/staff.ts";

/**
 * Shared rule cases (test/vectors/*.json). The Java services run the same files, so a rule cannot change in one place only.
 */
const load = (name: string) => JSON.parse(readFileSync(new URL(`./vectors/${name}.json`, import.meta.url), "utf8"));

const full = (j: Record<string, unknown>): OpsJob =>
  ({ propertyId: "P", propertyTitle: "Flat", customerName: "C", product: "Inspection + Report", priceInr: 14900, payment: "PAID",
    requestedAt: "2026-01-10T10:00:00+05:30", customerNotes: "", internalNotes: "", audit: [], ...j }) as unknown as OpsJob;

const inspectors = load("inspectors") as {
  schedulingProblems: { name: string; inspector: InspectorProfile; job: Pick<OpsJob, "id" | "city">; scheduledAt: string; jobs: Record<string, unknown>[]; expected: string[] }[];
  workload: { name: string; inspectorId: string; jobs: Record<string, unknown>[]; expected: unknown }[];
};

for (const c of inspectors.schedulingProblems) {
  test(`schedulingProblems: ${c.name}`, () => {
    assert.deepEqual(schedulingProblems(c.inspector, c.job, c.scheduledAt, c.jobs.map(full)), c.expected);
  });
}

for (const c of inspectors.workload) {
  test(`workload: ${c.name}`, () => {
    assert.deepEqual(workload(c.inspectorId, c.jobs.map(full)), c.expected);
  });
}

const checklists = load("checklists") as {
  itemsProblems: { name: string; items: ChecklistVersionItem[]; expected: string[] }[];
  submitForReview: { name: string; version: ChecklistVersion; at: string; expected: unknown }[];
  returnToDraft: { name: string; version: ChecklistVersion; expected: unknown }[];
  approveAndPublish: { name: string; version: ChecklistVersion; approver: string; at: string; all: ChecklistVersion[]; expected: unknown }[];
  newDraftFrom: { name: string; base: ChecklistVersion; author: string; all: ChecklistVersion[]; expected: ChecklistVersion }[];
};

for (const c of checklists.itemsProblems) test(`itemsProblems: ${c.name}`, () => assert.deepEqual(itemsProblems(c.items), c.expected));
for (const c of checklists.submitForReview) test(`submitForReview: ${c.name}`, () => assert.deepEqual(submitForReview(c.version, c.at), c.expected));
for (const c of checklists.returnToDraft) test(`returnToDraft: ${c.name}`, () => assert.deepEqual(returnToDraft(c.version), c.expected));
for (const c of checklists.approveAndPublish) {
  test(`approveAndPublish: ${c.name}`, () => assert.deepEqual(approveAndPublish(c.version, c.approver, c.at, c.all), c.expected));
}
for (const c of checklists.newDraftFrom) test(`newDraftFrom: ${c.name}`, () => assert.deepEqual(newDraftFrom(c.base, c.author, c.all), c.expected));

type ApiDraft = Omit<InspectionDraft, "results"> & { results: Record<string, Record<string, unknown> & { photoEvidenceIds: string[] }> };
/** API drafts reference uploaded evidence ids; the rules only need the photos (same as toRulesDraft in the monolith). */
const toRules = (d: ApiDraft): InspectionDraft =>
  ({ ...d, results: Object.fromEntries(Object.entries(d.results).map(([k, v]) => [k, { ...v, photos: v.photoEvidenceIds.map((id) => ({ id, name: id, thumbnail: "", capturedAt: "" })) }])) }) as unknown as InspectionDraft;

const inspection = load("inspection") as {
  checklist: ChecklistItem[];
  checkSubmission: { name: string; draft: ApiDraft; expected: unknown }[];
  qaItemsFromInspection: { name: string; draft: ApiDraft; expected: unknown }[];
};

for (const c of inspection.checkSubmission) {
  test(`checkSubmission: ${c.name}`, () => {
    const s = checkSubmission(toRules(c.draft), inspection.checklist);
    assert.deepEqual(
      { ready: s.ready, completeCount: s.completeCount, totalCount: s.totalCount, findingCount: s.findingCount, notCheckedIn: s.notCheckedIn,
        incomplete: s.incomplete.map((x) => ({ itemId: x.item.id, problems: x.problems })), roomIssues: s.roomIssues.map((x) => ({ roomId: x.room.id, problems: x.problems })) },
      c.expected,
    );
  });
}
for (const c of inspection.qaItemsFromInspection) {
  test(`qaItemsFromInspection: ${c.name}`, () => assert.deepEqual(qaItemsFromInspection(toRules(c.draft), inspection.checklist), c.expected));
}

const report = load("report") as {
  reportProblems: { name: string; draft: ReportDraft; expected: string[] }[];
  forbiddenWording: { text: string; expected: string | null }[];
  reportFindingsFromInspection: { checklist: ChecklistItem[]; cases: { name: string; draft: ApiDraft; expected: unknown }[] };
};

for (const c of report.reportProblems) test(`reportProblems: ${c.name}`, () => assert.deepEqual(reportProblems(c.draft), c.expected));
for (const c of report.forbiddenWording) test(`forbiddenWording: ${c.text}`, () => assert.equal(forbiddenWording(c.text), c.expected));
for (const c of report.reportFindingsFromInspection.cases) {
  test(`reportFindingsFromInspection: ${c.name}`, () =>
    assert.deepEqual(reportFindingsFromInspection(toRules(c.draft), report.reportFindingsFromInspection.checklist), c.expected));
}

const seen = load("report") as {
  coverageFromInspection: { checklist: ChecklistItem[]; cases: { name: string; draft: ApiDraft; expected: unknown }[] };
  coverageProblems: { name: string; draft: ReportDraft; inspected: ReportDraft["systems"] | null; expected: string[] }[];
};
for (const c of seen.coverageFromInspection.cases) test(`coverageFromInspection: ${c.name}`, () => assert.deepEqual(coverageFromInspection(toRules(c.draft), seen.coverageFromInspection.checklist), c.expected));
for (const c of seen.coverageProblems) test(`coverageProblems: ${c.name}`, () => assert.deepEqual(coverageProblems(c.draft, c.inspected), c.expected));

const publish = load("publish") as { publishWorkspace: { name: string; input: Parameters<typeof publishWorkspace>[0]; expected: unknown }[] };
for (const c of publish.publishWorkspace) test(`publishWorkspace: ${c.name}`, () => assert.deepEqual(publishWorkspace(c.input), c.expected));

const records = load("records") as {
  similarity: { a: string; b: string; expected: number }[];
  duplicateCandidates: { name: string; target: PropertyRecordView; all: PropertyRecordView[]; expected: unknown }[];
  mergeProblem: { name: string; from: PropertyRecordView; into: PropertyRecordView; expected: string | null }[];
  searchProperties: { all: PropertyRecordView[]; customerNames: Record<string, string>; cases: { q: string; expected: string[] }[] };
  dashboardMetrics: { name: string; jobs: Record<string, unknown>[]; inspectorIds: string[]; expected: unknown }[];
};
for (const c of records.similarity) test(`similarity: "${c.a}" / "${c.b}"`, () => assert.equal(similarity(c.a, c.b), c.expected));
for (const c of records.duplicateCandidates) test(`duplicateCandidates: ${c.name}`, () => assert.deepEqual(duplicateCandidates(c.target, c.all), c.expected));
for (const c of records.mergeProblem) test(`mergeProblem: ${c.name}`, () => assert.equal(mergeProblem(c.from, c.into), c.expected));
for (const c of records.searchProperties.cases) {
  test(`searchProperties: "${c.q}"`, () => assert.deepEqual(searchProperties(records.searchProperties.all, c.q, records.searchProperties.customerNames).map((p) => p.id), c.expected));
}
for (const c of records.dashboardMetrics) test(`dashboardMetrics: ${c.name}`, () => assert.deepEqual(dashboardMetrics(c.jobs.map(full), c.inspectorIds), c.expected));

const documents = load("documents") as {
  statusChangeProblem: { name: string; doc: StoredDocument; to: DocumentStatus; note: string; reviewer: string | null; expected: string | null }[];
  missingDocuments: { name: string; docs: StoredDocument[]; expected: unknown }[];
};
for (const c of documents.statusChangeProblem) test(`statusChangeProblem: ${c.name}`, () => assert.equal(statusChangeProblem(c.doc, c.to, c.note, c.reviewer), c.expected));
for (const c of documents.missingDocuments) test(`missingDocuments: ${c.name}`, () => assert.deepEqual(missingDocuments(c.docs), c.expected));

const ai = load("ai") as { aiUsage: { name: string; calls: AiCall[]; prices: AiPrice[]; from: string | null; to: string | null; expected: unknown }[] };
for (const c of ai.aiUsage) test(`aiUsage: ${c.name}`, () => assert.deepEqual(aiUsage(c.calls, c.prices, c.from, c.to), c.expected));

const sup = load("support") as Record<string, { name: string; [k: string]: unknown }[]>;
type C = support.SupportCase;
for (const c of sup.newCase!) test(`newCase: ${c.name}`, () => assert.deepEqual(support.newCase(c.input as Parameters<typeof support.newCase>[0]), c.expected));
for (const c of sup.addMessage!) test(`addMessage: ${c.name}`, () => assert.deepEqual(support.addMessage(c.case as C, c.message as support.CaseMessage), c.expected));
for (const c of sup.setStatus!) test(`setStatus: ${c.name}`, () => assert.deepEqual(support.setStatus(c.case as C, c.status as support.CaseStatus, c.at as string), c.expected));
for (const c of sup.advanceStage!) test(`advanceStage: ${c.name}`, () => assert.deepEqual(support.advanceStage(c.case as C, c.to as support.DisputeStage, c.at as string), c.expected));
for (const c of sup.recordOutcome!) {
  test(`recordOutcome: ${c.name}`, () => assert.deepEqual(support.recordOutcome(c.case as C, c.outcome as { kind: support.DisputeOutcome; note: string; decidedBy: string }, c.at as string), c.expected));
}
for (const c of sup.customerView!) test(`customerView: ${c.name}`, () => assert.deepEqual(support.customerView(c.case as C), c.expected));

const pv = load("privacy") as {
  pseudonym: { requestId: string; expected: string };
  currentConsents: { name: string; records: privacy.ConsentRecord[]; customerId: string; expected: unknown }[];
  needsAcceptance: { name: string; records: privacy.ConsentRecord[]; customerId: string; policies: privacy.PolicyVersions; expected: boolean }[];
  consentChangeProblem: { purpose: privacy.ConsentPurpose; granted: boolean; expected: string | null }[];
  deletionPlan: { name: string; input: privacy.DeletionInput; expected: unknown }[];
  anonymiseJob: { name: string; job: OpsJob; requestId: string; expected: unknown }[];
  anonymiseCase: { name: string; case: support.SupportCase; requestId: string; expected: unknown }[];
  eraseDocument: { name: string; doc: StoredDocument; expected: unknown }[];
  deletionRequestProblem: { name: string; existing: privacy.DeletionRequest[]; customerId: string; expected: string | null }[];
};
test("pseudonym", () => assert.equal(privacy.pseudonym(pv.pseudonym.requestId), pv.pseudonym.expected));
for (const c of pv.currentConsents) test(`currentConsents: ${c.name}`, () => assert.deepEqual(privacy.currentConsents(c.records, c.customerId), c.expected));
for (const c of pv.needsAcceptance) test(`needsAcceptance: ${c.name}`, () => assert.equal(privacy.needsAcceptance(c.records, c.customerId, c.policies), c.expected));
for (const c of pv.consentChangeProblem) test(`consentChangeProblem: ${c.purpose} ${c.granted}`, () => assert.equal(privacy.consentChangeProblem(c.purpose, c.granted), c.expected));
for (const c of pv.deletionPlan) test(`deletionPlan: ${c.name}`, () => assert.deepEqual(privacy.deletionPlan(c.input), c.expected));
for (const c of pv.anonymiseJob) test(`anonymiseJob: ${c.name}`, () => assert.deepEqual(JSON.parse(JSON.stringify(privacy.anonymiseJob(c.job, c.requestId))), c.expected));
for (const c of pv.anonymiseCase) test(`anonymiseCase: ${c.name}`, () => assert.deepEqual(privacy.anonymiseCase(c.case, c.requestId), c.expected));
for (const c of pv.eraseDocument) test(`eraseDocument: ${c.name}`, () => assert.deepEqual(privacy.eraseDocument(c.doc), c.expected));
for (const c of pv.deletionRequestProblem) test(`deletionRequestProblem: ${c.name}`, () => assert.equal(privacy.deletionRequestProblem(c.existing, c.customerId), c.expected));

// ---------- settings (document-service: configuration) ----------
const st = load("settings") as {
  defaultSettings: PlatformSettings;
  settingsProblems: { name: string; settings: PlatformSettings; expected: string[] }[];
  withDefaults: { name: string; saved: Partial<PlatformSettings>; expected: PlatformSettings }[];
};
test("defaultSettings", () => assert.deepEqual(defaultSettings(), st.defaultSettings));
for (const c of st.settingsProblems) test(`settingsProblems: ${c.name}`, () => assert.deepEqual(settingsProblems(c.settings), c.expected));
for (const c of st.withDefaults) test(`withDefaults: ${c.name}`, () => assert.deepEqual(withDefaults(c.saved), c.expected));

// ---------- analytics (document-service) ----------
const an = load("analytics") as { analytics: { name: string; input: Parameters<typeof analytics>[0]; expected: unknown }[] };
for (const c of an.analytics) test(`analytics: ${c.name}`, () => assert.deepEqual(analytics(c.input), c.expected));

// ---------- pricing and site (inspection-service, document-service) ----------
const pr = load("pricing") as {
  products: Product[]; offers: Offer[]; at: string;
  quote: { name: string; product: string; city: string; coupon: string | null; uses: Record<string, number>; expected: unknown }[];
  cityServed: { cities: string[]; city: string; expected: boolean }[];
  visibleAnnouncement: { a: Announcement | null; at: string; expected: unknown }[];
};
for (const c of pr.quote) test(`quote: ${c.name}`, () => assert.deepEqual(quote({ products: pr.products, offers: pr.offers, uses: c.uses, product: c.product, city: c.city, coupon: c.coupon, at: pr.at }), c.expected));
for (const c of pr.cityServed) test(`cityServed: ${c.city}`, () => assert.equal(cityServed(c.cities, c.city), c.expected));
for (const c of pr.visibleAnnouncement) test(`visibleAnnouncement: ${c.a?.text ?? "none"}`, () => assert.deepEqual(visibleAnnouncement(c.a, c.at), c.expected));

// ---------- staff accounts (gateway) ----------
const sf = load("staff") as {
  isEmail: { value: string; expected: boolean }[];
  inviteProblems: { invite: Invite; existing: StaffAccount[]; expected: string[] }[];
  roleChangeProblem: { accounts: StaffAccount[]; actorId: string; targetId: string; roles: string[]; expected: string | null }[];
  enabledChangeProblem: { accounts: StaffAccount[]; actorId: string; targetId: string; enabled: boolean; expected: string | null }[];
};
for (const c of sf.isEmail) test(`isEmail: ${c.value.slice(0, 30)}`, () => assert.equal(isEmail(c.value), c.expected));
for (const c of sf.inviteProblems) test(`inviteProblems: ${c.invite.email}`, () => assert.deepEqual(inviteProblems(c.invite, c.existing), c.expected));
for (const c of sf.roleChangeProblem) test(`roleChangeProblem: ${c.actorId} → ${c.targetId}`, () => assert.equal(roleChangeProblem(c.accounts, c.actorId, c.targetId, c.roles), c.expected));
for (const c of sf.enabledChangeProblem) test(`enabledChangeProblem: ${c.actorId} → ${c.targetId}`, () => assert.equal(enabledChangeProblem(c.accounts, c.actorId, c.targetId, c.enabled), c.expected));
