import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ProblemError } from "../http/problem.ts";
import type { PaymentGateway, PaymentLink, PaymentWebhookEvent } from "./integrations.ts";

/**
 * Razorpay Payment Links (India: UPI, cards, net banking, wallets). Plain HTTPS, no SDK.
 * - Create: POST /v1/payment_links (amount in paise, reference_id = our job id and a part that makes it unique, callback to the customer site).
 * - Cancel: POST /v1/payment_links/{id}/cancel. A payment that still arrives is handled by the webhook.
 * - Confirm: webhook `payment_link.paid`, signed with HMAC-SHA256 of the raw body (X-Razorpay-Signature).
 * Keys come only from environment variables; errors never include them.
 */
export class RazorpayGateway implements PaymentGateway {
  readonly provider = "razorpay";
  private readonly o: { keyId: string; keySecret: string; webhookSecret: string; baseUrl: string; fetch: typeof fetch };

  constructor(options: { keyId: string; keySecret: string; webhookSecret: string; baseUrl?: string; fetch?: typeof fetch }) {
    this.o = { ...options, baseUrl: (options.baseUrl ?? "https://api.razorpay.com").replace(/\/$/, ""), fetch: options.fetch ?? fetch };
  }

  async createPaymentLink(input: { jobId: string; amountInr: number; description: string; customer: { name: string; email: string | null }; callbackUrl: string }): Promise<PaymentLink> {
    let res: Response;
    try {
      res = await this.o.fetch(`${this.o.baseUrl}/v1/payment_links`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from(`${this.o.keyId}:${this.o.keySecret}`).toString("base64")}` },
        body: JSON.stringify({
          amount: Math.round(input.amountInr * 100),
          currency: "INR",
          accept_partial: false,
          // Razorpay takes each reference once, and a booking may need a second link when the first ran out.
          reference_id: `${input.jobId}.${randomBytes(6).toString("hex")}`,
          description: input.description.slice(0, 2048),
          customer: { name: input.customer.name.slice(0, 100), ...(input.customer.email ? { email: input.customer.email } : {}) },
          notify: { sms: false, email: false },
          reminder_enable: false,
          expire_by: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
          callback_url: input.callbackUrl,
          callback_method: "get",
        }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new ProblemError(504, "payment-provider-unreachable", "Payment provider did not respond");
    }
    if (!res.ok) {
      throw new ProblemError(502, "payment-provider-error", "Payment provider error", res.status === 401 ? "The payment provider rejected the API keys." : `The payment provider returned ${res.status}.`);
    }
    const data = (await res.json()) as { id?: string; short_url?: string; expire_by?: number };
    if (!data.id || !data.short_url) throw new ProblemError(502, "payment-provider-error", "Payment provider error", "Unexpected response.");
    return { id: data.id, url: data.short_url, expiresAt: data.expire_by ? new Date(data.expire_by * 1000).toISOString() : null };
  }

  async cancelPaymentLink(linkId: string): Promise<void> {
    const res = await this.o.fetch(`${this.o.baseUrl}/v1/payment_links/${encodeURIComponent(linkId)}/cancel`, {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${this.o.keyId}:${this.o.keySecret}`).toString("base64")}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new ProblemError(502, "payment-provider-error", "Payment provider error", `The payment link could not be cancelled (${res.status}).`);
  }

  verifyWebhook(rawBody: Buffer, signature: string | undefined): boolean {
    if (!signature) return false;
    const expected = Buffer.from(createHmac("sha256", this.o.webhookSecret).update(rawBody).digest("hex"));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  parseWebhook(body: unknown): PaymentWebhookEvent | null {
    const b = body as {
      event?: string;
      payload?: { payment_link?: { entity?: { id?: string; reference_id?: string; amount_paid?: number } }; payment?: { entity?: { id?: string; method?: string } } };
    };
    if (b.event !== "payment_link.paid") return null;
    const link = b.payload?.payment_link?.entity;
    if (!link?.id || !link.reference_id) return null;
    return { kind: "PAID", linkId: link.id, jobId: link.reference_id.split(".")[0]!, amountInr: Math.round((link.amount_paid ?? 0) / 100), paymentId: b.payload?.payment?.entity?.id ?? link.id, method: b.payload?.payment?.entity?.method ?? null };
  }
}
