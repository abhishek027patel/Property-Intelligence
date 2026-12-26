import type { RoomDimension } from "../../domain/inspection.ts";
import type { OpsJob } from "../../domain/operations.ts";
import type { Finding, PropertyWorkspace } from "../../domain/property.ts";
import type { AggregateStore } from "../../platform/store.ts";
import type { PropertyRecord } from "../property/property-module.ts";

/** What a design may use from a property's report: findings as delivered, and the inspector's room sizes. */
export type PropertyReport = { title: string; location: string; findings: Finding[]; rooms: RoomDimension[] };
export type ReportSource = (propertyId: string) => Promise<PropertyReport | null>;

/** What the Studio needs to know of a property. In the services another service has it, so it is asked for as little as possible. */
export type DesignProperty = Pick<PropertyRecord, "id" | "type" | "location" | "createdBy" | "mergedInto">;
export type DesignProperties = Pick<AggregateStore<DesignProperty>, "get" | "find">;

/**
 * Reads a delivered report only: nothing from an inspection reaches a customer's design before QA approved the report.
 * The caller checks that the property is the customer's own.
 */
export function createReportSource(deps: {
  workspaces: AggregateStore<PropertyWorkspace>;
  jobs: AggregateStore<OpsJob>;
  drafts: AggregateStore<{ rooms: RoomDimension[]; submittedAt: string | null }>;
}): ReportSource {
  return async (propertyId) => {
    const workspace = await deps.workspaces.get(propertyId);
    if (!workspace || workspace.data.isSample) return null;
    const w = workspace.data;
    // The latest delivered inspection that has room sizes.
    const jobs = (await deps.jobs.find({ propertyId, status: "DELIVERED" })).map((j) => j.data).sort((a, b) => (b.scheduledAt ?? b.requestedAt).localeCompare(a.scheduledAt ?? a.requestedAt));
    let rooms: RoomDimension[] = [];
    for (const job of jobs) {
      const draft = await deps.drafts.get(job.id);
      if (draft?.data.submittedAt && draft.data.rooms.length) {
        rooms = draft.data.rooms;
        break;
      }
    }
    return { title: w.property.title, location: w.property.location, findings: w.report.findings, rooms };
  };
}
