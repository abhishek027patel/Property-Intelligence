import { test } from "node:test";
import assert from "node:assert/strict";
import { notificationsFor } from "../src/modules/notifications/notifications-module.ts";
import { renderMessage } from "../src/modules/notifications/templates.ts";
import { EmailNotifier, MultiNotifier, WhatsAppCloudNotifier } from "../src/platform/notifiers.ts";
import type { OpsJob } from "../src/domain/operations.ts";

const job: OpsJob = {
  id: "JOB-7", propertyId: "PI-IND-2026-000007", propertyTitle: "2 BHK Apartment", city: "Indore", customerName: "Asha Verma", product: "Inspection + Report",
  priceInr: 14900, payment: "PAID", status: "DELIVERED", requestedAt: "2026-12-01T10:00:00Z", scheduledAt: "2026-12-03T04:30:00Z", inspectorId: "INS-01",
  customerNotes: "", internalNotes: "", qa: [], audit: [], customerEmail: "asha@example.test", customerPhone: "+919876543210", whatsappOptIn: false,
};

test("messages: plain wording, IST time, report link, no certification claims", () => {
  const scheduled = renderMessage("inspection-scheduled", { jobId: "JOB-7", propertyTitle: "2 BHK", city: "Indore", customerName: "Asha Verma", scheduledAt: "2026-12-03T04:30:00Z", reportUrl: "r", accountUrl: "a" });
  assert.match(scheduled.text, /Hello Asha,/);
  assert.match(scheduled.text, /10:00 am IST/i);
  const ready = renderMessage("report-ready", { jobId: "JOB-7", propertyTitle: "2 BHK", city: "Indore", customerName: "Asha", scheduledAt: null, reportUrl: "https://pi.test/r", accountUrl: "a" });
  assert.match(ready.text, /https:\/\/pi\.test\/r/);
  assert.match(ready.text, /not a certificate/);
  assert.deepEqual(ready.whatsappParams, ["2 BHK, Indore", "https://pi.test/r"]);
});

test("WhatsApp only with opt-in; email when we have an address; nothing for sample jobs", () => {
  assert.deepEqual(notificationsFor(job, "report-ready", "https://pi.test").map((n) => n.channel), ["email"]);
  assert.deepEqual(notificationsFor({ ...job, whatsappOptIn: true }, "report-ready", "https://pi.test").map((n) => [n.channel, n.to]), [["email", "asha@example.test"], ["whatsapp", "+919876543210"]]);
  assert.deepEqual(notificationsFor({ ...job, customerEmail: null, customerPhone: null }, "report-ready", "x"), []);
  assert.match(notificationsFor(job, "report-ready", "https://pi.test")[0]?.text ?? "", /https:\/\/pi\.test\/properties\/PI-IND-2026-000007\/report/);
});

function recorder(status = 200) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const f: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    return new Response("{}", { status });
  };
  return { f, calls };
}

test("email providers and WhatsApp Cloud request shapes", async () => {
  const [email, wa] = notificationsFor({ ...job, whatsappOptIn: true }, "report-ready", "https://pi.test");
  for (const [provider, url] of [["resend", "https://api.resend.com/emails"], ["sendgrid", "https://api.sendgrid.com/v3/mail/send"], ["postmark", "https://api.postmarkapp.com/email"]] as const) {
    const r = recorder();
    await new EmailNotifier(provider, { apiKey: "k", from: "reports@pi.test", fetch: r.f }).send(email!);
    assert.equal(r.calls[0]?.url, url);
  }
  const r = recorder();
  await new WhatsAppCloudNotifier({ token: "t", phoneNumberId: "123", fetch: r.f }).send(wa!);
  assert.match(r.calls[0]?.url ?? "", /graph\.facebook\.com\/v[\d.]+\/123\/messages$/);
  assert.equal(r.calls[0]?.body.to, "919876543210");
  assert.equal((r.calls[0]?.body.template as { name: string }).name, "pi_report_ready");
});

test("one failing channel does not stop the others", async () => {
  const ok = recorder();
  const bad = recorder(500);
  const multi = new MultiNotifier([new EmailNotifier("resend", { apiKey: "k", from: "f", fetch: bad.f }), new WhatsAppCloudNotifier({ token: "t", phoneNumberId: "1", fetch: ok.f })]);
  const [, wa] = notificationsFor({ ...job, whatsappOptIn: true }, "report-ready", "x");
  await multi.send(wa!);
  assert.equal(ok.calls.length, 1);
});
