/** Which business events notify whom, and with which template. Pure, so it is unit-tested. */

export type EventEnvelope = {
  eventId: string;
  eventType: string;
  aggregateId: string;
  occurredAt?: string;
  payload: Record<string, unknown>;
};

export type Notification = {
  channel: "email" | "sms" | "whatsapp";
  audience: "customer" | "inspector" | "operations";
  template: string;
  /** Customer/inspector id lookup happens in the Identity service (not built yet). */
  subjectId: string;
  data: Record<string, unknown>;
};

const RULES: Record<string, { audience: Notification["audience"]; template: string }[]> = {
  InspectionScheduled: [
    { audience: "customer", template: "inspection-scheduled" },
    { audience: "inspector", template: "job-assigned" },
  ],
  InspectionSubmitted: [{ audience: "operations", template: "qa-needed" }],
  ReportDelivered: [{ audience: "customer", template: "report-ready" }],
  ReportCorrected: [{ audience: "customer", template: "report-corrected" }],
  ReportCorrectionDeclined: [{ audience: "customer", template: "correction-declined" }],
  InspectionCancelled: [{ audience: "customer", template: "inspection-cancelled" }],
  RefundCompleted: [{ audience: "customer", template: "refund-completed" }],
  PropertyCreated: [{ audience: "customer", template: "property-received" }],
};

export function notificationsFor(event: EventEnvelope): Notification[] {
  return (RULES[event.eventType] ?? []).map((rule) => ({
    channel: "email",
    audience: rule.audience,
    template: rule.template,
    subjectId: event.aggregateId,
    data: { eventId: event.eventId, ...event.payload },
  }));
}

/** Deduplicates deliveries: Kafka delivers at least once, customers must not get duplicates. */
export class SeenEvents {
  private seen = new Map<string, number>();
  private max: number;

  constructor(max = 10_000) {
    this.max = max;
  }

  firstTime(eventId: string): boolean {
    if (this.seen.has(eventId)) return false;
    this.seen.set(eventId, Date.now());
    if (this.seen.size > this.max) {
      const oldest = this.seen.keys().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    return true;
  }
}

export interface Sender {
  send(notification: Notification): Promise<void>;
}

/** Default sender: logs without contact details. Replace with an email/SMS/WhatsApp provider adapter. */
export class LogSender implements Sender {
  readonly sent: Notification[] = [];
  async send(notification: Notification): Promise<void> {
    this.sent.push(notification);
    if (process.env.NODE_ENV !== "test") {
      console.log(JSON.stringify({ level: "info", msg: "notification not sent (no provider configured)", template: notification.template, audience: notification.audience }));
    }
  }
}

export function parseEnvelope(raw: string | null | undefined): EventEnvelope | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<EventEnvelope>;
    if (typeof value.eventId !== "string" || typeof value.eventType !== "string" || typeof value.aggregateId !== "string") return null;
    return { eventId: value.eventId, eventType: value.eventType, aggregateId: value.aggregateId, occurredAt: value.occurredAt, payload: value.payload ?? {} };
  } catch {
    return null;
  }
}
