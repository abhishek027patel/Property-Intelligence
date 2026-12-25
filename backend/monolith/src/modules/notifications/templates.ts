/**
 * Customer messages (SSOT A.23). Plain wording, no marketing, nothing that implies certification.
 * WhatsApp business-initiated messages must use templates approved in Meta Business Manager; each template
 * below lists the body parameters in order, so the approved template text must use {{1}}, {{2}}… the same way.
 */

export type TemplateName = "inspection-scheduled" | "report-ready" | "inspection-cancelled" | "refund-completed" | "payment-received" | "report-corrected" | "correction-declined";

export type MessageContext = { jobId: string; propertyTitle: string; city: string; customerName: string; scheduledAt: string | null; reportUrl: string; accountUrl: string };

export type RenderedMessage = { subject: string; text: string; whatsappTemplate: string; whatsappParams: string[] };

function ist(iso: string | null): string {
  if (!iso) return "the agreed time";
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) + " IST";
}

export function renderMessage(template: TemplateName, c: MessageContext): RenderedMessage {
  const greeting = `Hello ${c.customerName.split(" ")[0] || "there"},`;
  const property = `${c.propertyTitle}, ${c.city}`;
  const sign = "— Property Intelligence";
  switch (template) {
    case "inspection-scheduled":
      return {
        subject: `Inspection scheduled: ${property}`,
        text: `${greeting}\n\nYour inspection for ${property} (${c.jobId}) is scheduled for ${ist(c.scheduledAt)}. Please make sure the inspector can access every room, the terrace and the electrical panel.\n\nTrack it here: ${c.accountUrl}\n\n${sign}`,
        whatsappTemplate: "pi_inspection_scheduled",
        whatsappParams: [property, ist(c.scheduledAt), c.jobId],
      };
    case "report-ready":
      return {
        subject: `Your Property Health Report is ready: ${property}`,
        text: `${greeting}\n\nYour Property Health Report for ${property} (${c.jobId}) is ready. It shows what was assessed, what was found with its evidence, likely cost ranges and what remains unknown.\n\nOpen it here: ${c.reportUrl}\n\nThe report is decision support, not a certificate of structural safety or title.\n\n${sign}`,
        whatsappTemplate: "pi_report_ready",
        whatsappParams: [property, c.reportUrl],
      };
    case "report-corrected":
      return {
        subject: `Your Property Health Report was corrected: ${property}`,
        text: `${greeting}\n\nWe corrected your Property Health Report for ${property} (${c.jobId}). The report says at the top what changed. Please use this version from now on.\n\nOpen it here: ${c.reportUrl}\n\n${sign}`,
        whatsappTemplate: "pi_report_corrected",
        whatsappParams: [property, c.reportUrl],
      };
    case "correction-declined":
      return {
        subject: `About the mistake you reported: ${property}`,
        text: `${greeting}\n\nThank you for telling us about a possible mistake in your report for ${property} (${c.jobId}). Our quality team checked it and did not change the report. You can read why at the end of the report.\n\nOpen it here: ${c.reportUrl}\n\nIf you do not agree, reply through Support in your account: ${c.accountUrl}\n\n${sign}`,
        whatsappTemplate: "pi_correction_declined",
        whatsappParams: [property, c.reportUrl],
      };
    case "inspection-cancelled":
      return {
        subject: `Inspection cancelled: ${property}`,
        text: `${greeting}\n\nThe inspection for ${property} (${c.jobId}) has been cancelled. If you paid, the refund is being processed and you will get another message when it is done.\n\n${c.accountUrl}\n\n${sign}`,
        whatsappTemplate: "pi_inspection_cancelled",
        whatsappParams: [property, c.jobId],
      };
    case "refund-completed":
      return {
        subject: `Refund completed: ${c.jobId}`,
        text: `${greeting}\n\nThe refund for ${property} (${c.jobId}) has been completed. Banks can take a few working days to show it.\n\n${sign}`,
        whatsappTemplate: "pi_refund_completed",
        whatsappParams: [property, c.jobId],
      };
    case "payment-received":
      return {
        subject: `Payment received: ${c.jobId}`,
        text: `${greeting}\n\nWe have received your payment for ${property} (${c.jobId}). We will confirm the inspection time shortly.\n\n${c.accountUrl}\n\n${sign}`,
        whatsappTemplate: "pi_payment_received",
        whatsappParams: [property, c.jobId],
      };
  }
}
