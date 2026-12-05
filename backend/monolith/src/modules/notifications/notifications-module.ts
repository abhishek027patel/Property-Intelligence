import type { EventBus } from "../../platform/events.ts";
import type { Notifier } from "../../platform/integrations.ts";

/**
 * Notifications context (SSOT A.23): reacts to business events. Recipients are looked up by the
 * Identity module once it stores contact details; until then messages go to the log notifier.
 */
export function registerNotifications(bus: EventBus, notifier: Notifier): void {
  const templates: Record<string, string> = {
    InspectionScheduled: "inspection-scheduled",
    ReportDelivered: "report-ready",
    InspectionCancelled: "inspection-cancelled",
    RefundCompleted: "refund-completed",
  };
  for (const [eventType, template] of Object.entries(templates)) {
    bus.subscribe(eventType, async (event) => {
      await notifier.send({ channel: "email", to: `customer-of:${event.aggregateId}`, template, data: { jobId: event.aggregateId, ...event.payload } });
    });
  }
}
