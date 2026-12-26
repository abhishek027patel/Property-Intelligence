import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryStores } from "../src/app.ts";
import type { OpsJob } from "../src/domain/operations.ts";
import { leadView, type Project, type Quote, type QuoteRequest, type Vendor } from "../src/domain/vendors.ts";
import { quoteSource, registerQuoteMessages } from "../src/modules/notifications/quote-messages.ts";
import { EventBus, newEvent, NoopPublisher } from "../src/platform/events.ts";
import type { Notification } from "../src/platform/integrations.ts";

const NOW = "2026-12-26T10:00:00.000Z";

async function setUp() {
  const s = memoryStores(), sent: Notification[] = [];
  const request = { id: "QR-1", customerId: "asha", category: "Waterproofing", city: "Indore", title: "Bathroom wall", scope: "Seal it", estimate: { min: 10_000, max: 20_000 }, invitedVendorIds: ["V-2", "V-1", "V-3"], status: "OPEN", expiresAt: "2027-01-05T00:00:00.000Z", designId: null } as unknown as QuoteRequest;
  await s.quoteRequests.save("QR-1", request, 0);
  for (const [id, contactName, email, deletedAt] of [["V-1", "Vik Rao", "vik@example.test"], ["V-2", "Mina", "mina@example.test"], ["V-3", "Gone", "gone@example.test", NOW]] as const) await s.vendors.save(id, { id, contactName, email, ...(deletedAt ? { deletedAt } : {}) } as unknown as Vendor, 0);
  await s.quotes.save("Q-1", { id: "Q-1", requestId: "QR-1", vendorId: "V-1", vendorName: "Rao Works", status: "SUBMITTED" } as unknown as Quote, 0);
  await s.vendorProjects.save("PRJ-1", { id: "PRJ-1", vendorId: "V-1", title: "Bathroom wall" } as unknown as Project, 0);
  for (const [id, requestedAt, customerEmail] of [["JOB-1", "2026-11-01", "old@example.test"], ["JOB-2", "2026-12-01", "asha@example.test"], ["JOB-3", "2026-12-20", null]] as const) await s.opsJobs.save(id, { id, requestedAt, customerId: "asha", customerName: "Asha Verma", customerEmail } as unknown as OpsJob, 0);
  const bus = new EventBus(new NoopPublisher());
  registerQuoteMessages(bus, { send: async (n) => { sent.push(n); } }, quoteSource({ requests: s.quoteRequests, quotes: s.quotes, vendors: s.vendors, projects: s.vendorProjects, jobs: s.opsJobs }, () => NOW), { customer: "https://site.test", partner: "https://partners.test", studio: null });
  return { s, sent, happen: (type: string, id: string) => bus.dispatch(newEvent(type, "partners", id, {})) };
}

test("a new lead: each vendor who was invited, by trade and city only", async () => {
  const { sent, happen } = await setUp();
  await happen("QuoteRequested", "QR-1");
  assert.deepEqual(sent.map((n) => n.to), ["mina@example.test", "vik@example.test"]);
  assert.match(sent[0]!.subject, /Waterproofing in Indore/);
  for (const n of sent) assert.doesNotMatch(n.subject + n.text, /Asha|Bathroom|Seal|20,?000|Vik.*Mina/);
});

test("a quote that came in: the customer, at the address of the latest booking; an accepted one: the vendor", async () => {
  const { sent, happen } = await setUp();
  await happen("VendorQuoteReceived", "Q-1");
  await happen("VendorQuoteAccepted", "PRJ-1");
  assert.deepEqual(sent.map((n) => [n.to, n.template]), [["asha@example.test", "quote-received"], ["vik@example.test", "vendor-quote-accepted"]]);
  assert.match(sent[0]!.text, /Rao Works[^]*https:\/\/site\.test\/account/);
});

test("what is no longer true is not sent", async () => {
  const { s, sent, happen } = await setUp();
  const r = (await s.quoteRequests.get("QR-1"))!, q = (await s.quotes.get("Q-1"))!;
  await s.quoteRequests.save("QR-1", { ...r.data, status: "CLOSED" }, r.version);
  await s.quotes.save("Q-1", { ...q.data, status: "WITHDRAWN" }, q.version);
  await happen("QuoteRequested", "QR-1");
  await happen("VendorQuoteReceived", "Q-1");
  await happen("VendorQuoteAccepted", "PRJ-404");
  assert.deepEqual(sent, []);
});

test("a customer who never booked is written to at the address they asked with, and vendors never see it", async () => {
  const { s, sent, happen } = await setUp();
  const r = (await s.quoteRequests.get("QR-1"))!;
  const mira = { ...r.data, customerId: "mira", customerEmail: "mira@example.test" };
  await s.quoteRequests.save("QR-1", mira, r.version);
  await happen("VendorQuoteReceived", "Q-1");
  assert.deepEqual(sent.map((n) => n.to), ["mira@example.test"]);
  assert.match(sent[0]!.text, /^Hello there,/);
  assert.doesNotMatch(JSON.stringify(leadView(mira)), /mira/);
});
