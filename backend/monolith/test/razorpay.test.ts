import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { RazorpayGateway } from "../src/platform/razorpay.ts";

test("creates a payment link in paise with our job as reference and basic auth", async () => {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fake: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    return new Response(JSON.stringify({ id: "plink_1", short_url: "https://rzp.io/i/abc", expire_by: 1_900_000_000 }), { status: 200 });
  };
  const gw = new RazorpayGateway({ keyId: "rzp_test_k", keySecret: "s", webhookSecret: "w", fetch: fake });
  const link = await gw.createPaymentLink({ jobId: "JOB-1", amountInr: 14900, description: "Inspection", customer: { name: "Buyer", email: "b@example.test" }, callbackUrl: "http://localhost:3000/account" });
  assert.deepEqual(link.url, "https://rzp.io/i/abc");
  assert.equal(calls[0]?.url, "https://api.razorpay.com/v1/payment_links");
  assert.equal(calls[0]?.headers.authorization, `Basic ${Buffer.from("rzp_test_k:s").toString("base64")}`);
  assert.equal(calls[0]?.body.amount, 1_490_000);
  await gw.createPaymentLink({ jobId: "JOB-1", amountInr: 14900, description: "Inspection", customer: { name: "Buyer", email: null }, callbackUrl: "http://localhost:3000/account" });
  const [one, two] = calls.map((c) => String(c.body.reference_id));
  assert.match(one!, /^JOB-1\.[0-9a-f]{12}$/);
  assert.notEqual(one, two, "Razorpay refuses a reference it has seen, also after its link ran out");
  assert.equal(calls[0]?.body.currency, "INR");
});

test("webhook signature is HMAC-SHA256 of the raw body; paid events are parsed", () => {
  const gw = new RazorpayGateway({ keyId: "k", keySecret: "s", webhookSecret: "whsec" });
  const body = Buffer.from(JSON.stringify({ event: "payment_link.paid", payload: { payment_link: { entity: { id: "plink_1", reference_id: "JOB-1", amount_paid: 1_490_000 } }, payment: { entity: { id: "pay_9", method: "upi" } } } }));
  const sig = createHmac("sha256", "whsec").update(body).digest("hex");
  assert.ok(gw.verifyWebhook(body, sig));
  assert.ok(!gw.verifyWebhook(body, sig.replace(/.$/, "0")));
  assert.ok(!gw.verifyWebhook(body, undefined));
  assert.deepEqual(gw.parseWebhook(JSON.parse(body.toString())), { kind: "PAID", linkId: "plink_1", jobId: "JOB-1", amountInr: 14900, paymentId: "pay_9", method: "upi" });
  const second = JSON.parse(body.toString().replace('"JOB-1"', '"JOB-1.0a1b2c3d4e5f"')) as unknown;
  assert.equal(gw.parseWebhook(second)?.jobId, "JOB-1", "the booking, whichever of its links was paid");
  assert.equal(gw.parseWebhook({ event: "payment_link.expired" }), null);
});

test("provider errors do not leak keys", async () => {
  const gw = new RazorpayGateway({ keyId: "k", keySecret: "very-secret", webhookSecret: "w", fetch: async () => new Response("{}", { status: 401 }) });
  await assert.rejects(gw.createPaymentLink({ jobId: "J", amountInr: 1, description: "d", customer: { name: "n", email: null }, callbackUrl: "u" }), (e: Error) => /API keys/.test(e.message) && !e.message.includes("very-secret"));
});
