// Writes vendors.json: what the vendor rules (vendors.ts) say. document-service (Python, partners/rules.py) has to say the same.
//   node packages/domain/test/vectors/make-vendors.mjs
import { writeFileSync } from "node:fs";
import * as v from "../../src/vendors.ts";

const TODAY = "2026-12-20", NOW = "2026-12-20T06:00:00.000Z";
const check = { at: "2026-12-01T06:00:00.000Z", by: "Vendor Manager", note: "Checked the certificate" };
const profile = { businessName: "Sample Works", contactName: "Sample Owner", phone: "+919876543210", gstin: "23ABCDE1234F1Z5", categories: ["Waterproofing", "Electrical"], cities: ["Indore"], yearsInBusiness: 6, about: "" };
const doc = (kind) => ({ fileId: "PF-1", kind, fileName: "a.pdf", uploadedAt: check.at });
const licence = (more = {}) => ({ ...check, category: "Electrical", number: "EL-123", authority: "MP Licensing Board", expiresOn: "2027-01-01", ...more });
const vendor = (more = {}) => ({ ...profile, id: "V-1", userId: "u-1", email: null, createdAt: check.at, updatedAt: check.at, documents: [], businessVerified: null, licences: [], platformApproved: null, suspended: null, ...more });
const approved = (more = {}) => vendor({ businessVerified: check, platformApproved: check, ...more });
const suspended = { ...check, reason: "Complaint" };
const old = licence({ expiresOn: "2026-12-19" });

const profiles = [["fine", {}], ["nothing", { businessName: " a ", contactName: "", phone: "98765", gstin: "X", categories: [], cities: [], yearsInBusiness: 101, about: "x".repeat(1001) }], ["no GSTIN", { gstin: null, yearsInBusiness: null }],
  ["an unknown trade", { categories: ["Astrology"] }], ["a landline", { phone: "+915123456789" }], ["the longest text", { about: "x".repeat(1000), yearsInBusiness: 0 }], ["years below zero", { yearsInBusiness: -1 }]]
  .map(([name, c]) => ({ name, input: { ...profile, ...c }, expected: v.vendorProfileProblems({ ...profile, ...c }) }));

const people = { new: vendor(), approved: approved(), "approved, licensed": approved({ licences: [licence()] }), "licence over": approved({ licences: [old] }), "licence without an end": approved({ licences: [licence({ expiresOn: null })] }),
  "ends today": approved({ licences: [licence({ expiresOn: TODAY })] }), suspended: approved({ suspended }), "with papers": vendor({ documents: [doc("GST certificate")] }), "with a licence paper": vendor({ documents: [doc("Trade licence")] }),
  verified: vendor({ businessVerified: check }), "not in use": approved({ dormantSince: NOW }) };
const states = Object.entries(people).flatMap(([name, x]) => [0, 3].map((done) => ({ vendor: name, done, expected: v.vendorStates(x, done, TODAY) })));
const eligible = Object.entries(people).flatMap(([name, x]) => [["Waterproofing", "indore"], ["Electrical", "Indore"], ["Painting", "Bhopal"]].map(([category, city]) => ({ vendor: name, category, city, expected: v.leadEligibilityProblems(x, category, city, TODAY), standing: v.standingProblem(x, category, TODAY) })));
const decisions = Object.entries(people).flatMap(([name, x]) => [{ type: "VERIFY_BUSINESS", note: " GST matches " }, { type: "VERIFY_BUSINESS", note: "ok" }, { type: "ADD_LICENCE", category: "Electrical", number: " EL-9 ", authority: " The board ", expiresOn: "2027-06-01", note: "Seen it" },
  { type: "ADD_LICENCE", category: "Painting", number: "EL-9", authority: "The board", expiresOn: null, note: "Seen it" }, { type: "ADD_LICENCE", category: "Electrical", number: "E", authority: "The board", expiresOn: null, note: "Seen it" },
  { type: "ADD_LICENCE", category: "Electrical", number: "EL-9", authority: "The board", expiresOn: "2026-12-19", note: "Seen it" }, { type: "APPROVE", note: "Reference calls" }, { type: "SUSPEND", reason: " Complaint " }, { type: "REINSTATE", note: "Settled" }]
  .map((decision) => { const problem = v.vendorDecisionProblem(x, decision, TODAY); return { vendor: name, decision, problem, after: problem ? null : v.applyVendorDecision(x, decision, "VM", NOW) }; }));

const contact = ["call 98765 43210", "98765-43210", "12345 6789", "a@b.co", "a@.co", "@b.co", "a@b.", "a@b", "mail me: x@y.in, thanks", "2 BHK, 1100 sq ft", ""].map((text) => ({ text, expected: v.looksLikeContact(text) }));
const ask = { findingId: null, category: "Waterproofing", title: "Fix the damp wall", scope: "Find the source of moisture and repair it.", sharedEvidenceIds: [], consent: true };
const requests = [["fine", {}], ["all wrong", { consent: false, title: "x", scope: "short" }], ["too long", { scope: "x".repeat(2001) }], ["a phone number", { scope: "Please call me on 98765 43210 for this" }], ["an address in the title", { title: "Ask a@b.co" }],
  ["another finding's photo", { sharedEvidenceIds: ["E9"] }], ["too many photos", { sharedEvidenceIds: ["E1", "E2", "E3", "E4", "E5", "E6", "E7"] }]]
  .map(([name, c]) => ({ name, input: { ...ask, ...c }, allowed: ["E1", "E2", "E3", "E4", "E5", "E6", "E7"], expected: v.quoteRequestProblems({ ...ask, ...c }, ["E1", "E2", "E3", "E4", "E5", "E6", "E7"]) }));
const crowd = Array.from({ length: 9 }, (_, i) => approved({ id: `V-${(i * 7919 + 4096).toString(16).toUpperCase()}` }));
const matches = ["QR-1A2B3C4D", "QR-00000001", "QR-FFFFFFFF", "QR-7E57AB1E"].map((id) => ({ id, vendors: crowd.map((x) => x.id), expected: v.matchVendors([...crowd, people.suspended], { id, category: "Waterproofing", city: "Indore" }, TODAY).map((x) => x.id) }));
const request = { id: "QR-1", propertyId: "P1", customerId: "c-1", startedBy: "customer", findingId: null, category: "Waterproofing", city: "Indore", propertyType: "Apartment", title: "Fix it", scope: "Find it and fix it", sharedEvidence: [], estimate: { min: 10000, max: 20000 }, estimateBasis: "Library",
  consentAt: NOW, invitedVendorIds: ["V-1"], status: "OPEN", createdAt: NOW, expiresAt: v.addDays(NOW, v.LEAD_DAYS), acceptedQuoteId: null, closedReason: null };
const design = { designId: "D-1", version: 3, approximate: true, parts: [{ name: "Wardrobe", quantity: 1, unit: "piece", size: null, finish: null, rooms: ["Bedroom"], note: null }] };
const leads = [request, { ...request, designId: "D-1", design }].map((r) => ({ request: r, expected: v.leadView(r) }));
const statuses = [["OPEN", NOW], ["OPEN", "2027-01-04T00:00:00.000Z"], ["CLOSED", "2027-01-04T00:00:00.000Z"]].map(([status, now]) => ({ request: { ...request, status }, now, expected: v.requestStatus({ ...request, status }, now) }));

const quoteInput = { lines: [{ description: "Tracing", amountInr: 4000 }, { description: "Treatment", amountInr: 22000 }], gstIncluded: true, validUntil: "2027-01-10", startWithinDays: 5, durationDays: 4, warrantyMonths: 12, warrantyTerms: "Leaks through the wall", notes: "" };
const quotes = [["fine", {}], ["no lines", { lines: [] }], ["21 lines", { lines: Array.from({ length: 21 }, () => ({ description: "Work", amountInr: 1 })) }], ["poor lines", { lines: [{ description: " a ", amountInr: 0 }, { description: "Work", amountInr: 10.5 }] }],
  ["far too much", { lines: [{ description: "Work", amountInr: 50_000_001 }] }], ["until yesterday", { validUntil: "2026-12-19" }], ["until today", { validUntil: TODAY }], ["until in 90 days", { validUntil: "2027-03-20" }], ["until in 91 days", { validUntil: "2027-03-21" }], ["not a date", { validUntil: "soon" }],
  ["odd numbers", { startWithinDays: 181, durationDays: 0, warrantyMonths: 121 }], ["half days", { startWithinDays: 1.5, durationDays: 2.5, warrantyMonths: 0.5 }], ["a warranty of nothing", { warrantyTerms: "  all  " }], ["no warranty", { warrantyMonths: 0, warrantyTerms: "" }], ["a number in the notes", { notes: "98765 43210" }]]
  .map(([name, c]) => ({ name, input: { ...quoteInput, ...c }, expected: v.quoteProblems({ ...quoteInput, ...c }, TODAY) }));
const quote = { ...quoteInput, id: "Q-1", requestId: "QR-1", vendorId: "V-1", vendorName: "Sample Works", version: 1, totalInr: 26000, status: "SUBMITTED", submittedAt: NOW, decidedAt: null };
const accepts = [["fine", {}, {}, "approved", NOW], ["another request's", {}, { requestId: "QR-2" }, "approved", NOW], ["closed", { status: "CLOSED" }, {}, "approved", NOW], ["expired", {}, {}, "approved", "2027-01-04T00:00:00.000Z"], ["withdrawn", {}, { status: "WITHDRAWN" }, "approved", NOW],
  ["an old quote", {}, { validUntil: "2026-12-19" }, "approved", NOW], ["suspended", {}, {}, "suspended", NOW], ["gone", {}, {}, null, NOW]]
  .map(([name, r, q, x, now]) => ({ name, request: r, quote: q, vendor: x, now, expected: v.acceptProblem({ ...request, ...r }, { ...quote, ...q }, people[x] ?? null, now, TODAY), canQuote: x ? v.canQuoteProblem({ ...request, ...r }, people[x], now, TODAY) : null }));
const against = [[9999], [10000], [20000], [20001]].map(([total]) => ({ total, estimate: request.estimate, expected: v.againstEstimate(total, request.estimate) })).concat({ total: 1, estimate: null, expected: v.againstEstimate(1, null) });

/* Projects: a walk through the whole life, then every action tried on every state. */
const project = { id: "PRJ-1", requestId: "QR-1", quoteId: "Q-1", vendorId: "V-1", vendorName: "Sample Works", customerId: "c-1", propertyId: "P1", title: "Fix the damp wall", category: "Waterproofing", contractInr: 126000, warrantyMonths: 14, warrantyTerms: "Leaks", status: "AGREED",
  milestones: [], invoices: [], completion: [], completionNote: "", customerContact: { name: "C", phone: null, email: null, sharedAt: NOW }, warranty: null, disputeReason: null, passportEntryId: null, createdAt: NOW, history: [] };
const AT = "2026-12-30T20:30:00.000Z"; // the next day in India, at the end of a month that the warranty's last one does not reach
const walk = [["vendor", { type: "SET_MILESTONES", milestones: [{ title: " Tracing ", amountInr: 26000, dueOn: "2026-12-24" }, { title: "Treatment", amountInr: 100000, dueOn: "2026-12-28" }] }], ["vendor", { type: "START" }], ["vendor", { type: "MILESTONE_DONE", milestoneId: "N-1" }], ["customer", { type: "CONFIRM_MILESTONE", milestoneId: "N-1" }],
  ["vendor", { type: "ADD_INVOICE", number: " INV-1 ", milestoneId: "N-1", amountInr: 26000, gstInr: 4680, issuedOn: TODAY, fileId: null }], ["customer", { type: "MARK_INVOICE_PAID", invoiceId: "N-3", paidOn: TODAY }], ["vendor", { type: "ADD_INVOICE", number: "INV-2", milestoneId: null, amountInr: 100000, gstInr: 0, issuedOn: TODAY, fileId: "PF-3" }],
  ["customer", { type: "DISPUTE_INVOICE", invoiceId: "N-4", reason: " The amount is not as agreed " }], ["vendor", { type: "MILESTONE_DONE", milestoneId: "N-2" }], ["vendor", { type: "ADD_COMPLETION_FILE", fileId: "PF-2", fileName: "after.jpg", note: " wall " }], ["vendor", { type: "MARK_COMPLETED", note: " Treated and painted " }],
  ["customer", { type: "DISPUTE", reason: " It is still damp here " }], ["staff", { type: "RESOLVE_DISPUTE", outcome: "CONFIRM_COMPLETION", note: " Checked by phone, it is dry " }]];
const states2 = [project], steps = [];
let n = 0;
for (const [actor, action] of walk) {
  const before = states2.at(-1), ids = [];
  if (v.projectActionProblem(before, action, actor, TODAY)) throw new Error(`${action.type}: ${v.projectActionProblem(before, action, actor, TODAY)}`);
  const after = v.applyProjectAction(before, action, actor === "staff" ? "Vendor Manager" : actor, AT, () => { ids.push(`N-${++n}`); return ids.at(-1); });
  steps.push({ project: states2.length - 1, actor, action, by: actor === "staff" ? "Vendor Manager" : actor, at: AT, ids, after });
  states2.push(after);
}
const disputed = states2.at(-2);
for (const outcome of ["CONTINUE", "CANCEL"]) { const action = { type: "RESOLVE_DISPUTE", outcome, note: "Both agreed on it" }; steps.push({ project: states2.length - 2, actor: "staff", action, by: "VM", at: AT, ids: [], after: v.applyProjectAction(disputed, action, "VM", AT, () => "") }); }
{ const before = { ...states2.at(-3), warrantyMonths: 0 }, action = { type: "CONFIRM_COMPLETION" }; steps.push({ project: states2.length - 3, change: { warrantyMonths: 0 }, actor: "customer", action, by: "customer", at: AT, ids: [], after: v.applyProjectAction(before, action, "customer", AT, () => "") }); }
{ const action = { type: "CANCEL", reason: " Sold the flat " }; steps.push({ project: 0, actor: "customer", action, by: "customer", at: AT, ids: [], after: v.applyProjectAction(project, action, "customer", AT, () => "") }); }
const ms = (...m) => ({ type: "SET_MILESTONES", milestones: m });
const tries = [ms(), ms({ title: "a", amountInr: 126000, dueOn: TODAY }), ms({ title: "All", amountInr: 1.5, dueOn: TODAY }), ms({ title: "All", amountInr: 126000, dueOn: "2026-13-01" }), ms({ title: "All", amountInr: 126000, dueOn: "2026-02-30" }), ms({ title: "All", amountInr: 1234567, dueOn: TODAY }), { type: "START" },
  { type: "MILESTONE_DONE", milestoneId: "N-1" }, { type: "MILESTONE_DONE", milestoneId: "N-0" }, { type: "CONFIRM_MILESTONE", milestoneId: "N-2" }, { type: "CONFIRM_MILESTONE", milestoneId: "N-0" },
  ...[{}, { number: " " }, { amountInr: 0 }, { gstInr: 29 }, { gstInr: 28 }, { gstInr: -1 }, { issuedOn: "2026-12-21" }, { number: "inv-1" }, { milestoneId: "N-0" }, { milestoneId: "N-1" }, { amountInr: 126001 }].map((c) => ({ type: "ADD_INVOICE", number: "INV-9", milestoneId: null, amountInr: 100, gstInr: 18, issuedOn: TODAY, fileId: null, ...c })),
  ...["N-0", "N-3", "N-4"].flatMap((invoiceId) => [{ type: "MARK_INVOICE_PAID", invoiceId, paidOn: TODAY }, { type: "MARK_INVOICE_PAID", invoiceId, paidOn: "2026-12-19" }, { type: "DISPUTE_INVOICE", invoiceId, reason: "It is wrong in many ways" }, { type: "DISPUTE_INVOICE", invoiceId, reason: "wrong" }]),
  { type: "ADD_COMPLETION_FILE", fileId: "PF-9", fileName: "x.jpg", note: "" }, { type: "MARK_COMPLETED", note: "All is done now" }, { type: "MARK_COMPLETED", note: "done" }, { type: "CONFIRM_COMPLETION" }, { type: "DISPUTE", reason: "It is not finished" }, { type: "DISPUTE", reason: "bad" },
  { type: "RESOLVE_DISPUTE", outcome: "CONFIRM_COMPLETION", note: "Checked by phone" }, { type: "RESOLVE_DISPUTE", outcome: "CANCEL", note: "ok" }, { type: "CANCEL", reason: "Sold it" }, { type: "CANCEL", reason: "no" }];
const projects = [...states2, { ...disputed, completion: [] }];
const problems = projects.map((_, i) => tries.map((_, j) => ["vendor", "customer", "staff"].map((actor) => v.projectActionProblem(projects[i], tries[j], actor, TODAY))));
const passport = [states2.at(-1), { ...states2.at(-1), category: "Carpentry", warranty: null, invoices: [] }, project].map((p) => ({ project: p, expected: v.projectToPassportEvent(p) }));

/* Deleting a vendor's account: what holds it, the plan, and what is left. */
const accountQuotes = [[], [quote], [{ ...quote, validUntil: "2026-12-19" }], [{ ...quote, status: "WITHDRAWN" }]];
const accounts = [[project], [states2.at(-1)], [{ ...states2.at(-1), warranty: null }], [{ ...project, status: "CANCELLED" }], []].flatMap((ps) => accountQuotes.map((qs) => ({ projects: ps, quotes: qs,
  staying: v.vendorAccountHolds(ps, qs, TODAY, false), plan: v.vendorDeletionPlan(people["with papers"], ps, qs, qs.length, TODAY) })));
const erased = Object.keys(people).map((name) => ({ vendor: name, expected: v.erasedVendor(people[name], NOW) }));
const noVendor = v.vendorDeletionPlan(null, [], [], 0, TODAY);

writeFileSync(new URL("./vendors.json", import.meta.url), `${JSON.stringify({ accounts, erased, noVendor, today: TODAY, decidedAt: NOW, people, request, quote, crowd: crowd[0], profiles, states, eligible, decisions, contact, requests, matches, leads, statuses, quotes, accepts, against, steps, projects, tries, problems, passport, disclosure: v.QUOTE_DISCLOSURE,
  lists: { categories: v.SERVICE_CATEGORIES, documents: v.VENDOR_DOCUMENT_KINDS, leadDays: v.LEAD_DAYS, invited: v.MAX_INVITED, photos: v.MAX_SHARED_PHOTOS } }).replace(/("(?:people|request|profiles|states|eligible|decisions|contact|requests|matches|leads|statuses|quotes|accepts|against|steps|projects|tries|problems|passport|lists)":)/g, "\n$1")}\n`);
