import type { InspectorProfile } from "../../domain/inspectors.ts";
import type { OpsJob } from "../../domain/operations.ts";
import { actorCan, type Actor } from "../../http/middleware.ts";
import { notFound } from "../../http/problem.ts";
import type { AggregateStore } from "../../platform/store.ts";

/**
 * SSOT 140.3: inspectors see and change only jobs assigned to them; staff who can view all jobs see everything.
 * An inspector is matched by profile id (development headers) or by the profile's linked Keycloak user.
 */
export function jobAccess(deps: { inspectors: AggregateStore<InspectorProfile>; opsJobs: AggregateStore<OpsJob> }) {
  async function visibleJobIds(actor: Actor): Promise<Set<string> | "all"> {
    if (actorCan(actor, "jobs.view")) return "all";
    const profiles = (await deps.inspectors.list()).map((p) => p.data).filter((p) => p.id === actor.id || (p.userId !== null && p.userId === actor.id));
    const ids = new Set(profiles.map((p) => p.id));
    return new Set((await deps.opsJobs.list()).filter((j) => j.data.inspectorId !== null && ids.has(j.data.inspectorId)).map((j) => j.id));
  }
  /** 404 (not 403) for someone else's job, so job ids are not confirmed to outsiders. */
  async function assertOwnJob(actor: Actor, jobId: string): Promise<void> {
    const visible = await visibleJobIds(actor);
    if (visible !== "all" && !visible.has(jobId)) throw notFound(`Job ${jobId}`);
  }
  return { visibleJobIds, assertOwnJob };
}
