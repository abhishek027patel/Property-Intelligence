import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { OpsJob } from "../../domain/operations.ts";
import { parse, requirePermission, actorCan, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import type { AggregateStore } from "../../platform/store.ts";
import { runJobAction } from "../operations/operations-module.ts";
import type { PaymentGateway } from "../../platform/integrations.ts";
import type { AuditLog } from "../../platform/audit.ts";
import express from "express";

/**
 * Payments and refunds (SSOT 140.4, 140.8). Manual records until a payment gateway is chosen: staff record
 * what was received or refunded, with the method and reference, and the job's payment status moves with it.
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

const recordSchema = z.object({
  jobId: z.string().min(1).max(40),
  kind: z.enum(["PAYMENT", "REFUND"]),
  amountInr: z.number().int().positive().max(10_000_000),
  method: z.enum(["UPI", "BANK_TRANSFER", "CARD", "CASH", "GATEWAY"]),
  reference: z.string().trim().min(3).max(120),
  note: z.string().max(1000).default(""),
});

export function paymentsRouter(deps: { payments: AggregateStore<PaymentRecord>; jobs: AggregateStore<OpsJob> }) {
  const router = Router();

  router.get("/v1/admin/payments", requirePermission("payments.record", "refunds.complete", "audit.view"), async (req, res) => {
    const jobId = typeof req.query.jobId === "string" ? req.query.jobId : null;
    const all = (jobId ? await deps.payments.find({ jobId }) : await deps.payments.list()).map((p) => p.data);
    res.json(all.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)));
  });

  /** Reconciliation view: what each job should have received and what is recorded against it. */
  router.get("/v1/admin/payments/reconciliation", requirePermission("payments.record", "audit.view"), async (_req, res) => {
    const [jobs, payments] = await Promise.all([deps.jobs.list(), deps.payments.list()]);
    res.json(
      jobs.map(({ data: j }) => {
        const mine = payments.map((p) => p.data).filter((p) => p.jobId === j.id);
        const received = mine.filter((p) => p.kind === "PAYMENT").reduce((n, p) => n + p.amountInr, 0);
        const refunded = mine.filter((p) => p.kind === "REFUND").reduce((n, p) => n + p.amountInr, 0);
        return { jobId: j.id, priceInr: j.priceInr, payment: j.payment, receivedInr: received, refundedInr: refunded, records: mine.length, matches: j.payment === "PAID" ? received >= j.priceInr : true };
      }),
    );
  });

  router.post("/v1/admin/payments", async (req, res) => {
    const body = parse(recordSchema, req.body);
    const actor = res.locals.actor as Actor;
    const needed = body.kind === "PAYMENT" ? "payments.record" : "refunds.complete";
    if (!actorCan(actor, needed)) throw new ProblemError(403, "forbidden", "Not allowed for this role", `Needs ${needed}.`);
    const job = await deps.jobs.get(body.jobId);
    if (!job) throw notFound(`Job ${body.jobId}`);
    if (body.amountInr > job.data.priceInr) throw new ProblemError(422, "amount-too-high", "Amount is more than the job price", `The job price is ₹${job.data.priceInr}.`);
    const before = { payment: job.data.payment };
    const updated = await runJobAction(deps.jobs, body.jobId, { type: body.kind === "PAYMENT" ? "MARK_PAID" : "MARK_REFUNDED" }, actor, res.locals.correlationId);
    const record: PaymentRecord = { id: randomUUID(), ...body, note: body.note ?? "", recordedAt: new Date().toISOString(), recordedBy: actor.name };
    await deps.payments.save(record.id, record, 0);
    auditDetail(res, {
      action: body.kind === "PAYMENT" ? "Payment recorded" : "Refund recorded",
      entityType: "job",
      entityId: body.jobId,
      before,
      after: { payment: updated.payment, amountInr: body.amountInr, method: body.method, reference: body.reference },
    });
    res.status(201).json({ record, job: updated });
  });

  return router;
}

/**
 * Payment provider webhook. Mounted before authentication and JSON parsing: the provider's signature on the raw
 * body is the authentication. Always answers 200 to a correctly signed call so the provider stops retrying;
 * anything unexpected is logged and left for operations.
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
      if (!stored || stored.data.paymentLink?.id !== event.linkId) {
        log("payment webhook for unknown job or link", { jobId: event.jobId, linkId: event.linkId });
        res.json({ status: "ignored" });
        return;
      }
      if (stored.data.payment !== "PENDING") {
        res.json({ status: "already-recorded" });
        return;
      }
      if (event.amountInr < stored.data.priceInr) {
        log("payment webhook amount lower than price", { jobId: event.jobId, amountInr: event.amountInr, priceInr: stored.data.priceInr });
        res.json({ status: "needs-review" });
        return;
      }
      const system: Actor = { id: `${deps.gateway.provider}-webhook`, name: "Payment gateway", roles: [], system: true };
      const job = await runJobAction(deps.jobs, event.jobId, { type: "MARK_PAID" }, system, (res.locals.correlationId as string | undefined) ?? null);
      const record: PaymentRecord = {
        id: randomUUID(), jobId: event.jobId, kind: "PAYMENT", amountInr: event.amountInr, method: "GATEWAY",
        reference: event.paymentId, note: `${deps.gateway.provider}${event.method ? ` · ${event.method}` : ""}`, recordedAt: new Date().toISOString(), recordedBy: system.name,
      };
      await deps.payments.save(record.id, record, 0);
      await deps.audit.append({
        id: randomUUID(), at: record.recordedAt, actorId: system.id, actorName: system.name, action: "Payment received online", entityType: "job", entityId: event.jobId,
        before: { payment: "PENDING" }, after: { payment: job.payment, amountInr: event.amountInr, reference: event.paymentId }, correlationId: (res.locals.correlationId as string | undefined) ?? null,
      });
      res.json({ status: "recorded" });
    } catch (error) {
      next(error);
    }
  });
  return router;
}
