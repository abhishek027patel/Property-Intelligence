import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  acceptProblem,
  againstEstimate,
  applyProjectAction,
  applyVendorDecision,
  canQuoteProblem,
  confirmedCompletions,
  leadEligibilityProblems,
  leadView,
  looksLikeContact,
  matchVendors,
  projectActionProblem,
  projectToPassportEvent,
  quoteProblems,
  quoteRequestProblems,
  vendorDecisionProblem,
  vendorProfileProblems,
  vendorStates,
  type Project,
  type ProjectAction,
  type ProjectActor,
  type Quote,
  type QuoteInput,
  type QuoteRequest,
  type Vendor,
  type VendorDecision,
  type VendorProfileInput,
} from "../src/vendors.ts";

const profile: VendorProfileInput = {
  businessName: "Sample Waterproofing Works",
  contactName: "Sample Owner",
  phone: "+919876543210",
  gstin: "23ABCDE1234F1Z5",
  categories: ["Waterproofing", "Electrical"],
  cities: ["Indore"],
  yearsInBusiness: 8,
  about: "Terrace and wall waterproofing.",
};

const fresh = (id = "V-1"): Vendor => ({
  ...profile,
  id,
  userId: `u-${id}`,
  email: null,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  documents: [{ fileId: "F-1", kind: "GST certificate", fileName: "gst.pdf", uploadedAt: "2026-12-01T00:00:00Z" }],
  businessVerified: null,
  licences: [],
  platformApproved: null,
  suspended: null,
});

const approved = (id = "V-1"): Vendor => {
  let v = fresh(id);
  v = applyVendorDecision(v, { type: "VERIFY_BUSINESS", note: "GST certificate matches the business name" }, "Ops", "2026-12-02T00:00:00Z");
  return applyVendorDecision(v, { type: "APPROVE", note: "Reference calls done" }, "Ops", "2026-12-02T00:00:00Z");
};

test("profile: business, contact, Indian mobile, GSTIN format, work and cities", () => {
  assert.deepEqual(vendorProfileProblems(profile), []);
  assert.match(vendorProfileProblems({ ...profile, phone: "98765" }).join(), /mobile/);
  assert.match(vendorProfileProblems({ ...profile, gstin: "ABC" }).join(), /GSTIN/);
  assert.deepEqual(vendorProfileProblems({ ...profile, gstin: null }), []);
  assert.match(vendorProfileProblems({ ...profile, categories: [] }).join(), /kind of work/);
});

test("the five states stay separate: registered, verified, licensed, approved, historically verified", () => {
  const v = fresh();
  const states = vendorStates(v, 0, "2026-12-16");
  assert.equal(states.registered.yes, true);
  assert.equal(states.verified.yes, false);
  assert.equal(states.platformApproved.yes, false);
  assert.deepEqual(states.licensed.categories, []);
  assert.equal(states.historicallyVerified.yes, false);
  const a = approved();
  assert.equal(vendorStates(a, 0, "2026-12-16").platformApproved.yes, true);
  assert.equal(vendorStates(a, 0, "2026-12-16").historicallyVerified.yes, false, "approval is not a track record");
  assert.equal(vendorStates(a, 3, "2026-12-16").historicallyVerified.yes, true);
});

test("staff decisions need a note, a document, and verification before approval", () => {
  const v = fresh();
  assert.match(vendorDecisionProblem(v, { type: "APPROVE", note: "Looks fine to me" }, "2026-12-16") ?? "", /Verify the business/);
  assert.match(vendorDecisionProblem({ ...v, documents: [] }, { type: "VERIFY_BUSINESS", note: "Checked the GST portal" }, "2026-12-16") ?? "", /uploaded document/);
  assert.match(vendorDecisionProblem(v, { type: "VERIFY_BUSINESS", note: "ok" }, "2026-12-16") ?? "", /Say what/);
  assert.match(
    vendorDecisionProblem(v, { type: "ADD_LICENCE", category: "Electrical", number: "EL-123", authority: "MP Electrical Licensing Board", expiresOn: null, note: "Licence checked" }, "2026-12-16") ?? "",
    /licence document/,
  );
});

test("leads go only to verified, approved, unsuspended vendors in the category and city; electrical needs a licence", () => {
  const a = approved();
  assert.deepEqual(leadEligibilityProblems(a, "Waterproofing", "indore", "2026-12-16"), []);
  assert.match(leadEligibilityProblems(a, "Electrical", "Indore", "2026-12-16").join(), /licence/);
  assert.match(leadEligibilityProblems(a, "Waterproofing", "Pune", "2026-12-16").join(), /Pune/);
  assert.match(leadEligibilityProblems(fresh(), "Waterproofing", "Indore", "2026-12-16").join(), /Not approved/);
  const suspended = applyVendorDecision(a, { type: "SUSPEND", reason: "Customer complaint under review" }, "Ops", "2026-12-10T00:00:00Z");
  assert.match(leadEligibilityProblems(suspended, "Waterproofing", "Indore", "2026-12-16").join(), /Suspended/);
  const withLicence = { ...a, documents: [...a.documents, { fileId: "F-2", kind: "Professional licence" as const, fileName: "licence.pdf", uploadedAt: "2026-12-01T00:00:00Z" }] };
  const licensed = applyVendorDecision(withLicence, { type: "ADD_LICENCE", category: "Electrical", number: "EL-123", authority: "MP Electrical Licensing Board", expiresOn: "2027-01-01", note: "Licence checked" }, "Ops", "2026-12-03T00:00:00Z");
  assert.deepEqual(leadEligibilityProblems(licensed, "Electrical", "Indore", "2026-12-16"), []);
  assert.match(leadEligibilityProblems(licensed, "Electrical", "Indore", "2027-02-01").join(), /licence/, "an expired licence stops electrical leads");
});

test("matching is neutral: eligible vendors only, at most five, order fixed per request but different across requests", () => {
  const vendors = Array.from({ length: 8 }, (_, i) => approved(`V-${i}`));
  const a = matchVendors([...vendors, fresh("V-X")], { id: "QR-1", category: "Waterproofing", city: "Indore" }, "2026-12-16");
  assert.equal(a.length, 5);
  assert.ok(!a.some((v) => v.id === "V-X"));
  assert.deepEqual(matchVendors(vendors, { id: "QR-1", category: "Waterproofing", city: "Indore" }, "2026-12-16").map((v) => v.id), a.map((v) => v.id));
  const firsts = new Set(Array.from({ length: 40 }, (_, i) => matchVendors(vendors, { id: `QR-${i}`, category: "Waterproofing", city: "Indore" }, "2026-12-16")[0]!.id));
  assert.ok(firsts.size >= 5, "different requests put different vendors first");
});

const request: QuoteRequest = {
  id: "QR-1",
  propertyId: "P-1",
  customerId: "c-1",
  startedBy: "customer",
  findingId: "F-014",
  category: "Waterproofing",
  city: "Indore",
  propertyType: "Apartment",
  title: "North wall damp",
  scope: "Find the source of moisture on the north bedroom wall and fix it.",
  sharedEvidence: [{ id: "E-1", label: "North wall" }],
  estimate: { min: 18000, max: 34000 },
  estimateBasis: "Platform estimate",
  consentAt: "2026-12-16T00:00:00Z",
  invitedVendorIds: ["V-1"],
  status: "OPEN",
  createdAt: "2026-12-16T00:00:00Z",
  expiresAt: "2026-12-30T00:00:00Z",
  acceptedQuoteId: null,
  closedReason: null,
};

test("quote requests need consent, a usable description, no contact details, and only the finding's photos", () => {
  const input = { findingId: "F-014", category: "Waterproofing" as const, title: "North wall damp", scope: request.scope, sharedEvidenceIds: ["E-1"], consent: true };
  assert.deepEqual(quoteRequestProblems(input, ["E-1"]), []);
  assert.match(quoteRequestProblems({ ...input, consent: false }, ["E-1"]).join(), /Agree/);
  assert.match(quoteRequestProblems({ ...input, scope: "Call me on 98765 43210 to discuss the wall" }, ["E-1"]).join(), /phone numbers/);
  assert.match(quoteRequestProblems({ ...input, sharedEvidenceIds: ["E-9"] }, ["E-1"]).join(), /this finding/);
});

test("contact details are spotted without a backtracking pattern", () => {
  assert.equal(looksLikeContact("Call 98765 43210"), true);
  assert.equal(looksLikeContact("mail me at a.b@example.com please"), true);
  assert.equal(looksLikeContact("Wall is 3.5 m wide, 2 coats"), false);
  assert.equal(looksLikeContact("!".repeat(50_000)), false);
});

test("vendors see a lead without the customer, the estimate or the other invited vendors", () => {
  const lead = leadView(request) as Record<string, unknown>;
  for (const hidden of ["customerId", "estimate", "estimateBasis", "invitedVendorIds", "consentAt"]) assert.ok(!(hidden in lead), hidden);
});

const quoteInput: QuoteInput = {
  lines: [{ description: "Moisture tracing", amountInr: 4000 }, { description: "Injection and repaint", amountInr: 22000 }],
  gstIncluded: true,
  validUntil: "2027-01-15",
  startWithinDays: 7,
  durationDays: 4,
  warrantyMonths: 12,
  warrantyTerms: "Leakage through the treated wall",
  notes: "",
};

test("quotes: priced lines, a validity date within 90 days, a warranty described, only on open requests sent to you", () => {
  assert.deepEqual(quoteProblems(quoteInput, "2026-12-16"), []);
  assert.match(quoteProblems({ ...quoteInput, lines: [] }, "2026-12-16").join(), /at least one line/);
  assert.match(quoteProblems({ ...quoteInput, validUntil: "2027-06-01" }, "2026-12-16").join(), /90 days/);
  assert.match(quoteProblems({ ...quoteInput, warrantyTerms: "" }, "2026-12-16").join(), /warranty covers/);
  assert.equal(canQuoteProblem(request, approved("V-1"), "2026-12-17T00:00:00Z", "2026-12-17"), null);
  assert.match(canQuoteProblem(request, approved("V-2"), "2026-12-17T00:00:00Z", "2026-12-17") ?? "", /not sent to you/);
  assert.match(canQuoteProblem(request, approved("V-1"), "2027-01-02T00:00:00Z", "2027-01-02") ?? "", /expired/);
  assert.match(canQuoteProblem(request, { ...approved("V-1"), suspended: { at: "", by: "", note: "", reason: "Complaints" } }, "2026-12-17T00:00:00Z", "2026-12-17") ?? "", /suspended/);
  assert.match(canQuoteProblem(request, { ...approved("V-1"), platformApproved: null }, "2026-12-17T00:00:00Z", "2026-12-17") ?? "", /not approved/);
});

test("a quote is compared with the estimate, not judged by it; only a current quote can be accepted", () => {
  assert.equal(againstEstimate(26000, request.estimate), "within");
  assert.equal(againstEstimate(40000, request.estimate), "above");
  assert.equal(againstEstimate(40000, null), null);
  const quote: Quote = { ...quoteInput, id: "Q-1", requestId: "QR-1", vendorId: "V-1", vendorName: "Sample", version: 1, totalInr: 26000, status: "SUBMITTED", submittedAt: "2026-12-17T00:00:00Z", decidedAt: null };
  assert.equal(acceptProblem(request, quote, approved("V-1"), "2026-12-18T00:00:00Z", "2026-12-18"), null);
  assert.match(acceptProblem(request, quote, { ...approved("V-1"), suspended: { at: "", by: "", note: "", reason: "Complaints" } }, "2026-12-18T00:00:00Z", "2026-12-18") ?? "", /choose another quote/);
  assert.match(acceptProblem(request, quote, null, "2026-12-18T00:00:00Z", "2026-12-18") ?? "", /choose another quote/);
  assert.match(acceptProblem(request, { ...quote, status: "WITHDRAWN" }, approved("V-1"), "2026-12-18T00:00:00Z", "2026-12-18") ?? "", /current quote/);
  assert.match(acceptProblem(request, quote, approved("V-1"), "2026-12-18T00:00:00Z", "2027-01-20") ?? "", /expired/);
});

const project: Project = {
  id: "PRJ-1",
  requestId: "QR-1",
  quoteId: "Q-1",
  vendorId: "V-1",
  vendorName: "Sample Waterproofing Works",
  customerId: "c-1",
  propertyId: "P-1",
  title: "North wall damp",
  category: "Waterproofing",
  contractInr: 26000,
  warrantyMonths: 12,
  warrantyTerms: "Leakage through the treated wall",
  status: "AGREED",
  milestones: [],
  invoices: [],
  completion: [],
  completionNote: "",
  customerContact: { name: "Sample Customer", phone: null, email: null, sharedAt: "2026-12-18T00:00:00Z" },
  warranty: null,
  disputeReason: null,
  passportEntryId: null,
  createdAt: "2026-12-18T00:00:00Z",
  history: [],
};

test("a project runs from milestones to confirmed completion, with invoices capped at the agreed price", () => {
  let n = 0;
  const id = () => `id-${++n}`;
  const step = (p: Project, action: Parameters<typeof applyProjectAction>[1], actor: "vendor" | "customer" | "staff", day = "2026-12-20") => {
    const problem = projectActionProblem(p, action, actor, day);
    assert.equal(problem, null, `${action.type}: ${problem}`);
    return applyProjectAction(p, action, actor, `${day}T10:00:00Z`, id);
  };
  assert.match(projectActionProblem(project, { type: "START" }, "vendor", "2026-12-20") ?? "", /milestones first/);
  assert.match(projectActionProblem(project, { type: "SET_MILESTONES", milestones: [{ title: "All work", amountInr: 20000, dueOn: "2026-12-24" }] }, "vendor", "2026-12-20") ?? "", /add up/);
  assert.match(projectActionProblem(project, { type: "SET_MILESTONES", milestones: [] }, "customer", "2026-12-20") ?? "", /Not allowed/);

  let p = step(project, { type: "SET_MILESTONES", milestones: [{ title: "Tracing", amountInr: 4000, dueOn: "2026-12-21" }, { title: "Repair", amountInr: 22000, dueOn: "2026-12-24" }] }, "vendor");
  p = step(p, { type: "START" }, "vendor");
  const [m1, m2] = p.milestones;
  p = step(p, { type: "MILESTONE_DONE", milestoneId: m1!.id }, "vendor");
  p = step(p, { type: "CONFIRM_MILESTONE", milestoneId: m1!.id }, "customer");
  p = step(p, { type: "ADD_INVOICE", number: "INV-1", milestoneId: m1!.id, amountInr: 4000, gstInr: 720, issuedOn: "2026-12-21", fileId: null }, "vendor", "2026-12-21");
  assert.match(projectActionProblem(p, { type: "ADD_INVOICE", number: "INV-2", milestoneId: m1!.id, amountInr: 1000, gstInr: 0, issuedOn: "2026-12-21", fileId: null }, "vendor", "2026-12-21") ?? "", /already invoiced/);
  assert.match(projectActionProblem(p, { type: "ADD_INVOICE", number: "INV-2", milestoneId: null, amountInr: 30000, gstInr: 0, issuedOn: "2026-12-21", fileId: null }, "vendor", "2026-12-21") ?? "", /exceed/);
  p = step(p, { type: "MARK_INVOICE_PAID", invoiceId: p.invoices[0]!.id, paidOn: "2026-12-22" }, "customer", "2026-12-22");
  assert.match(projectActionProblem(p, { type: "MARK_COMPLETED", note: "All done and cleaned up" }, "vendor", "2026-12-24") ?? "", /every milestone/);
  p = step(p, { type: "MILESTONE_DONE", milestoneId: m2!.id }, "vendor");
  assert.match(projectActionProblem(p, { type: "MARK_COMPLETED", note: "All done and cleaned up" }, "vendor", "2026-12-24") ?? "", /completion photo/);
  p = step(p, { type: "ADD_COMPLETION_FILE", fileId: "F-9", fileName: "after.jpg", note: "Treated wall" }, "vendor");
  p = step(p, { type: "MARK_COMPLETED", note: "Injection done, wall repainted" }, "vendor", "2026-12-24");
  p = step(p, { type: "CONFIRM_COMPLETION" }, "customer", "2026-12-26");
  assert.equal(p.status, "COMPLETION_CONFIRMED");
  assert.deepEqual(p.warranty && [p.warranty.startsOn, p.warranty.endsOn], ["2026-12-26", "2027-12-26"]);

  const event = projectToPassportEvent(p);
  assert.equal(event.verification, "OWNER_REPORTED", "a confirmed project is still an owner report, not a professional verification");
  assert.equal(event.actualCost, 4720, "actual cost is what the customer recorded as paid, with GST");
  assert.equal(event.provider, "Sample Waterproofing Works");
  assert.equal(confirmedCompletions([p, project], "V-1"), 1);
});

test("cancelling is only before work starts; disputes go to staff", () => {
  assert.equal(projectActionProblem(project, { type: "CANCEL", reason: "Found someone closer" }, "customer", "2026-12-20"), null);
  const started = { ...project, status: "IN_PROGRESS" as const, milestones: [{ id: "m", title: "All", amountInr: 26000, dueOn: "2026-12-24", status: "PLANNED" as const }] };
  assert.match(projectActionProblem(started, { type: "CANCEL", reason: "Changed my mind" }, "customer", "2026-12-20") ?? "", /dispute/);
  const disputed = applyProjectAction(started, { type: "DISPUTE", reason: "Work stopped for a week" }, "customer", "2026-12-21T00:00:00Z", () => "x");
  assert.match(projectActionProblem(disputed, { type: "RESOLVE_DISPUTE", outcome: "CONTINUE", note: "Vendor resumes on Monday" }, "customer", "2026-12-22") ?? "", /Not allowed/);
  const resumed = applyProjectAction(disputed, { type: "RESOLVE_DISPUTE", outcome: "CONTINUE", note: "Vendor resumes on Monday" }, "Ops", "2026-12-22T00:00:00Z", () => "x");
  assert.equal(resumed.status, "IN_PROGRESS");
});

/** Shared with document-service (Python): written by vectors/make-vendors.mjs. */
const shared = JSON.parse(readFileSync(new URL("./vectors/vendors.json", import.meta.url), "utf8")) as {
  today: string; people: Record<string, Vendor>; decisions: { vendor: string; decision: VendorDecision; problem: string | null }[]; projects: Project[]; tries: ProjectAction[]; problems: (string | null)[][][];
  steps: { project: number; change?: Partial<Project>; action: ProjectAction; by: string; at: string; ids: string[]; after: Project }[];
};
test("the shared cases are up to date", () => {
  for (const c of shared.decisions) assert.equal(vendorDecisionProblem(shared.people[c.vendor]!, c.decision, shared.today), c.problem);
  const actors: ProjectActor[] = ["vendor", "customer", "staff"];
  shared.projects.forEach((p, i) => shared.tries.forEach((a, j) => assert.deepEqual(actors.map((actor) => projectActionProblem(p, a, actor, shared.today)), shared.problems[i]![j])));
  for (const c of shared.steps) {
    const ids = [...c.ids];
    assert.deepEqual(applyProjectAction({ ...shared.projects[c.project]!, ...c.change }, c.action, c.by, c.at, () => ids.shift() ?? ""), c.after);
  }
});

test("a warranty starts on the day in India, also when it is still yesterday in UTC", () => {
  const done: Project = { ...project, status: "COMPLETED" };
  const p = applyProjectAction(done, { type: "CONFIRM_COMPLETION" }, "customer", "2026-12-25T20:30:00.000Z", () => "x");
  assert.equal(p.warranty?.startsOn, "2026-12-26");
  assert.equal(projectToPassportEvent(p).date, "2026-12-26");
});

test("GST counts within the agreed price when the quote had it in", () => {
  const p: Project = { ...project, status: "IN_PROGRESS", contractInr: 118_000 };
  const bill = (amountInr: number, gstInr: number) => ({ type: "ADD_INVOICE" as const, number: "INV-1", milestoneId: null, amountInr, gstInr, issuedOn: "2026-12-20", fileId: null });
  const ask = (q: Project, a: ReturnType<typeof bill>) => projectActionProblem(q, a, "vendor", "2026-12-20");
  assert.match(ask({ ...p, gstIncluded: true }, bill(118_000, 21_240)) ?? "", /including GST/);
  assert.equal(ask({ ...p, gstIncluded: true }, bill(100_000, 18_000)), null);
  assert.equal(ask({ ...p, gstIncluded: false }, bill(118_000, 21_240)), null, "agreed before GST: it comes on top");
  assert.equal(ask(p, bill(118_000, 21_240)), null, "projects from before this was kept stay as they were");
});
