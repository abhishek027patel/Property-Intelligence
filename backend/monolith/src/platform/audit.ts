import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { Pool } from "pg";
import type { Actor } from "../http/middleware.ts";
import { CHANGE_SAVED, trackChanges } from "./change-context.ts";
import type { EventBus } from "./events.ts";

/**
 * Platform audit log (SSOT 57, 140.6): every successful write — who, what, when, before/after.
 * Append-only: there is no update or delete. Modules add detail with `auditDetail(res, ...)`.
 */

export type AuditRecord = {
  id: string;
  at: string;
  actorId: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  correlationId: string | null;
};

export type AuditQuery = { actorId?: string; entityType?: string; entityId?: string; text?: string; from?: string; to?: string; limit?: number };

export interface AuditLog {
  /** Adds the entry; one with the same id stays as it is. */
  append(record: AuditRecord): Promise<void>;
  query(q: AuditQuery): Promise<AuditRecord[]>;
}

function matches(r: AuditRecord, q: AuditQuery): boolean {
  const text = q.text?.toLowerCase();
  return (
    (!q.actorId || r.actorId === q.actorId) &&
    (!q.entityType || r.entityType === q.entityType) &&
    (!q.entityId || r.entityId === q.entityId) &&
    (!q.from || r.at >= q.from) &&
    (!q.to || r.at <= q.to) &&
    (!text || `${r.action} ${r.entityId} ${r.actorName}`.toLowerCase().includes(text))
  );
}

export class MemoryAuditLog implements AuditLog {
  readonly records: AuditRecord[] = [];
  async append(record: AuditRecord) {
    if (!this.records.some((r) => r.id === record.id)) this.records.push(structuredClone(record));
  }
  async query(q: AuditQuery) {
    return this.records.filter((r) => matches(r, q)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, q.limit ?? 500);
  }
}

export class PgAuditLog implements AuditLog {
  private pool: Pool;
  constructor(pool: Pool) {
    this.pool = pool;
  }
  async append(r: AuditRecord) {
    await this.pool.query(
      "insert into platform.audit_log (id, at, actor_id, actor_name, action, entity_type, entity_id, before, after, correlation_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (id) do nothing",
      [r.id, r.at, r.actorId, r.actorName, r.action, r.entityType, r.entityId, JSON.stringify(r.before ?? null), JSON.stringify(r.after ?? null), r.correlationId],
    );
  }
  async query(q: AuditQuery) {
    const where: string[] = [];
    const args: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      args.push(value);
      where.push(sql.replace("?", `$${args.length}`));
    };
    if (q.actorId) add("actor_id = ?", q.actorId);
    if (q.entityType) add("entity_type = ?", q.entityType);
    if (q.entityId) add("entity_id = ?", q.entityId);
    if (q.from) add("at >= ?", q.from);
    if (q.to) add("at <= ?", q.to);
    if (q.text) add("(action || ' ' || entity_id || ' ' || actor_name) ilike ?", `%${q.text.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
    args.push(Math.min(q.limit ?? 500, 5000));
    const { rows } = await this.pool.query<{
      id: string; at: Date; actor_id: string; actor_name: string; action: string; entity_type: string; entity_id: string; before: unknown; after: unknown; correlation_id: string | null;
    }>(`select * from platform.audit_log ${where.length ? `where ${where.join(" and ")}` : ""} order by at desc limit $${args.length}`, args);
    return rows.map((r) => ({
      id: r.id, at: r.at.toISOString(), actorId: r.actor_id, actorName: r.actor_name, action: r.action,
      entityType: r.entity_type, entityId: r.entity_id, before: r.before, after: r.after, correlationId: r.correlation_id,
    }));
  }
}

type Detail = { action: string; entityType: string; entityId: string; before?: unknown; after?: unknown };

/** Describe the write this request made, for the audit log. */
export function auditDetail(res: Response, detail: Detail) {
  res.locals.audit = detail;
}

/**
 * Records that a member of staff looked at a customer's or vendor's papers. Written before anything is shown: without an
 * entry there is no answer.
 */
export async function auditRead(log: AuditLog, res: Response, detail: Omit<Detail, "before" | "after">): Promise<void> {
  const actor = res.locals.actor as Actor;
  await log.append({ id: randomUUID(), at: new Date().toISOString(), actorId: actor.id, actorName: actor.name, ...detail, before: null, after: null, correlationId: (res.locals.correlationId as string | undefined) ?? null });
}

/** Fills in what auditWrites could not write: a change was saved, but its entry is missing (change-context.ts). */
export function registerAuditCheck(bus: EventBus, log: AuditLog): void {
  bus.subscribe(CHANGE_SAVED, "audit", async (event) => {
    const { actorId, request } = event.payload as { actorId: string; request: string };
    await log.append({ id: event.eventId, at: event.occurredAt, actorId, actorName: actorId, action: `${request}: saved, but the details were not recorded`, entityType: "request", entityId: event.aggregateId, before: null, after: null, correlationId: event.correlationId });
  });
}

/** Records every successful POST/PUT/DELETE. Uses the module's detail when given, else the route. */
export function auditWrites(log: AuditLog) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
    const who = { actorId: (res.locals.actor as Actor | undefined)?.id ?? "anonymous", request: `${req.method} ${req.path}`, correlationId: (res.locals.correlationId as string | undefined) ?? null };
    trackChanges(who, (auditId) => {
      res.on("finish", () => {
        if (res.statusCode >= 400 || res.getHeader("idempotent-replay")) return;
        const actor = res.locals.actor as Actor | undefined;
        const d = res.locals.audit as Detail | undefined;
        const record: AuditRecord = {
          id: auditId,
          at: new Date().toISOString(),
          actorId: actor?.id ?? "anonymous",
          actorName: actor?.name ?? "anonymous",
          action: d?.action ?? `${req.method} ${req.path}`,
          entityType: d?.entityType ?? "request",
          entityId: d?.entityId ?? req.path,
          before: d?.before ?? null,
          after: d?.after ?? null,
          correlationId: (res.locals.correlationId as string | undefined) ?? null,
        };
        log.append(record).catch((error: unknown) => {
          console.error(JSON.stringify({ level: "error", msg: "audit append failed", correlationId: record.correlationId, error: String(error) }));
        });
      });
      next();
    });
  };
}

export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
