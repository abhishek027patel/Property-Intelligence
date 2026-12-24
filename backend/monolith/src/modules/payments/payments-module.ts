import { createHash, randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { OpsJob } from "../../domain/operations.ts";
import { amountDue, amountProblem, balance, matchesRecords } from "../../domain/payments.ts";
import { parse, requirePermission, actorCan, type Actor } from "../../http/middleware.ts";
import { conflict, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";
import { runJobAction } from "../operations/operations-module.ts";
import type { PaymentGateway } from "../../platform/integrations.ts";
import type { AuditLog } from "../../platform/audit.ts";
import express from "express";

/**
 * Payments and refunds (SSOT 140.4, 140.8): what was received or refunded, with the method and reference. The job's
 * payment status moves with it.
 *
 * The record is always saved first, under an id made from its reference, and the job second. Whatever fails in between,
 * the same request again finds the record and finishes the job, so money is never without a record or counted twice.
 */

export type PaymentRecord = {
  id: string;
  jobId: string;
  kind: "PAYMENT" | "REFUND";
  amountInr: number;
  method: "UPI" | "BANK_TRANSFER" | "CARD" | "CASH" | "GATEWAY";
  reference: string;
  note: string;
  recordedAt: string;
  recordedBy: string;
};

/** One record per payment: the provider's payment id, or kind, method and reference for a manual one. */
const recordId = (...parts: string[]) => `PAY-${createHash("sha256").update(parts.map((p) => p.trim().toLowerCase()).join("|")).digest("hex").slice(0, 32)}`;
const recordsOf = async (payments: AggregateStore<PaymentRecord>, jobId: string) => (await findEvery(payments, { jobId })).map((p) => p.data);

/** Best effort: a link that stays open is still safe, because a payment on it is recorded and refunded. */
export async function closePaymentLink(gateway: PaymentGateway | undefined, job: OpsJob): Promise<void> {
  if (!gateway || !job.paymentLink) return;
  try {
    await gateway.cancelPaymentLink(job.paymentLink.id);
  } catch (error) {
    console.error(JSON.stringify({ level: "warn", msg: "payment link not cancelled", jobId: job.id, error: String(error) }));
  }
}

const recordSchema = z.object({
  jobId: z.string().min(1).max(40),
  kind: z.enum(["PAYMENT", "REFUND"]),
  amountInr: z.number().int().positive().max(10_000_000),
  method: z.enum(["UPI", "BANK_TRANSFER", "CARD", "CASH", "GATEWAY"]),
  reference: z.string().trim().min(3).max(120),
  note: z.string().max(1000).default(""),
});

/** Most rows the payment screens get at once. */
const SHOWN = 500;

export function paymentsRouter(deps: { payments: AggregateStore<PaymentRecord>; jobs: AggregateStore<OpsJob>; gateway?: PaymentGateway }) {
  const router = Router();

  router.get("/v1/admin/payments", requirePermission("payments.record", "refunds.complete", "audit.view"), async (req, res) => {
    const jobId = typeof req.query.jobId === "string" ? req.query.jobId : null;
    const all = (jobId ? await deps.payments.find({ jobId }) : await deps.payments.search({ words: [], fields: [], newestBy: "recordedAt", limit: SHOWN })).map((p) => p.data);
    res.json(all.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)));
  });

  /**
   * Reconciliation view: what each job should have received and what is recorded against it. Every job is checked;
   * those that do not match come first, then the newest, at most 500 in all (X-Total-Count says how many there are).
   */
  router.get("/v1/admin/payments/reconciliation", requirePermission("payments.record", "audit.view"), async (_req, res) => {
    const [jobs, payments] = await Promise.all([findEvery(deps.jobs, {}), findEvery(deps.payments, {})]);
    const byJob = new Map<string, PaymentRecord[]>();
    for (const { data: p } of payments) byJob.set(p.jobId, [...(byJob.get(p.jobId) ?? []), p]);
    jobs.sort((a, b) => b.data.requestedAt.localeCompare(a.data.requestedAt));
    const rows = jobs.map(({ data: j }) => {
        const mine = byJob.get(j.id) ?? [];
        const b = balance(mine);
        return { jobId: j.id, priceInr: j.priceInr, payment: j.payment, receivedInr: b.receivedInr, refundedInr: b.refundedInr, records: mine.length, matches: matchesRecords(j, b), review: j.paymentReview?.reason ?? null };
      });
    res.setHeader("x-total-count", String(rows.length));
    res.json([...rows.filter((r) => !r.matches || r.review), ...rows.filter((r) => r.matches && !r.review)].slice(0, SHOWN));
  });

  router.post("/v1/admin/payments", async (req, res) => {
    const body = parse(recordSchema, req.body);
    const actor = res.locals.actor as Actor;
    const needed = body.kind === "PAYMENT" ? "payments.record" : "refunds.complete";
    if (!actorCan(actor, needed)) throw new ProblemError(403, "forbidden", "Not allowed for this role", `Needs ${needed}.`);
    const job = await deps.jobs.get(body.jobId);
    if (!job) throw notFound(`Job ${body.jobId}`);
    const action = body.kind === "PAYMENT" ? "MARK_PAID" : "MARK_REFUNDED";
    const id = recordId(body.jobId, body.kind, body.method, body.reference);
    const known = (await deps.payments.get(id))?.data ?? null;
    if (known && known.amountInr !== body.amountInr) throw conflict(`Reference ${known.reference} is already recorded for this job with a different amount.`);
    const others = (await recordsOf(deps.payments, body.jobId)).filter((r) => r.id !== id);
    const review = job.data.paymentReview ?? null;
    // Money that never fitted the booking goes back without changing whether the booking itself is paid.
    const returning = body.kind === "REFUND" && job.data.payment !== "REFUND_PENDING" && review !== null;
    if (!returning && job.data.payment !== (body.kind === "PAYMENT" ? "PENDING" : "REFUND_PENDING")) {
      throw conflict(known ? "This is already recorded." : body.kind === "PAYMENT" ? "Payment is not pending." : "No refund is pending.");
    }
    if (body.kind === "PAYMENT" && job.data.status === "CANCELLED") throw conflict("This booking is cancelled. Do not take payment for it.");
    if (amountDue(body.kind, job.data, balance(others)) === 0) throw conflict("The full amount is already recorded under another reference. Enter that reference again to finish it.");
    const problem = amountProblem(body.kind, body.amountInr, body.note ?? "", job.data, balance(others));
    if (problem) throw new ProblemError(422, "wrong-amount", "The amount is not right", problem);

    const record: PaymentRecord = known ?? { id, ...body, note: body.note ?? "", recordedAt: new Date().toISOString(), recordedBy: actor.name };
    if (!known) await deps.payments.save(id, record, 0);
    const updated = returning
      ? (await deps.jobs.save(body.jobId, { ...job.data, paymentReview: null, audit: [...job.data.audit, { at: record.recordedAt, actor: actor.id, action: `Extra payment returned: ${body.reference}` }] }, job.version)).data
      : await runJobAction(deps.jobs, body.jobId, { type: action }, actor, res.locals.correlationId, review ? { paymentReview: null } : {});
    if (body.kind === "PAYMENT") await closePaymentLink(deps.gateway, updated);
    auditDetail(res, {
      action: body.kind === "PAYMENT" ? "Payment recorded" : "Refund recorded",
      entityType: "job",
      entityId: body.jobId,
      before: { payment: job.data.payment },
      after: { payment: updated.payment, amountInr: body.amountInr, method: body.method, reference: body.reference },
    });
    res.status(201).json({ record, job: updated });
  });

  return router;
}

/**
 * Payment provider webhook. Mounted before authentication and JSON parsing: the provider's signature on the raw
 * body is the authentication. Answers 200 once the money is recorded and the job agrees with it. If a save fails it
 * answers with an error, so the provider sends the call again, and the next one finishes what is missing.
 */
export function paymentWebhookRouter(deps: { gateway: PaymentGateway; jobs: AggregateStore<OpsJob>; payments: AggregateStore<PaymentRecord>; audit: AuditLog }) {
  const router = Router();
  router.post(`/v1/payments/webhooks/${deps.gateway.provider}`, express.raw({ type: "*/*", limit: "1mb" }), async (req, res, next) => {
    try {
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!deps.gateway.verifyWebhook(raw, req.header("x-razorpay-signature"))) {
        res.status(401).type("application/problem+json").json({ type: "about:blank", title: "Invalid signature", status: 401 });
        return;
      }
      let body: unknown;
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {
        res.status(400).json({ status: "ignored", reason: "invalid json" });
        return;
      }
      const event = deps.gateway.parseWebhook(body);
      const log = (msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ level: "warn", msg, provider: deps.gateway.provider, ...extra }));
      if (!event) {
        res.json({ status: "ignored" });
        return;
      }
      const stored = await deps.jobs.get(event.jobId);
      if (!stored) {
        log("payment webhook for unknown job", { jobId: event.jobId, linkId: event.linkId });
        res.json({ status: "ignored" });
        return;
      }
      // The signature and our own reference say whose money this is; which of the job's links was paid does not matter.
      const system: Actor = { id: `${deps.gateway.provider}-webhook`, name: "Payment gateway", roles: [], system: true };
      const correlationId = (res.locals.correlationId as string | undefined) ?? null;
      const id = recordId(deps.gateway.provider, event.paymentId);
      const known = await deps.payments.get(id);
      const record: PaymentRecord = known?.data ?? {
        id, jobId: event.jobId, kind: "PAYMENT", amountInr: event.amountInr, method: "GATEWAY",
        reference: event.paymentId, note: `${deps.gateway.provider}${event.method ? ` · ${event.method}` : ""}`, recordedAt: new Date().toISOString(), recordedBy: system.name,
      };
      if (!known) await deps.payments.save(id, record, 0);

      const job = stored.data;
      const { netInr } = balance(await recordsOf(deps.payments, event.jobId));
      const audit = (action: string, after: OpsJob) => deps.audit.append({
        id: randomUUID(), at: new Date().toISOString(), actorId: system.id, actorName: system.name, action, entityType: "job", entityId: event.jobId,
        before: { payment: job.payment }, after: { payment: after.payment, amountInr: event.amountInr, reference: event.paymentId }, correlationId,
      });
      if (job.payment === "PENDING" && netInr >= job.priceInr) {
        const extra = netInr - job.priceInr;
        const review = extra > 0 && job.status !== "CANCELLED" ? { at: record.recordedAt, reason: "More was paid than the price.", amountInr: extra } : null;
        await audit("Payment received online", await runJobAction(deps.jobs, event.jobId, { type: "MARK_PAID" }, system, correlationId, { paymentReview: review }));
        res.json({ status: "recorded" });
        return;
      }
      // Money that does not settle the booking: too little, or paid again. Shown to staff until it is returned.
      const wrong = job.payment === "PENDING" ? { reason: "Less was paid than the price.", amountInr: netInr }
        : job.payment === "PAID" ? { reason: "The customer paid twice.", amountInr: netInr - job.priceInr }
        : job.payment === "REFUNDED" && !known ? { reason: "Paid again after the refund.", amountInr: event.amountInr + (job.paymentReview?.amountInr ?? 0) }
        : null; // a refund is already due and covers everything received
      if (!wrong || wrong.amountInr <= 0 || job.paymentReview?.amountInr === wrong.amountInr) {
        res.json({ status: "already-recorded" });
        return;
      }
      log("payment needs review", { jobId: event.jobId, reason: wrong.reason });
      const flagged = await deps.jobs.save(event.jobId, { ...job, paymentReview: { at: record.recordedAt, ...wrong }, audit: [...job.audit, { at: record.recordedAt, actor: system.id, action: `Payment to check: ${wrong.reason}` }] }, stored.version);
      await audit("Payment received that needs a check", flagged.data);
      res.json({ status: "needs-review" });
    } catch (error) {
      next(error);
    }
  });
  return router;
}
