import type { Service } from "./tables.ts";

/** The monolith's business area (ADR-005) for each of its schemas. */
export const AREA_OF: Record<string, string> = {
  property: "property", passport: "passport", inspection: "inspection", operations: "operations", payments: "operations", inspectors: "operations", support: "operations", reports: "reports", costs: "reports",
  evidence: "evidence", documents: "documents", privacy: "privacy", partners: "partners", design: "design", catalog: "catalog", platform: "platform", intelligence: "platform",
};
/** The services' databases by their usual names (infra/postgres/init.sql). The catalogue is in the Studio's. */
export const SERVICES: Record<Service, string> = {
  property: "property", inspection: "inspection", documents: "documents", partners: "partners", evidence: "evidence", ai: "ai", design: "design", catalog: "design", account: "account", notifications: "notifications", audit: "audit",
};
