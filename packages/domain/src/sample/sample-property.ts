/** Illustrative sample property (labelled as sample data in every UI). Shared by both customer frontends. */
import type { PropertyWorkspace } from "../property.ts";
import { buildSampleRecords } from "./sample-records.ts";
import { sampleProperty, sampleReport } from "./sample-report.ts";

export { SAMPLE_PROPERTY_ID } from "./sample-report.ts";

export const samplePropertyWorkspace: PropertyWorkspace = {
  isSample: true,
  lastUpdated: "2026-01-24T10:42:00+05:30",
  property: sampleProperty,
  report: sampleReport,
  records: buildSampleRecords(sampleReport.findings),
};
