import type { Device } from "../../domain/mobile.ts";
import type { InspectorProfile } from "../../domain/inspectors.ts";
import type { OpsJob } from "../../domain/operations.ts";
import { canSendLater } from "../../platform/notifiers.ts";
import type { EventBus } from "../../platform/events.ts";
import type { PushMessage, PushSender } from "../../platform/push.ts";
import type { AggregateStore } from "../../platform/store.ts";

/**
 * Push to the mobile apps (SSOT 141.4, 141.5 #2).
 *
 * Inspectors: tells the assigned inspector's phones about their jobs (SSOT 34, 141.5 #2). The message says which property and
 * when, never who the customer is: push messages pass through Apple's, Google's and Expo's servers.
 * A failed push never blocks the workflow; one the push service certainly did not take is sent later.
 */
/** Only what is used here, so that notification-service can answer from its own table and from the other services. */
type Jobs = Pick<AggregateStore<OpsJob>, "get">;
type Devices = Pick<AggregateStore<Device>, "find" | "save">;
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
  deps: { jobs: Jobs; inspectors: Pick<AggregateStore<InspectorProfile>, "get">; devices: Devices },
): void {
  for (const [eventType, kind] of Object.entries(EVENTS)) {
    bus.subscribe(eventType, "inspector-push", async (event) => {
      const job = (await deps.jobs.get(event.aggregateId))?.data;
      if (!job?.inspectorId) return;
      const profile = (await deps.inspectors.get(job.inspectorId))?.data;
      // The inspector's sign-in: the profile id itself (development) or the linked identity-provider user.
      const userIds = [...new Set([job.inspectorId, profile?.userId].filter((v): v is string => Boolean(v)))];
      const devices = (await Promise.all(userIds.map((userId) => deps.devices.find({ userId, app: "inspector", status: "ACTIVE" })))).flat();
      try {
        // Tokens the push service reports as dead (app removed from that phone) are cleared.
        await sendTo(push, deps.devices, devices, inspectorMessage(job, kind));
      } catch (error) {
        if (canSendLater(error)) throw error;
        console.error(JSON.stringify({ level: "error", msg: "push failed", eventType, jobId: job.id, error: String(error) }));
      }
    });
  }
}

/* ---------------- Customers (SSOT 141.4: "inspection scheduled", "report ready") ---------------- */

type CustomerKind = "scheduled" | "report-ready" | "report-corrected" | "cancelled";

const CUSTOMER_EVENTS: Record<string, CustomerKind> = { InspectionScheduled: "scheduled", ReportDelivered: "report-ready", ReportCorrected: "report-corrected", InspectionCancelled: "cancelled" };

/** The customer's own booking: property and time; the report itself is opened in the app after sign-in. */
export function customerMessage(job: Pick<OpsJob, "propertyId" | "propertyTitle" | "scheduledAt">, kind: CustomerKind): Omit<PushMessage, "to"> {
  const data = { propertyId: job.propertyId, kind };
  if (kind === "report-ready") return { title: "Your report is ready", body: `${job.propertyTitle}: open it in the app.`, data };
  if (kind === "report-corrected") return { title: "Your report was corrected", body: `${job.propertyTitle}: open it to see what changed.`, data };
  if (kind === "cancelled") return { title: "Inspection cancelled", body: `${job.propertyTitle}: see the app for what happens next.`, data };
  return { title: "Inspection scheduled", body: `${job.propertyTitle} · ${ist(job.scheduledAt)}`, data };
}

async function sendTo(push: PushSender, devices: Devices, found: Awaited<ReturnType<AggregateStore<Device>["find"]>>, message: Omit<PushMessage, "to">): Promise<void> {
  const withToken = found.filter((d) => d.data.pushToken);
  if (!withToken.length) return;
  const results = await push.send(withToken.map((d) => ({ ...message, to: d.data.pushToken ?? "" })));
  for (const r of results.filter((x) => x.unregistered)) {
    const stale = withToken.find((d) => d.data.pushToken === r.to);
    if (stale) await devices.save(stale.id, { ...stale.data, pushToken: null }, stale.version);
  }
}

export function registerCustomerPush(bus: EventBus, push: PushSender, deps: { jobs: Jobs; devices: Devices }): void {
  for (const [eventType, kind] of Object.entries(CUSTOMER_EVENTS)) {
    bus.subscribe(eventType, "customer-push", async (event) => {
      const job = (await deps.jobs.get(event.aggregateId))?.data;
      if (!job?.customerId) return; // sample jobs have no customer account
      try {
        await sendTo(push, deps.devices, await deps.devices.find({ userId: job.customerId, app: "customer", status: "ACTIVE" }), customerMessage(job, kind));
      } catch (error) {
        if (canSendLater(error)) throw error;
        console.error(JSON.stringify({ level: "error", msg: "push failed", eventType, jobId: job.id, error: String(error) }));
      }
    });
  }
}
