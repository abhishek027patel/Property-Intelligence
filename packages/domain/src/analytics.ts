/**
 * Management analytics (SSOT 107, 140.5 W3): funnel, money, quality, disputes and AI usage. Pure functions over
 * records, so the staff app and the API compute the same numbers. Counts, not scores.
 */
import type { OpsJob } from "./operations.ts";
import type { SupportCase } from "./support.ts";

export type PaymentRow = { jobId: string; kind: "PAYMENT" | "REFUND"; amountInr: number; recordedAt: string };
export type AiCall = { feature: string; provider: string; model: string | null; inputTokens: number | null; outputTokens: number | null; latencyMs: number | null; status: string; at: string };
export type AiPrice = { provider: string; model: string; inputPerMillionInr: number; outputPerMillionInr: number };

const inRange = (iso: string, from: string | null, to: string | null) => (!from || iso >= from) && (!to || iso <= to);

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] ?? null) : Math.round((((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2) * 10) / 10;
}

export type Analytics = {
  funnel: { propertiesAdded: number; inspectionsRequested: number; paid: number; inspected: number; delivered: number; cancelled: number };
  money: { receivedInr: number; refundedInr: number; netInr: number; refunds: number };
  turnaroundHours: { median: number | null; jobs: number };
  quality: { findingsReviewed: number; changesRequested: number; returnedToInspector: number };
  disputes: { opened: number; open: number; byOutcome: Record<string, number> };
  byCity: { city: string; requested: number; delivered: number }[];
};

export function analytics(input: { propertiesCreatedAt: string[]; jobs: OpsJob[]; payments: PaymentRow[]; cases: SupportCase[]; from: string | null; to: string | null }): Analytics {
  const { from, to } = input;
  const jobs = input.jobs.filter((j) => inRange(j.requestedAt, from, to));
  const payments = input.payments.filter((p) => inRange(p.recordedAt, from, to));
  const disputes = input.cases.filter((c) => c.kind === "DISPUTE" && inRange(c.createdAt, from, to));
  const delivered = jobs.filter((j) => j.status === "DELIVERED");
  const hours = delivered
    .map((j) => {
      const end = j.audit.find((e) => e.action.toLowerCase().includes("deliver"))?.at;
      return end ? (Date.parse(end) - Date.parse(j.requestedAt)) / 3_600_000 : null;
    })
    .filter((h): h is number => h !== null && Number.isFinite(h) && h >= 0);
  const reviews = jobs.flatMap((j) => j.qa).filter((q) => q.decision !== "PENDING");
  const received = payments.filter((p) => p.kind === "PAYMENT").reduce((n, p) => n + p.amountInr, 0);
  const refunded = payments.filter((p) => p.kind === "REFUND").reduce((n, p) => n + p.amountInr, 0);
  const cities = new Map<string, { requested: number; delivered: number }>();
  for (const j of jobs) {
    const c = cities.get(j.city) ?? { requested: 0, delivered: 0 };
    c.requested += 1;
    if (j.status === "DELIVERED") c.delivered += 1;
    cities.set(j.city, c);
  }
  const byOutcome: Record<string, number> = {};
  for (const d of disputes) if (d.outcome) byOutcome[d.outcome.kind] = (byOutcome[d.outcome.kind] ?? 0) + 1;
  return {
    funnel: {
      propertiesAdded: input.propertiesCreatedAt.filter((at) => inRange(at, from, to)).length,
      inspectionsRequested: jobs.length,
      paid: jobs.filter((j) => j.payment === "PAID" || j.payment === "REFUND_PENDING" || j.payment === "REFUNDED").length,
      inspected: jobs.filter((j) => ["SUBMITTED", "QA_REVIEW", "APPROVED", "DELIVERED"].includes(j.status)).length,
      delivered: delivered.length,
      cancelled: jobs.filter((j) => j.status === "CANCELLED").length,
    },
    money: { receivedInr: received, refundedInr: refunded, netInr: received - refunded, refunds: payments.filter((p) => p.kind === "REFUND").length },
    turnaroundHours: { median: median(hours.map((h) => Math.round(h * 10) / 10)), jobs: hours.length },
    quality: {
      findingsReviewed: reviews.length,
      changesRequested: reviews.filter((q) => q.decision === "CHANGES_REQUESTED").length,
      returnedToInspector: jobs.filter((j) => j.audit.some((e) => e.action.toLowerCase().includes("returned to inspector"))).length,
    },
    disputes: { opened: disputes.length, open: disputes.filter((d) => d.status !== "RESOLVED" && d.status !== "CLOSED").length, byOutcome },
    byCity: [...cities.entries()].map(([city, v]) => ({ city, ...v })).sort((a, b) => b.requested - a.requested),
  };
}

export type AiUsageRow = { feature: string; provider: string; model: string; calls: number; ok: number; failed: number; inputTokens: number; outputTokens: number; medianLatencyMs: number | null; estimatedCostInr: number | null };

/** Per feature and model. Cost is an estimate from the prices set in Settings (null when no price is set). */
export function aiUsage(calls: AiCall[], prices: AiPrice[], from: string | null, to: string | null): { rows: AiUsageRow[]; totalEstimatedCostInr: number; unpricedCalls: number } {
  const groups = new Map<string, AiCall[]>();
  for (const c of calls.filter((c) => inRange(c.at, from, to))) {
    const key = `${c.feature}|${c.provider}|${c.model ?? "—"}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  let total = 0;
  let unpriced = 0;
  const rows = [...groups.entries()].map(([key, list]) => {
    const [feature = "", provider = "", model = ""] = key.split("|");
    const input = list.reduce((n, c) => n + (c.inputTokens ?? 0), 0);
    const output = list.reduce((n, c) => n + (c.outputTokens ?? 0), 0);
    const price = prices.find((p) => p.provider === provider && p.model === model);
    const cost = price ? Math.round(((input * price.inputPerMillionInr + output * price.outputPerMillionInr) / 1_000_000) * 100) / 100 : null;
    if (cost !== null) total += cost;
    else if (input + output > 0) unpriced += list.length;
    return {
      feature, provider, model, calls: list.length, ok: list.filter((c) => c.status === "ok").length, failed: list.filter((c) => c.status === "error").length,
      inputTokens: input, outputTokens: output, medianLatencyMs: median(list.map((c) => c.latencyMs).filter((x): x is number => x !== null)), estimatedCostInr: cost,
    };
  });
  const name = (r: AiUsageRow) => `${r.feature}|${r.provider}|${r.model}`;
  // Those used equally often by name, so that the order does not depend on how the calls were read.
  return { rows: rows.sort((a, b) => b.calls - a.calls || (name(a) < name(b) ? -1 : 1)), totalEstimatedCostInr: Math.round(total * 100) / 100, unpricedCalls: unpriced };
}
