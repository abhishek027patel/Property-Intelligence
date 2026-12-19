/**
 * SAMPLE DATA: illustrative purchase figures for the sample property, so the decision view can be shown without an
 * account. Not real prices, rates or sales. Screens label it as sample data.
 */
import { decide, type Decision, type DecisionInputs } from "../decision.ts";
import type { PropertyWorkspace } from "../property.ts";

export const sampleDecisionInputs: DecisionInputs = {
  askingPrice: 1_18_00_000,
  agreedPrice: null,
  areaSqft: 1_250,
  stampDutyPercent: 6,
  registrationInr: 30_000,
  brokeragePercent: 1,
  legalFeesInr: 40_000,
  societyChargesInr: 50_000,
  interiors: { min: 3_20_000, max: 4_80_000 },
  furniture: null,
  loan: { amountInr: 90_00_000, annualRatePercent: 8.75, years: 20 },
  insurancePerYearInr: 8_000,
  maintenancePerMonthInr: 6_500,
  comparables: [
    { price: 1_10_00_000, areaSqft: 1_200, date: "2025-08-14", source: "Sample: registered sale, same society" },
    { price: 1_16_00_000, areaSqft: 1_300, date: "2025-06-02", source: "Sample: registered sale, next building" },
    { price: 1_13_50_000, areaSqft: 1_240, date: "2025-10-21", source: "Sample: broker-reported sale" },
  ],
};

/** The sample property's decision, worked out by the same rules on the report's date (so it never changes). */
export function sampleDecision(w: PropertyWorkspace): Decision {
  return decide(w, sampleDecisionInputs, w.report.issuedAt, `${w.report.issuedAt}T00:00:00Z`);
}
