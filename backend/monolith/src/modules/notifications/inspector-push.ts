import type { Device } from "../../domain/mobile.ts";
import type { InspectorProfile } from "../../domain/inspectors.ts";
import type { OpsJob } from "../../domain/operations.ts";
import type { EventBus } from "../../platform/events.ts";
import type { PushMessage, PushSender } from "../../platform/push.ts";
import type { AggregateStore } from "../../platform/store.ts";

/**
 * Tells the assigned inspector's phones about their jobs (SSOT 34, 141.5 #2). The message says which property and
 * when, never who the customer is: push messages pass through Apple's, Google's and Expo's servers.
 * A failed push never blocks the workflow.
 */
type Kind = "assigned" | "returned" | "cancelled";

const EVENTS: Record<string, Kind> = { InspectionScheduled: "assigned", InspectionReturned: "returned", InspectionCancelled: "cancelled" };

const TITLES: Record<Kind, string> = {
  assigned: "Inspection scheduled",
  returned: "Inspection sent back by quality review",
  cancelled: "Inspection cancelled",
};

const ist = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) + " IST" : "time to be confirmed";

export function inspectorMessage(job: Pick<OpsJob, "id" | "propertyTitle" | "city" | "scheduledAt">, kind: Kind): Omit<PushMessage, "to"> {
  const where = `${job.propertyTitle}, ${job.city}`;
  const body = kind === "returned" ? `${where}: open the inspection to see what to fix.` : kind === "cancelled" ? `${where} is no longer on your schedule.` : `${where} · ${ist(job.scheduledAt)}`;
  return { title: TITLES[kind], body, data: { jobId: job.id, kind } };
}

export function registerInspectorPush(
  bus: EventBus,
  push: PushSender,
  deps: { jobs: AggregateStore<OpsJob>; inspectors: AggregateStore<InspectorProfile>; devices: AggregateStore<Device> },
): void {
  for (const [eventType, kind] of Object.entries(EVENTS)) {
    bus.subscribe(eventType, async (event) => {
      const job = (await deps.jobs.get(event.aggregateId))?.data;
      if (!job?.inspectorId) return;
      const profile = (await deps.inspectors.get(job.inspectorId))?.data;
      // The inspector's sign-in: the profile id itself (development) or the linked identity-provider user.
      const userIds = [...new Set([job.inspectorId, profile?.userId].filter((v): v is string => Boolean(v)))];
      const devices = (await Promise.all(userIds.map((userId) => deps.devices.find({ userId, app: "inspector", status: "ACTIVE" })))).flat().filter((d) => d.data.pushToken);
      if (!devices.length) return;
      const message = inspectorMessage(job, kind);
      try {
        const results = await push.send(devices.map((d) => ({ ...message, to: d.data.pushToken ?? "" })));
        for (const r of results.filter((x) => x.unregistered)) {
          const stale = devices.find((d) => d.data.pushToken === r.to);
          // The app was removed from that phone: stop sending to it.
          if (stale) await deps.devices.save(stale.id, { ...stale.data, pushToken: null }, stale.version);
        }
      } catch (error) {
        console.error(JSON.stringify({ level: "error", msg: "push failed", eventType, jobId: job.id, error: String(error) }));
      }
    });
  }
}
