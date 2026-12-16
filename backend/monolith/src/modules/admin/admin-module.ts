import { Router } from "express";
import { permissionsFor } from "../../domain/access.ts";
import type { InspectorProfile } from "../../domain/inspectors.ts";
import { dashboardMetrics } from "../../domain/metrics.ts";
import type { OpsJob } from "../../domain/operations.ts";
import { requirePermission, type Actor } from "../../http/middleware.ts";
import { auditDetail, csvCell, type AuditLog, type AuditQuery } from "../../platform/audit.ts";
import type { AggregateStore } from "../../platform/store.ts";

/** Staff API (SSOT 140.8): who am I, dashboard metrics, and the audit log. */

function auditQuery(q: Record<string, unknown>): AuditQuery {
  const s = (k: string) => (typeof q[k] === "string" && (q[k] as string).length <= 200 ? (q[k] as string) : undefined);
  const limit = Number(s("limit") ?? 500);
  return { actorId: s("actorId"), entityType: s("entityType"), entityId: s("entityId"), text: s("q"), from: s("from"), to: s("to"), limit: Number.isFinite(limit) ? Math.min(Math.max(1, limit), 5000) : 500 };
}

export function adminRouter(deps: { jobs: AggregateStore<OpsJob>; inspectors: AggregateStore<InspectorProfile>; audit: AuditLog }) {
  const router = Router();

  router.get("/v1/me", (_req, res) => {
    const actor = res.locals.actor as Actor;
    res.json({ id: actor.id, name: actor.name, roles: actor.roles, permissions: permissionsFor(actor.roles) });
  });

  /**
   * The operations dashboard. Live jobs are read (up to 1,000 per status), finished ones only where the dashboard
   * lists them (payments, refunds) plus a sample of 200 delivered jobs for turnaround (job ids are random, so the
   * sample is unbiased). Every total per status is an exact count. The result is the same for every staff member,
   * so it is computed at most every 15 seconds per API copy.
   */
  let cached: { at: number; body: unknown } | null = null;
  router.get("/v1/admin/metrics", requirePermission("jobs.view"), async (_req, res) => {
    if (cached && Date.now() - cached.at < 15_000) {
      res.json(cached.body);
      return;
    }
    const statuses = ["REQUESTED", "SCHEDULED", "IN_PROGRESS", "SUBMITTED", "QA_REVIEW", "APPROVED", "DELIVERED", "CANCELLED"] as const;
    const live = statuses.slice(0, 6);
    const [groups, inspectors, counts] = await Promise.all([
      Promise.all([
        ...live.map((status) => deps.jobs.find({ status })),
        deps.jobs.find({ status: "DELIVERED" }, { limit: 200 }),
        deps.jobs.find({ status: "DELIVERED", payment: "PENDING" }),
        deps.jobs.find({ payment: "REFUND_PENDING" }),
      ]),
      deps.inspectors.find({}),
      Promise.all(statuses.map((status) => deps.jobs.count({ status }))),
    ]);
    const jobs = [...new Map(groups.flat().map((j) => [j.id, j.data])).values()];
    const metrics = dashboardMetrics(jobs, inspectors.map((i) => i.id));
    const byStatus = Object.fromEntries(statuses.map((status, n) => [status, counts[n]!])) as typeof metrics.byStatus;
    const body = { ...metrics, byStatus, openJobs: live.reduce((n, status) => n + byStatus[status], 0) };
    cached = { at: Date.now(), body };
    res.json(body);
  });

  router.get("/v1/admin/audit", requirePermission("audit.view"), async (req, res) => {
    res.json(await deps.audit.query(auditQuery(req.query)));
  });

  /** CSV export. Exports are themselves audited (SSOT 140.6). POST so the audit middleware records it. */
  router.post("/v1/admin/audit/export", requirePermission("audit.export"), async (req, res) => {
    const query = auditQuery((req.body ?? {}) as Record<string, unknown>);
    const rows = await deps.audit.query(query);
    const lines = [["Time", "Actor", "Action", "Entity", "Entity id", "Correlation id"], ...rows.map((r) => [r.at, r.actorName, r.action, r.entityType, r.entityId, r.correlationId ?? ""])];
    auditDetail(res, { action: `Audit log exported (${rows.length} rows)`, entityType: "audit", entityId: "export", after: query });
    res.type("text/csv; charset=utf-8").setHeader("content-disposition", 'attachment; filename="audit-log.csv"');
    res.send(`${lines.map((l) => l.map(csvCell).join(",")).join("\r\n")}\r\n`);
  });

  return router;
}
