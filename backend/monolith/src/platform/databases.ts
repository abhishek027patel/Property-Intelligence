import type pg from "pg";
import { createPool, migrate } from "./db.ts";
import { PgOutbox, type Outbox } from "./store.ts";
import type { DomainEvent } from "./events.ts";

/**
 * One PostgreSQL database per business area (ADR-005, SSOT 51), each with its own connection settings and, in
 * production, its own login: a module's records can only be reached through its area's pool. At MVP the databases
 * may share one server; moving one to its own server is a change of its URL.
 *
 * Settings: DATABASE_URL_<AREA> (e.g. DATABASE_URL_PROPERTY). Any area without one uses DATABASE_URL, which keeps
 * development and tests on a single database. Production refuses that unless ALLOW_SHARED_DATABASE=true.
 */
export const DATABASE_AREAS = ["platform", "property", "passport", "inspection", "operations", "reports", "evidence", "documents", "privacy", "partners", "design", "catalog"] as const;
export type DatabaseArea = (typeof DATABASE_AREAS)[number];

export type DatabaseUrls = Record<DatabaseArea, string>;

export const envName = (area: DatabaseArea) => `DATABASE_URL_${area.toUpperCase()}`;

/** The pools, one per distinct database, and which pool each area uses. */
export type Databases = {
  pool(area: DatabaseArea): pg.Pool;
  /** Every database's outbox as one: events from all areas are relayed together. */
  outbox: Outbox;
  /** Areas that have their own database (not sharing a URL with another area). */
  separate: DatabaseArea[];
  migrate(): Promise<string[]>;
  ping(): Promise<void>;
  close(): Promise<void>;
};

/** Reads the outbox of every database; event ids are unique, so delivered marks go to every database. */
export class MultiOutbox implements Outbox {
  private outboxes: Outbox[];
  constructor(outboxes: Outbox[]) {
    this.outboxes = outboxes;
  }
  async pending(limit: number): Promise<DomainEvent[]> {
    const all = (await Promise.all(this.outboxes.map((o) => o.pending(limit)))).flat();
    return all.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)).slice(0, limit);
  }
  async markDelivered(ids: string[]) {
    await Promise.all(this.outboxes.map((o) => o.markDelivered(ids)));
  }
}

export function openDatabases(urls: DatabaseUrls, options: { poolMax?: number; statementTimeoutMs?: number } = {}): Databases {
  const byUrl = new Map<string, { pool: pg.Pool; areas: DatabaseArea[] }>();
  for (const area of DATABASE_AREAS) {
    const url = urls[area];
    const entry = byUrl.get(url);
    if (entry) entry.areas.push(area);
    else byUrl.set(url, { pool: createPool(url, options), areas: [area] });
  }
  const poolOf = new Map<DatabaseArea, pg.Pool>();
  for (const { pool, areas } of byUrl.values()) for (const area of areas) poolOf.set(area, pool);
  const entries = [...byUrl.values()];
  return {
    pool: (area) => poolOf.get(area)!,
    outbox: new MultiOutbox(entries.map((e) => new PgOutbox(e.pool))),
    separate: entries.filter((e) => e.areas.length === 1).map((e) => e.areas[0]!),
    async migrate() {
      const applied: string[] = [];
      for (const { pool, areas } of entries) for (const area of areas) applied.push(...(await migrate(pool, area)));
      return applied;
    },
    async ping() {
      await Promise.all(entries.map((e) => e.pool.query("select 1")));
    },
    async close() {
      await Promise.all(entries.map((e) => e.pool.end()));
    },
  };
}

/** Per-area URLs from the environment, falling back to DATABASE_URL. */
export function databaseUrls(env: (name: string) => string | null, fallback: string | null): { urls: DatabaseUrls | null; missing: DatabaseArea[]; shared: DatabaseArea[] } {
  const missing: DatabaseArea[] = [];
  const shared: DatabaseArea[] = [];
  const urls = {} as DatabaseUrls;
  for (const area of DATABASE_AREAS) {
    const own = env(envName(area));
    if (own) urls[area] = own;
    else if (fallback) {
      urls[area] = fallback;
      shared.push(area);
    } else missing.push(area);
  }
  return { urls: missing.length ? null : urls, missing, shared };
}
