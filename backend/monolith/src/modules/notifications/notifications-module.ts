import type { OpsJob } from "../../domain/operations.ts";
import type { EventBus } from "../../platform/events.ts";
import type { Notification, Notifier } from "../../platform/integrations.ts";
import { canSendLater } from "../../platform/notifiers.ts";
import type { AggregateStore } from "../../platform/store.ts";
import { renderMessage, type TemplateName } from "./templates.ts";

/**
 * Notifications context (SSOT A.23): reacts to business events and messages the customer who booked the job.
 * Email when we have their address (from sign-in); WhatsApp only when they opted in at booking.
 * Sample jobs have no contact details, so nothing is sent for them. A failed message never blocks the workflow. One that has
 * certainly not gone out (the provider is paused or takes none right now) is sent later through the outbox; one that
 * may have gone out is not, so nobody gets it twice.
 */
const TEMPLATES: Record<string, TemplateName> = {
  PaymentCaptured: "payment-received",
  InspectionScheduled: "inspection-scheduled",
  ReportDelivered: "report-ready",
  ReportCorrected: "report-corrected",
  ReportCorrectionDeclined: "correction-declined",
  InspectionCancelled: "inspection-cancelled",
  RefundCompleted: "refund-completed",
};

export function notificationsFor(job: OpsJob, template: TemplateName, customerAppUrl: string): Notification[] {
  const message = renderMessage(template, {
    jobId: job.id,
    propertyTitle: job.propertyTitle,
    city: job.city,
    customerName: job.customerName,
    scheduledAt: job.scheduledAt,
    reportUrl: `${customerAppUrl}/properties/${encodeURIComponent(job.propertyId)}/report`,
    accountUrl: `${customerAppUrl}/account`,
  });
  const out: Notification[] = [];
  const base = { template, subject: message.subject, text: message.text, whatsappTemplate: message.whatsappTemplate, whatsappParams: message.whatsappParams, jobId: job.id };
  if (job.customerEmail) out.push({ ...base, channel: "email", to: job.customerEmail });
  if (job.customerPhone && job.whatsappOptIn) out.push({ ...base, channel: "whatsapp", to: job.customerPhone });
  return out;
}

export function registerNotifications(bus: EventBus, notifier: Notifier, deps: { jobs: Pick<AggregateStore<OpsJob>, "get">; customerAppUrl: string }): void {
  for (const [eventType, template] of Object.entries(TEMPLATES)) {
    // One subscriber per channel: when WhatsApp has to wait, the e-mail that went out is not sent again.
    for (const [name, channel] of [["customer-messages", "email"], ["customer-whatsapp", "whatsapp"]] as const) bus.subscribe(eventType, name, async (event) => {
      const job = await deps.jobs.get(event.aggregateId);
      if (!job) return;
      // Sent later, it may no longer be true.
      if (template === "inspection-scheduled" && job.data.status === "CANCELLED") return;
      for (const n of notificationsFor(job.data, template, deps.customerAppUrl).filter((x) => x.channel === channel)) {
        try {
          await notifier.send(n);
        } catch (error) {
          if (canSendLater(error)) throw error;
          console.error(JSON.stringify({ level: "error", msg: "notification failed", channel: n.channel, template, jobId: job.id, error: String(error) }));
        }
      }
    });
  }
}
