import type { InspectorProfile } from "../../../monolith/src/domain/inspectors.ts";
import type { OpsJob } from "../../../monolith/src/domain/operations.ts";
import { registerCustomerPush, registerInspectorPush } from "../../../monolith/src/modules/notifications/mobile-push.ts";
import { registerNotifications } from "../../../monolith/src/modules/notifications/notifications-module.ts";
import { registerQuoteMessages, type AppUrls, type Person, type QuoteSource } from "../../../monolith/src/modules/notifications/quote-messages.ts";
import type { EventBus } from "../../../monolith/src/platform/events.ts";
import type { Notifier } from "../../../monolith/src/platform/integrations.ts";
import type { PushSender } from "../../../monolith/src/platform/push.ts";
import type { Ask } from "../../../monolith/src/platform/service-kit.ts";
import type { Stored } from "../../../monolith/src/platform/store.ts";
import type { DeviceStore } from "./device-store.ts";

/**
 * Who is told what: the monolith's own notifications module (ADR-006), so the words are written once. This service keeps no
 * copy of bookings, vendors or quotes: it asks for the current record when a message goes out. So nobody whose account was
 * deleted meanwhile is written to, and a service that is away only makes the message wait.
 */
type JobFacts = Pick<OpsJob, "id" | "propertyId" | "propertyTitle" | "city" | "customerId" | "customerName" | "customerEmail" | "customerPhone" | "whatsappOptIn" | "status" | "scheduledAt" | "inspectorId">;

const stored = <T>(id: string, data: unknown): Stored<T> => ({ id, version: 0, data: data as T });

export function registerMessages(bus: EventBus, deps: { notifier: Notifier; push: PushSender; devices: DeviceStore; inspection: Ask; documents: Ask; urls: AppUrls }): void {
  const { inspection, documents } = deps;
  const jobs = {
    async get(id: string) {
      const job = (await inspection("POST", "/internal/messages/job", { id })) as JobFacts | null;
      return job && stored<OpsJob>(job.id, job);
    },
  };
  const inspectors = {
    async get(id: string) {
      const found = (await inspection("POST", "/internal/messages/inspector", { id })) as { userId: string | null } | null;
      return found && stored<InspectorProfile>(id, { id, userId: found.userId });
    },
  };
  const devices = {
    find: async (match: Record<string, unknown>) =>
      (await deps.devices.ofUser(String(match.userId))).filter((d) => d.data.app === match.app && d.data.status === match.status).map((d) => ({ id: d.data.id, ...d })),
    async save(id: string, data: Parameters<DeviceStore["save"]>[0], version: number) {
      await deps.devices.save(data, version); // changed meanwhile: the phone checked in again, so its token is new
      return { id, data, version: version + 1 };
    },
  };
  const quotes: QuoteSource = {
    lead: async (id) => (await documents("POST", "/internal/messages/lead", { id })) as Awaited<ReturnType<QuoteSource["lead"]>>,
    async quote(id) {
      const q = (await documents("POST", "/internal/messages/quote", { id })) as { title: string; vendorName: string; fromDesign: boolean; customerId: string; customerEmail?: string | null } | null;
      if (!q) return null;
      const booked = (await inspection("POST", "/internal/messages/customer", { id: q.customerId })) as Person | null;
      return { title: q.title, vendorName: q.vendorName, fromDesign: q.fromDesign, customer: booked?.email ? booked : q.customerEmail ? { name: "", email: q.customerEmail } : null };
    },
    project: async (id) => (await documents("POST", "/internal/messages/project", { id })) as Awaited<ReturnType<QuoteSource["project"]>>,
  };
  registerNotifications(bus, deps.notifier, { jobs, customerAppUrl: deps.urls.customer });
  registerInspectorPush(bus, deps.push, { jobs, inspectors, devices });
  registerCustomerPush(bus, deps.push, { jobs, devices });
  registerQuoteMessages(bus, deps.notifier, quotes, deps.urls);
}
