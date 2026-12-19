/**
 * Decision engine (SSOT 11, 15, 16, A.19): turns a delivered report plus the buyer's own purchase details into the
 * total cost of ownership (cash needed now and the expected five-year cost), a negotiation view, risks, unknowns,
 * next actions, a confidence band and a decision record.
 *
 * Rules, in short:
 * - Every figure says what it is (fact, estimate, professional opinion, recommendation) and where it came from.
 * - Estimate is not quote; quote is not actual cost. Ranges stay ranges.
 * - Nothing is invented: a missing input is listed as unknown, never filled with a typical value.
 * - A negotiation range appears only with enough comparable sales. It is decision support, not a valuation.
 * - Pure functions: the API, both websites and the app compute the same result.
 */
import type { CostIntelligence, CostLine, Finding, OwnershipCostItem, PropertyWorkspace } from "./property.ts";
import { formatInr, formatInrRange, sumRanges, type Confidence, type ConfidenceBand, type InrRange } from "./trust.ts";

/** Bump when a rule changes; stored in every decision record (SSOT 11: rules / model version). */
export const DECISION_RULES_VERSION = "decision-rules-2026-12-20";

/** Fewest comparable sales before an indicative negotiation range is shown (SSOT 16: only with comparable evidence). */
export const MIN_COMPARABLES = 3;
export const MAX_COMPARABLES = 20;

/** Comparable sales older than this lower the confidence of the negotiation view. */
export const COMPARABLE_FRESH_MONTHS = 12;

export type StatementKind = "FACT" | "ESTIMATE" | "PROFESSIONAL_OPINION" | "RECOMMENDATION";
export type FigureSource = "YOU_PROVIDED" | "INSPECTION" | "PLATFORM_ESTIMATE" | "ACCEPTED_QUOTE" | "ACTUAL_COST" | "CALCULATED";

export const statementKindLabel: Record<StatementKind, string> = {
  FACT: "Fact",
  ESTIMATE: "Estimate",
  PROFESSIONAL_OPINION: "Professional opinion",
  RECOMMENDATION: "Recommendation",
};

export const figureSourceLabel: Record<FigureSource, string> = {
  YOU_PROVIDED: "You provided",
  INSPECTION: "From the inspection",
  PLATFORM_ESTIMATE: "Platform estimate",
  ACCEPTED_QUOTE: "Accepted vendor quote",
  ACTUAL_COST: "Actual cost",
  CALCULATED: "Calculated from your figures",
};

export type Comparable = {
  /** Sale or registered price in rupees. */
  price: number;
  /** Carpet or built-up area, as the source states it; null when unknown. */
  areaSqft: number | null;
  /** ISO date of the sale. */
  date: string;
  /** Where the figure came from (registry extract, broker, portal listing...). Shown as given; we do not check it. */
  source: string;
};

export type LoanInput = { amountInr: number; annualRatePercent: number; years: number };

/** What the buyer tells us. Every field is optional; missing ones become unknowns. */
export type DecisionInputs = {
  askingPrice: number | null;
  /** The price agreed with the seller, once there is one. Used instead of the asking price. */
  agreedPrice: number | null;
  /** The property's own area, used to compare price per square foot with the comparables. */
  areaSqft: number | null;
  /** Stamp duty as a percentage of the price. Rates differ by state, buyer and property: the buyer enters theirs. */
  stampDutyPercent: number | null;
  registrationInr: number | null;
  brokeragePercent: number | null;
  legalFeesInr: number | null;
  societyChargesInr: number | null;
  interiors: InrRange | null;
  furniture: InrRange | null;
  loan: LoanInput | null;
  insurancePerYearInr: number | null;
  maintenancePerMonthInr: number | null;
  comparables: Comparable[];
};

export const emptyDecisionInputs = (): DecisionInputs => ({
  askingPrice: null,
  agreedPrice: null,
  areaSqft: null,
  stampDutyPercent: null,
  registrationInr: null,
  brokeragePercent: null,
  legalFeesInr: null,
  societyChargesInr: null,
  interiors: null,
  furniture: null,
  loan: null,
  insurancePerYearInr: null,
  maintenancePerMonthInr: null,
  comparables: [],
});

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const money = (v: number | null) => v === null || (Number.isFinite(v) && v >= 0 && v < 1e12);
const pct = (v: number | null, max: number) => v === null || (Number.isFinite(v) && v >= 0 && v <= max);
const range = (r: InrRange | null) => r === null || (money(r.min) && money(r.max) && r.min <= r.max);

/** Plain-language problems with the inputs; empty when they can be saved. */
export function decisionInputProblems(i: DecisionInputs, today: string): string[] {
  const out: string[] = [];
  if (!money(i.askingPrice) || i.askingPrice === 0) out.push("The asking price must be a positive amount in rupees.");
  if (!money(i.agreedPrice) || i.agreedPrice === 0) out.push("The agreed price must be a positive amount in rupees.");
  if (i.areaSqft !== null && !(Number.isFinite(i.areaSqft) && i.areaSqft > 0 && i.areaSqft < 1e6)) out.push("The area must be a positive number of square feet.");
  if (!pct(i.stampDutyPercent, 100)) out.push("Stamp duty must be a percentage between 0 and 100.");
  if (!pct(i.brokeragePercent, 100)) out.push("Brokerage must be a percentage between 0 and 100.");
  for (const [label, v] of [["Registration", i.registrationInr], ["Legal fees", i.legalFeesInr], ["Society charges", i.societyChargesInr], ["Insurance", i.insurancePerYearInr], ["Maintenance", i.maintenancePerMonthInr]] as const) {
    if (!money(v)) out.push(`${label} must be zero or a positive amount in rupees.`);
  }
  if (!range(i.interiors)) out.push("Interiors must be a range with the lower amount first.");
  if (!range(i.furniture)) out.push("Furniture must be a range with the lower amount first.");
  if (i.loan) {
    const l = i.loan;
    if (!(Number.isFinite(l.amountInr) && l.amountInr > 0 && l.amountInr < 1e12)) out.push("The loan amount must be a positive amount in rupees.");
    if (!(Number.isFinite(l.annualRatePercent) && l.annualRatePercent >= 0 && l.annualRatePercent <= 50)) out.push("The loan interest rate must be between 0 and 50% a year.");
    if (!(Number.isInteger(l.years) && l.years >= 1 && l.years <= 40)) out.push("The loan term must be a whole number of years from 1 to 40.");
    const price = i.agreedPrice ?? i.askingPrice;
    if (price !== null && l.amountInr > price) out.push("The loan cannot be more than the price.");
  }
  if (i.comparables.length > MAX_COMPARABLES) out.push(`Add up to ${MAX_COMPARABLES} comparable sales.`);
  i.comparables.forEach((c, n) => {
    const at = `Comparable ${n + 1}`;
    if (!(Number.isFinite(c.price) && c.price > 0 && c.price < 1e12)) out.push(`${at}: the price must be a positive amount in rupees.`);
    if (c.areaSqft !== null && !(Number.isFinite(c.areaSqft) && c.areaSqft > 0 && c.areaSqft < 1e6)) out.push(`${at}: the area must be a positive number of square feet.`);
    if (!isDate(c.date) || c.date > today) out.push(`${at}: the sale date must be a real date, not in the future.`);
    if (!c.source.trim() || c.source.length > 200) out.push(`${at}: say where the figure came from (up to 200 characters).`);
  });
  return out;
}

export type DecisionLine = OwnershipCostItem & { kind: StatementKind; source: FigureSource };

export type NegotiationStatus = "AVAILABLE" | "NEED_PRICE" | "NEED_COMPARABLES" | "PRICE_AT_OR_BELOW_RANGE";

export type DecisionNegotiation = {
  status: NegotiationStatus;
  askingPrice: number | null;
  remediation: InrRange;
  comparableCount: number;
  /** "per square foot" when every comparable had an area and the property's area is known. */
  sizeAdjusted: boolean;
  comparableRange: InrRange | null;
  indicativeRange: InrRange | null;
  /** How the indicative range is worked out, in words, so the buyer can check it. */
  formula: string;
  confidence: Confidence;
  discussionPoints: string[];
};

export type DecisionRisk = { text: string; kind: StatementKind; findingId?: string };
export type DecisionAction = { text: string; kind: "RECOMMENDATION" };
export type RecordInput = { label: string; value: string; source: FigureSource };

/** SSOT 11: decision → why → evidence → inputs → assumptions → confidence → rules version → human review. */
export type DecisionRecord = {
  decision: string;
  why: string[];
  evidence: string[];
  inputs: RecordInput[];
  assumptions: string[];
  confidence: Confidence;
  rulesVersion: string;
  humanReview: string;
  computedAt: string;
};

export type Decision = {
  price: number | null;
  priceBasis: "AGREED" | "ASKING" | null;
  lines: DecisionLine[];
  /** Totals exclude optional lines. Null without a price: a total without the biggest item would mislead. */
  cashNow: InrRange | null;
  fiveYearRunning: InrRange;
  fiveYearTotal: InrRange | null;
  /** Your own money needed now when a loan is entered (cash now minus the loan). */
  ownFundsNow: InrRange | null;
  excluded: string[];
  negotiation: DecisionNegotiation;
  risks: DecisionRisk[];
  unknowns: string[];
  nextActions: DecisionAction[];
  confidence: Confidence;
  record: DecisionRecord;
};

const exact = (v: number): InrRange => ({ min: Math.round(v), max: Math.round(v) });
const BANDS: ConfidenceBand[] = ["LOW", "MEDIUM", "HIGH"];
const lowest = (...b: ConfidenceBand[]): ConfidenceBand => BANDS[Math.min(...b.map((x) => BANDS.indexOf(x)))] ?? "LOW";

/** Interest paid in the first `months` of a standard reducing-balance home loan (equated monthly instalments). */
export function loanInterest(loan: LoanInput, months: number): { emi: number; interest: number } {
  const n = loan.years * 12;
  const r = loan.annualRatePercent / 1200;
  const emi = r === 0 ? loan.amountInr / n : (loan.amountInr * r * (1 + r) ** n) / ((1 + r) ** n - 1);
  let balance = loan.amountInr;
  let interest = 0;
  for (let m = 0; m < Math.min(months, n); m++) {
    const due = balance * r;
    interest += due;
    balance -= emi - due;
  }
  return { emi: Math.round(emi), interest: Math.round(interest) };
}

const NOW_TIMINGS: ReadonlySet<CostLine["timing"]> = new Set(["Before commitment", "Before occupancy", "Within 6 months"]);
const FIRMNESS: Record<CostLine["source"], number> = { ACTUAL_COST: 3, ACCEPTED_QUOTE: 2, PLATFORM_ESTIMATE: 1, VENDOR_QUOTE: 0 };

/** One cost line per finding, the firmest we have: actual cost, then an accepted quote, then the platform estimate. */
function repairLines(lines: CostLine[]): CostLine[] {
  const best = new Map<string, CostLine>();
  const loose: CostLine[] = [];
  for (const l of lines) {
    if (l.source === "VENDOR_QUOTE") continue; // not chosen yet: a quote is not a cost
    if (!l.findingId) {
      loose.push(l);
      continue;
    }
    const cur = best.get(l.findingId);
    if (!cur || FIRMNESS[l.source] > FIRMNESS[cur.source]) best.set(l.findingId, l);
  }
  return [...best.values(), ...loose];
}

const sourceOf = (l: CostLine): FigureSource => (l.source === "ACTUAL_COST" ? "ACTUAL_COST" : l.source === "ACCEPTED_QUOTE" ? "ACCEPTED_QUOTE" : "PLATFORM_ESTIMATE");

function monthsBetween(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
}

function negotiation(w: PropertyWorkspace, i: DecisionInputs, remediation: InrRange, today: string): DecisionNegotiation {
  const asking = i.askingPrice;
  const comps = i.comparables;
  const sizeAdjusted = i.areaSqft !== null && comps.length > 0 && comps.every((c) => c.areaSqft !== null);
  const priced = w.report.findings.filter((f) => f.estimate !== null && (f.severity === "CRITICAL" || f.severity === "HIGH" || f.severity === "MEDIUM"));
  const discussionPoints = [
    ...priced.slice(0, 4).map((f) => `${f.title} (${f.id}): estimated ${formatInrRange(f.estimate as InrRange)} to put right. Ask the seller to fix it before the agreement, or to reflect it in the price.`),
    ...w.records.missingDocuments.slice(0, 3).map((d) => `Ask for the ${d.type.toLowerCase()} before paying a token amount. ${d.why}`),
  ];
  const base = { askingPrice: asking, remediation, comparableCount: comps.length, sizeAdjusted, discussionPoints };
  const formula = sizeAdjusted
    ? "Comparable price per square foot (lowest to highest) × your area, then minus the estimated repairs; never above the asking price."
    : "Comparable sale prices (lowest to highest), minus the estimated repairs; never above the asking price. Not adjusted for size, floor or age.";
  if (asking === null) {
    return { ...base, status: "NEED_PRICE", comparableRange: null, indicativeRange: null, formula, confidence: { band: "LOW", basis: "No asking price entered" } };
  }
  if (comps.length < MIN_COMPARABLES) {
    return {
      ...base,
      status: "NEED_COMPARABLES",
      comparableRange: null,
      indicativeRange: null,
      formula,
      confidence: { band: "LOW", basis: `${comps.length} comparable sale${comps.length === 1 ? "" : "s"} entered; at least ${MIN_COMPARABLES} are needed for a range` },
    };
  }
  const values = sizeAdjusted ? comps.map((c) => (c.price / (c.areaSqft as number)) * (i.areaSqft as number)) : comps.map((c) => c.price);
  const comparableRange = { min: Math.round(Math.min(...values)), max: Math.round(Math.max(...values)) };
  const high = Math.min(comparableRange.max - remediation.min, asking);
  const low = comparableRange.min - remediation.max;
  const fresh = comps.every((c) => monthsBetween(c.date, today) <= COMPARABLE_FRESH_MONTHS);
  // Comparables come from the buyer and are not checked by us, so this view is never High confidence.
  const compBand: ConfidenceBand = fresh && sizeAdjusted ? "MEDIUM" : "LOW";
  const band = lowest(compBand, w.report.confidence.band);
  const basis = [
    `${comps.length} comparable sales as you entered them (not checked by us)`,
    sizeAdjusted ? "compared per square foot" : "not adjusted for size",
    fresh ? `all within ${COMPARABLE_FRESH_MONTHS} months` : `some older than ${COMPARABLE_FRESH_MONTHS} months`,
    `report confidence ${w.report.confidence.band.toLowerCase()}`,
  ].join("; ");
  if (high < low || high <= 0) {
    return { ...base, status: "PRICE_AT_OR_BELOW_RANGE", comparableRange, indicativeRange: null, formula, confidence: { band, basis } };
  }
  return { ...base, status: "AVAILABLE", comparableRange, indicativeRange: { min: Math.max(0, Math.round(low)), max: Math.round(high) }, formula, confidence: { band, basis } };
}

/**
 * Works out the decision for one delivered report and the buyer's inputs. `today` is the date in India (YYYY-MM-DD),
 * `computedAt` an ISO timestamp for the record.
 */
export function decide(w: PropertyWorkspace, i: DecisionInputs, today: string, computedAt: string): Decision {
  const price = i.agreedPrice ?? i.askingPrice;
  const priceBasis = i.agreedPrice !== null ? "AGREED" : i.askingPrice !== null ? "ASKING" : null;
  const lines: DecisionLine[] = [];
  const unknowns: string[] = [];
  const assumptions: string[] = [];
  const inputs: RecordInput[] = [];
  const add = (l: DecisionLine) => lines.push(l);

  if (price !== null) {
    add({ label: priceBasis === "AGREED" ? "Purchase price (agreed)" : "Purchase price (asking)", range: exact(price), horizon: "CASH_NOW", basis: priceBasis === "AGREED" ? "The price you agreed with the seller" : "The seller's asking price, before negotiation", kind: "FACT", source: "YOU_PROVIDED" });
    inputs.push({ label: priceBasis === "AGREED" ? "Agreed price" : "Asking price", value: formatInr(price), source: "YOU_PROVIDED" });
  } else unknowns.push("The price: add the asking price to see what the property will cost in total.");

  if (price !== null && i.stampDutyPercent !== null) {
    add({ label: "Stamp duty", range: exact((price * i.stampDutyPercent) / 100), horizon: "CASH_NOW", basis: `${i.stampDutyPercent}% of the price, as you entered it. Rates differ by state and buyer; confirm with your lawyer.`, kind: "ESTIMATE", source: "CALCULATED" });
    inputs.push({ label: "Stamp duty rate", value: `${i.stampDutyPercent}%`, source: "YOU_PROVIDED" });
  } else unknowns.push("Stamp duty: the rate depends on your state and on you; your lawyer can confirm it.");
  if (i.registrationInr !== null) add({ label: "Registration", range: exact(i.registrationInr), horizon: "CASH_NOW", basis: "As you entered it", kind: "FACT", source: "YOU_PROVIDED" });
  else unknowns.push("Registration charges.");
  if (price !== null && i.brokeragePercent !== null) {
    add({ label: "Brokerage", range: exact((price * i.brokeragePercent) / 100), horizon: "CASH_NOW", basis: `${i.brokeragePercent}% of the price, as you entered it`, kind: "ESTIMATE", source: "CALCULATED" });
    inputs.push({ label: "Brokerage", value: `${i.brokeragePercent}%`, source: "YOU_PROVIDED" });
  }
  if (i.legalFeesInr !== null) add({ label: "Legal and due diligence", range: exact(i.legalFeesInr), horizon: "CASH_NOW", basis: "As you entered it", kind: "FACT", source: "YOU_PROVIDED" });
  else unknowns.push("Legal and due-diligence fees.");
  if (i.societyChargesInr !== null) add({ label: "Society transfer charges and deposits", range: exact(i.societyChargesInr), horizon: "CASH_NOW", basis: "As you entered it", kind: "FACT", source: "YOU_PROVIDED" });
  else unknowns.push("Society transfer charges and deposits.");

  const repairs = repairLines(w.records.costs.lines);
  const now = repairs.filter((l) => NOW_TIMINGS.has(l.timing));
  const later = repairs.filter((l) => !NOW_TIMINGS.has(l.timing));
  const firmest = (ls: CostLine[]): FigureSource => (ls.every((l) => sourceOf(l) === "ACTUAL_COST") ? "ACTUAL_COST" : ls.some((l) => sourceOf(l) === "PLATFORM_ESTIMATE") ? "PLATFORM_ESTIMATE" : "ACCEPTED_QUOTE");
  if (now.length) add({ label: "Repairs in the first six months", range: sumRanges(now.map((l) => l.range)), horizon: "CASH_NOW", basis: `${now.length} item${now.length === 1 ? "" : "s"} from the report: ${now.map((l) => l.findingId ?? l.label).join(", ")}. An estimate is not a quote.`, kind: firmest(now) === "PLATFORM_ESTIMATE" ? "ESTIMATE" : "FACT", source: firmest(now) });
  if (later.length) add({ label: "Repairs within five years", range: sumRanges(later.map((l) => l.range)), horizon: "FIVE_YEAR", basis: `${later.length} item${later.length === 1 ? "" : "s"} from the report: ${later.map((l) => l.findingId ?? l.label).join(", ")}. An estimate is not a quote.`, kind: firmest(later) === "PLATFORM_ESTIMATE" ? "ESTIMATE" : "FACT", source: firmest(later) });
  const unpriced = w.report.findings.filter((f) => f.estimate === null && !repairs.some((l) => l.findingId === f.id));
  if (unpriced.length) unknowns.push(`${unpriced.length} finding${unpriced.length === 1 ? " needs" : "s need"} a vendor quote and ${unpriced.length === 1 ? "is" : "are"} not in the totals: ${unpriced.map((f) => f.id).join(", ")}.`);

  if (i.interiors) add({ label: "Interiors", range: i.interiors, horizon: "CASH_NOW", basis: "Your budget. Optional, so not in the totals.", optional: true, kind: "ESTIMATE", source: "YOU_PROVIDED" });
  if (i.furniture) add({ label: "Furniture", range: i.furniture, horizon: "CASH_NOW", basis: "Your budget. Optional, so not in the totals.", optional: true, kind: "ESTIMATE", source: "YOU_PROVIDED" });

  if (i.loan) {
    const { emi, interest } = loanInterest(i.loan, 60);
    add({ label: "Loan interest (first five years)", range: exact(interest), horizon: "FIVE_YEAR", basis: `${formatInr(i.loan.amountInr)} at ${i.loan.annualRatePercent}% for ${i.loan.years} years: about ${formatInr(emi)} a month. Your lender's figures, fees and rate changes may differ.`, kind: "ESTIMATE", source: "CALCULATED" });
    inputs.push({ label: "Loan", value: `${formatInr(i.loan.amountInr)} at ${i.loan.annualRatePercent}% for ${i.loan.years} years`, source: "YOU_PROVIDED" });
    assumptions.push("Loan interest assumes a fixed rate, equal monthly instalments and no prepayment; processing fees are not included.");
  }
  if (i.insurancePerYearInr !== null) add({ label: "Home insurance", range: exact(i.insurancePerYearInr * 5), horizon: "FIVE_YEAR", basis: `${formatInr(i.insurancePerYearInr)} a year × 5, as you entered it`, kind: "ESTIMATE", source: "CALCULATED" });
  else unknowns.push("Home insurance.");
  if (i.maintenancePerMonthInr !== null) add({ label: "Society maintenance", range: exact(i.maintenancePerMonthInr * 60), horizon: "FIVE_YEAR", basis: `${formatInr(i.maintenancePerMonthInr)} a month × 60 months, as you entered it`, kind: "ESTIMATE", source: "CALCULATED" });
  else unknowns.push("Monthly society maintenance.");
  assumptions.push("Five-year figures use today's amounts, without inflation or rate changes.");

  const counted = (h: OwnershipCostItem["horizon"]) => lines.filter((l) => l.horizon === h && !l.optional).map((l) => l.range);
  const cashNow = price === null ? null : sumRanges(counted("CASH_NOW"));
  const fiveYearRunning = sumRanges(counted("FIVE_YEAR"));
  const fiveYearTotal = cashNow === null ? null : sumRanges([cashNow, fiveYearRunning]);
  const ownFundsNow = cashNow && i.loan ? { min: Math.max(0, cashNow.min - i.loan.amountInr), max: Math.max(0, cashNow.max - i.loan.amountInr) } : null;

  for (const s of w.report.systems.filter((s) => s.coverage === "NOT_ASSESSED" || s.coverage === "NOT_ACCESSIBLE")) {
    unknowns.push(`${s.system}: ${s.coverage === "NOT_ACCESSIBLE" ? "not accessible" : "not assessed"}, so its condition is not known. Not assessed is not passed.`);
  }
  for (const d of w.records.missingDocuments) unknowns.push(`${d.type} not received yet.`);
  unknowns.push("Conditions hidden behind walls, floors or furniture that could not be seen during the inspection.");

  const serious = (f: Finding) => f.severity === "CRITICAL" || f.severity === "HIGH";
  const risks: DecisionRisk[] = [
    ...w.report.findings.filter(serious).map((f) => ({ text: `${f.title} (${f.severity.toLowerCase()}).`, kind: "FACT" as const, findingId: f.id })),
    ...w.report.findings.filter((f) => f.professionalReview === "REQUIRED").map((f) => ({ text: `${f.title}: needs a qualified professional's opinion before you rely on it.`, kind: "PROFESSIONAL_OPINION" as const, findingId: f.id })),
    ...(w.records.missingDocuments.length ? [{ text: `${w.records.missingDocuments.length} document${w.records.missingDocuments.length === 1 ? " that is" : "s that are"} usually needed ${w.records.missingDocuments.length === 1 ? "has" : "have"} not been received. Document review is not a title guarantee.`, kind: "FACT" as const }] : []),
  ];

  const neg = negotiation(w, i, sumRanges(repairs.map((l) => l.range)), today);
  if (neg.status === "NEED_COMPARABLES" && price !== null) unknowns.push(`Comparable sales: ${neg.comparableCount} of the ${MIN_COMPARABLES} needed for a negotiation range.`);

  const nextActions: DecisionAction[] = [
    ...w.report.actions.filter((a) => a.type !== "Platform estimate").map((a) => ({ text: `${a.title} (${a.timing}).`, kind: "RECOMMENDATION" as const })),
    ...(unpriced.length ? [{ text: `Get vendor quotes for ${unpriced.map((f) => f.id).join(", ")} so the totals are complete.`, kind: "RECOMMENDATION" as const }] : []),
    ...(w.report.findings.some((f) => f.professionalReview === "REQUIRED") ? [{ text: "Arrange the professional reviews the report asks for before committing.", kind: "RECOMMENDATION" as const }] : []),
    ...(i.stampDutyPercent === null ? [{ text: "Ask your lawyer for the stamp duty and registration that apply to you.", kind: "RECOMMENDATION" as const }] : []),
    ...(w.records.missingDocuments.length ? [{ text: `Ask the seller for: ${w.records.missingDocuments.map((d) => d.type).join(", ")}.`, kind: "RECOMMENDATION" as const }] : []),
    ...(neg.status === "NEED_COMPARABLES" && price !== null ? [{ text: `Add at least ${MIN_COMPARABLES} recent comparable sales (registry extracts or a broker) to see an indicative negotiation range.`, kind: "RECOMMENDATION" as const }] : []),
  ];

  const filled = [price !== null, i.stampDutyPercent !== null, i.registrationInr !== null, i.maintenancePerMonthInr !== null];
  const inputsBand: ConfidenceBand = filled.every(Boolean) ? "HIGH" : price !== null ? "MEDIUM" : "LOW";
  const band = lowest(inputsBand, w.report.confidence.band);
  const confidence: Confidence = {
    band,
    basis: `Report confidence ${w.report.confidence.band.toLowerCase()} (${w.report.confidence.basis}); ${filled.filter(Boolean).length} of 4 key purchase figures entered (price, stamp duty, registration, maintenance)`,
  };

  const decision =
    cashNow === null || fiveYearTotal === null
      ? "Add the price to see what this property will cost in total."
      : `At the ${priceBasis === "AGREED" ? "agreed" : "asking"} price of ${formatInr(price as number)}, expect about ${formatInrRange(cashNow)} before and soon after moving in, and ${formatInrRange(fiveYearTotal)} over five years.`;

  const record: DecisionRecord = {
    decision,
    why: [`Report signal: ${w.report.decisionSignal}`, ...risks.slice(0, 5).map((r) => r.text)],
    evidence: [...new Set([...w.report.findings.filter(serious).map((f) => f.id), ...repairs.map((l) => l.findingId).filter((x): x is string => Boolean(x))])],
    inputs,
    assumptions,
    confidence,
    rulesVersion: DECISION_RULES_VERSION,
    humanReview: `The report was ${w.report.reviewerLabel.toLowerCase()}. The totals and the negotiation view are calculated by rules (${DECISION_RULES_VERSION}), not reviewed by a person.`,
    computedAt,
  };

  const excluded = [
    ...lines.filter((l) => l.optional).map((l) => `${l.label} (optional)`),
    ...(i.loan ? ["Loan processing fees"] : ["Loan interest (no loan entered)"]),
    "GST on services",
    "Moving and furnishing not entered above",
  ];

  return { price, priceBasis, lines, cashNow, fiveYearRunning, fiveYearTotal, ownFundsNow, excluded, negotiation: neg, risks, unknowns, nextActions, confidence, record };
}

/** The report's cost view with the decision filled in, so every existing cost, negotiation and compare screen shows it. */
export function withDecision(costs: CostIntelligence, d: Decision): CostIntelligence {
  const n = d.negotiation;
  return {
    ...costs,
    ownership: d.lines.map(({ label, range, horizon, basis, optional }) => ({ label, range, horizon, basis, ...(optional ? { optional } : {}) })),
    excluded: [...new Set([...costs.excluded, ...d.excluded])],
    negotiation: {
      askingPrice: n.askingPrice,
      remediation: n.remediation,
      comparableCount: n.comparableCount || null,
      comparableRange: n.comparableRange,
      indicativeRange: n.indicativeRange,
      confidence: n.confidence,
      discussionPoints: n.discussionPoints.length ? n.discussionPoints : costs.negotiation.discussionPoints,
    },
  };
}

/** What the API returns for GET /v1/properties/{id}/decision. */
export type DecisionView = { inputs: DecisionInputs | null; updatedAt: string | null; decision: Decision };

export const NEGOTIATION_DISCLAIMER =
  "Decision support, not a valuation or appraisal, and not market value. Comparable sales are as you entered them; we have not checked them.";

/* ---------------- The purchase-figures form, shared by the websites and the app ---------------- */

export type ScalarKey = "askingPrice" | "agreedPrice" | "areaSqft" | "stampDutyPercent" | "registrationInr" | "brokeragePercent" | "legalFeesInr" | "societyChargesInr" | "insurancePerYearInr" | "maintenancePerMonthInr";

export type DecisionField = { key: ScalarKey; label: string; unit: "₹" | "%" | "sq ft" | "₹ a month" | "₹ a year"; hint: string };

/** The form's fields in order, with the same wording everywhere. */
export const DECISION_FIELDS: DecisionField[] = [
  { key: "askingPrice", label: "Asking price", unit: "₹", hint: "The seller's price." },
  { key: "agreedPrice", label: "Agreed price", unit: "₹", hint: "Once you have agreed a price; used instead of the asking price." },
  { key: "areaSqft", label: "Area", unit: "sq ft", hint: "As on the agreement, to compare price per square foot." },
  { key: "stampDutyPercent", label: "Stamp duty", unit: "%", hint: "Differs by state and buyer; your lawyer can confirm." },
  { key: "registrationInr", label: "Registration", unit: "₹", hint: "Registration fee and charges." },
  { key: "brokeragePercent", label: "Brokerage", unit: "%", hint: "Leave empty if there is no broker." },
  { key: "legalFeesInr", label: "Legal and due diligence", unit: "₹", hint: "Your lawyer's fees." },
  { key: "societyChargesInr", label: "Society transfer charges and deposits", unit: "₹", hint: "Ask the society." },
  { key: "maintenancePerMonthInr", label: "Society maintenance", unit: "₹ a month", hint: "The current monthly charge." },
  { key: "insurancePerYearInr", label: "Home insurance", unit: "₹ a year", hint: "Your quote or premium." },
];

export type ComparableForm = { price: string; areaSqft: string; date: string; source: string };

export type DecisionForm = Record<ScalarKey, string> & {
  interiorsMin: string;
  interiorsMax: string;
  furnitureMin: string;
  furnitureMax: string;
  loanAmount: string;
  loanRate: string;
  loanYears: string;
  comparables: ComparableForm[];
};

const text = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

export function inputsToForm(i: DecisionInputs | null): DecisionForm {
  const d = i ?? emptyDecisionInputs();
  const scalars = Object.fromEntries(DECISION_FIELDS.map((f) => [f.key, text(d[f.key])])) as Record<ScalarKey, string>;
  return {
    ...scalars,
    interiorsMin: text(d.interiors?.min),
    interiorsMax: text(d.interiors?.max),
    furnitureMin: text(d.furniture?.min),
    furnitureMax: text(d.furniture?.max),
    loanAmount: text(d.loan?.amountInr),
    loanRate: text(d.loan?.annualRatePercent),
    loanYears: text(d.loan?.years),
    comparables: d.comparables.map((c) => ({ price: String(c.price), areaSqft: text(c.areaSqft), date: c.date, source: c.source })),
  };
}

export const blankComparable = (): ComparableForm => ({ price: "", areaSqft: "", date: "", source: "" });

/** "₹1,25,000", "1.5" or "" (→ null). Anything else is NaN, reported by formToInputs. */
export function parseAmount(t: string): number | null {
  const s = t.replace(/[,₹\s%]/g, "");
  if (!s) return null;
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN;
}

/** Turns the form into inputs, or lists what to correct. */
export function formToInputs(f: DecisionForm, today: string): { inputs: DecisionInputs; problems: string[] } {
  const problems: string[] = [];
  const num = (label: string, t: string) => {
    const v = parseAmount(t);
    if (Number.isNaN(v)) {
      problems.push(`${label}: enter a number.`);
      return null;
    }
    return v;
  };
  const scalars = Object.fromEntries(DECISION_FIELDS.map((d) => [d.key, num(d.label, f[d.key])])) as Record<ScalarKey, number | null>;
  const pair = (label: string, a: string, b: string): InrRange | null => {
    const min = num(`${label} (from)`, a);
    const max = num(`${label} (to)`, b);
    if (min === null && max === null) return null;
    if (min === null || max === null) {
      problems.push(`${label}: enter both amounts, or neither.`);
      return null;
    }
    return { min, max };
  };
  const loanParts = [f.loanAmount, f.loanRate, f.loanYears];
  let loan: LoanInput | null = null;
  if (loanParts.some((t) => t.trim())) {
    const amountInr = num("Loan amount", f.loanAmount);
    const annualRatePercent = num("Loan interest rate", f.loanRate);
    const years = num("Loan term", f.loanYears);
    if (amountInr === null || annualRatePercent === null || years === null) problems.push("Loan: enter the amount, the interest rate and the term, or leave all three empty.");
    else loan = { amountInr, annualRatePercent, years };
  }
  const comparables: Comparable[] = [];
  f.comparables.forEach((c, n) => {
    if (!c.price.trim() && !c.areaSqft.trim() && !c.date.trim() && !c.source.trim()) return;
    const price = num(`Comparable ${n + 1} price`, c.price);
    const areaSqft = num(`Comparable ${n + 1} area`, c.areaSqft);
    if (price === null) problems.push(`Comparable ${n + 1}: enter the price.`);
    else comparables.push({ price, areaSqft, date: c.date.trim(), source: c.source.trim() });
  });
  const inputs: DecisionInputs = { ...scalars, interiors: pair("Interiors", f.interiorsMin, f.interiorsMax), furniture: pair("Furniture", f.furnitureMin, f.furnitureMax), loan, comparables };
  return { inputs, problems: problems.length ? problems : decisionInputProblems(inputs, today) };
}

export const negotiationStatusText: Record<NegotiationStatus, string> = {
  AVAILABLE: "Indicative range from your comparable sales and the estimated repairs.",
  NEED_PRICE: "Add the asking price to see a negotiation view.",
  NEED_COMPARABLES: `Add at least ${MIN_COMPARABLES} comparable sales to see an indicative range. Without them we show none.`,
  PRICE_AT_OR_BELOW_RANGE: "The asking price is already at or below the comparable sales after repairs, so no lower range is suggested.",
};
