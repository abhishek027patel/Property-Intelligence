import type { MyProperty } from "@pi/web-auth/customer";
import { samplePropertyWorkspace } from "@pi/domain/sample";

/** SAMPLE DATA: the illustrative property shown in sample mode (labelled on every screen). */
export const sampleProperties: MyProperty[] = [
  { ...samplePropertyWorkspace.property, createdAt: samplePropertyWorkspace.lastUpdated, reportAvailable: true, jobs: [] },
];
export { samplePropertyWorkspace };
