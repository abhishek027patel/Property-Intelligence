import { MAX_INVITED, requestStatus, type Project, type Quote, type QuoteRequest, type Vendor } from "../../domain/vendors.ts";
import type { OpsJob } from "../../domain/operations.ts";
import type { DomainEvent, EventBus } from "../../platform/events.ts";
import type { Notification, Notifier } from "../../platform/integrations.ts";
import { canSendLater } from "../../platform/notifiers.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";

/**
 * E-mails about quotes (SSOT 37): vendors hear of a new lead and of an accepted quote, the customer of a quote that came in.
 * A lead's e-mail names the trade and the city only. It never says who the customer is, which other vendors were asked or
 * what the platform estimates; the rest is behind the vendor's sign-in.
 */
export type Person = { name: string; email: string | null };
export type QuoteSource = {
  /** Null when the request is no longer open. */
  lead(requestId: string): Promise<{ category: string; city: string; vendors: Person[] } | null>;
  /** Null when the quote was replaced, accepted or declined meanwhile. */
  quote(quoteId: string): Promise<{ title: string; vendorName: string; customer: Person | null; fromDesign: boolean } | null>;
  project(projectId: string): Promise<{ title: string; vendor: Person } | null>;
};
export type AppUrls = { customer: string; partner: string; studio: string | null };

/** The records themselves, where they are in the same backend. */
export function quoteSource(deps: { requests: AggregateStore<QuoteRequest>; quotes: AggregateStore<Quote>; vendors: AggregateStore<Vendor>; projects: AggregateStore<Project>; jobs: AggregateStore<OpsJob> }, now = () => new Date().toISOString()): QuoteSource {
  const vendor = (v: Vendor): Person => ({ name: v.contactName, email: v.deletedAt ? null : v.email });
  return {
    async lead(id) {
      const r = (await deps.requests.get(id))?.data;
      if (!r || requestStatus(r, now()) !== "OPEN") return null;
      // In the order they were invited: a retry must meet the same person in the same place.
      const found = new Map((await deps.vendors.getMany(r.invitedVendorIds)).map((v) => [v.id, vendor(v.data)]));
      return { category: r.category, city: r.city, vendors: r.invitedVendorIds.map((v) => found.get(v) ?? { name: "", email: null }) };
    },
    async quote(id) {
      const q = (await deps.quotes.get(id))?.data, r = q ? (await deps.requests.get(q.requestId))?.data : null;
      if (!q || !r || q.status !== "SUBMITTED") return null;
      // The address they gave with their latest booking, else the one they were signed in with when they asked.
      const jobs = (await findEvery(deps.jobs, { customerId: r.customerId })).map((j) => j.data).filter((j) => j.customerEmail).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      return { title: r.title, vendorName: q.vendorName, fromDesign: Boolean(r.designId), customer: jobs[0] ? { name: jobs[0].customerName, email: jobs[0].customerEmail ?? null } : r.customerEmail ? { name: "", email: r.customerEmail } : null };
    },
    async project(id) {
      const p = (await deps.projects.get(id))?.data, v = p ? (await deps.vendors.get(p.vendorId))?.data : null;
      return p && v ? { title: p.title, vendor: vendor(v) } : null;
    },
  };
}

const mail = (to: Person, template: string, subject: string, body: string): Notification | null =>
  to.email ? { channel: "email", to: to.email, template, subject, text: `Hello ${to.name.split(" ")[0] || "there"},\n\n${body}\n\n— Property Intelligence`, whatsappTemplate: "", whatsappParams: [], jobId: "" } : null;

export function registerQuoteMessages(bus: EventBus, notifier: Notifier, source: QuoteSource, urls: AppUrls): void {
  const on = (eventType: string, name: string, message: (event: DomainEvent) => Promise<Notification | null>) =>
    bus.subscribe(eventType, name, async (event) => {
      const n = await message(event);
      if (!n) return;
      try {
        await notifier.send(n);
      } catch (error) {
        if (canSendLater(error)) throw error;
        console.error(JSON.stringify({ level: "error", msg: "notification failed", channel: n.channel, template: n.template, error: String(error) }));
      }
    });
  // One subscriber per invited vendor: when one message has to wait, the others are not sent twice.
  for (let i = 0; i < MAX_INVITED; i++) on("QuoteRequested", `vendor-lead-${i + 1}`, async (event) => {
    const lead = await source.lead(event.aggregateId), to = lead?.vendors[i];
    return lead && to ? mail(to, "vendor-new-lead", `New request: ${lead.category} in ${lead.city}`, `A customer in ${lead.city} asks for a quote: ${lead.category}.\n\nSee what is needed and send your quote: ${urls.partner}/leads\n\nThe customer's contact details are shared only with the vendor whose quote they accept.`) : null;
  });
  on("VendorQuoteReceived", "customer-quote", async (event) => {
    const q = await source.quote(event.aggregateId);
    // Quotes for a design are in the Studio, the others beside the property.
    const where = q?.fromDesign && urls.studio ? urls.studio : `${urls.customer}/account`;
    return q?.customer ? mail(q.customer, "quote-received", `A quote for: ${q.title}`, `${q.vendorName} sent a quote for "${q.title}".\n\nCompare it and decide: ${where}\n\nThe vendor gets your contact details only if you accept.`) : null;
  });
  on("VendorQuoteAccepted", "vendor-accepted", async (event) => {
    const p = await source.project(event.aggregateId);
    return p ? mail(p.vendor, "vendor-quote-accepted", `Your quote was accepted: ${p.title}`, `The customer accepted your quote for "${p.title}". Their contact details are in the project now.\n\nOpen it: ${urls.partner}/projects`) : null;
  });
}
