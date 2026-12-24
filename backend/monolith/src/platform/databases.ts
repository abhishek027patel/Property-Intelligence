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
  /** Applies what is missing, in every area or the ones given. */
  migrate(areas?: readonly DatabaseArea[]): Promise<string[]>;
  /** Areas whose database does not answer within two seconds. */
  unavailable(): Promise<DatabaseArea[]>;
  close(): Promise<void>;
};

/** Every database's outbox. The relay works on `parts`, each by itself; the rest of the code sees one. */
export class MultiOutbox implements Outbox {
  readonly parts: Outbox[];
  constructor(outboxes: Outbox[]) {
    this.parts = outboxes;
  }
  async claim(): Promise<never> {
    throw new Error("Claim events from each outbox in `parts`");
  }
  async clearDelivered(olderThanDays: number) {
    await Promise.all(this.parts.map((o) => o.clearDelivered(olderThanDays)));
  }
  async markFailed(...args: Parameters<Outbox["markFailed"]>) {
    await Promise.all(this.parts.map((o) => o.markFailed(...args)));
  }
  async pending(limit: number): Promise<DomainEvent[]> {
    const all = (await Promise.all(this.parts.map((o) => o.pending(limit)))).flat();
    return all.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)).slice(0, limit);
  }
  async markDelivered(ids: string[]) {
    await Promise.all(this.parts.map((o) => o.markDelivered(ids)));
  }
}

/** Used now and then: these keep at most this many connections per copy of the API when they have their own database. */
const QUIET_AREAS: readonly DatabaseArea[] = ["passport", "documents", "privacy", "partners", "design", "catalog"];
const QUIET_POOL_MAX = 2;

/** Connections one copy of the API may open in total. Copies x this must stay under the server's max_connections. */
export function connectionsPerCopy(urls: DatabaseUrls, poolMax: number): number {
  const areas = new Map<string, DatabaseArea[]>();
  for (const area of DATABASE_AREAS) areas.set(urls[area], [...(areas.get(urls[area]) ?? []), area]);
  return [...areas.values()].reduce((sum, a) => sum + poolMaxFor(a, poolMax), 0);
}
const poolMaxFor = (areas: DatabaseArea[], poolMax: number) => (areas.every((a) => QUIET_AREAS.includes(a)) ? Math.min(QUIET_POOL_MAX, poolMax) : poolMax);

export function openDatabases(urls: DatabaseUrls, options: { poolMax?: number; statementTimeoutMs?: number } = {}): Databases {
  const areasAt = new Map<string, DatabaseArea[]>();
  for (const area of DATABASE_AREAS) areasAt.set(urls[area], [...(areasAt.get(urls[area]) ?? []), area]);
  const byUrl = new Map([...areasAt].map(([url, areas]) => [url, { pool: createPool(url, { ...options, poolMax: poolMaxFor(areas, options.poolMax ?? 5) }), areas }]));
  const poolOf = new Map<DatabaseArea, pg.Pool>();
  for (const { pool, areas } of byUrl.values()) for (const area of areas) poolOf.set(area, pool);
  const entries = [...byUrl.values()];
  return {
    pool: (area) => poolOf.get(area)!,
    outbox: new MultiOutbox(entries.map((e) => new PgOutbox(e.pool))),
    separate: entries.filter((e) => e.areas.length === 1).map((e) => e.areas[0]!),
    async migrate(wanted = DATABASE_AREAS) {
      const applied: string[] = [];
      for (const { pool, areas } of entries) for (const area of areas) if (wanted.includes(area)) applied.push(...(await migrate(pool, area)));
      return applied;
    },
    async unavailable() {
      const down = await Promise.all(entries.map(async ({ pool, areas }) => ((await answers(pool)) ? [] : areas)));
      return down.flat();
    },
    async close() {
      await Promise.all(entries.map((e) => e.pool.end()));
    },
  };
}

async function answers(pool: pg.Pool): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), 2_000); });
  try {
    return await Promise.race([pool.query("select 1").then(() => true, () => false), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Whether an error means "the database is not there right now" rather than "the request or schema is wrong". */
export function isUnreachable(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  return ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "EHOSTUNREACH", "57P01", "57P02", "57P03", "53300"].includes(e?.code ?? "") || /timeout exceeded when trying to connect|Connection terminated|not currently accepting connections/i.test(e?.message ?? "");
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
