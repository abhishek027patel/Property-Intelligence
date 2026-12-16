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
  /** The actor's inspector profile ids: a profile with their id, or profiles linked to their sign-in user. */
  async function profileIds(actor: Actor): Promise<Set<string>> {
    const [own, linked] = await Promise.all([deps.inspectors.get(actor.id), deps.inspectors.find({ userId: actor.id })]);
    return new Set([...(own ? [own.id] : []), ...linked.map((p) => p.id)]);
  }
  async function visibleJobIds(actor: Actor): Promise<Set<string> | "all"> {
    if (actorCan(actor, "jobs.view")) return "all";
    const ids = [...(await profileIds(actor))];
    const jobs = (await Promise.all(ids.map((inspectorId) => deps.opsJobs.find({ inspectorId })))).flat();
    return new Set(jobs.map((j) => j.id));
  }
  /** 404 (not 403) for someone else's job, so job ids are not confirmed to outsiders. */
  async function assertOwnJob(actor: Actor, jobId: string): Promise<void> {
    if (actorCan(actor, "jobs.view")) return;
    const [job, ids] = await Promise.all([deps.opsJobs.get(jobId), profileIds(actor)]);
    if (!job || job.data.inspectorId === null || !ids.has(job.data.inspectorId)) throw notFound(`Job ${jobId}`);
  }
  return { visibleJobIds, assertOwnJob };
}
