import type { Pool, PoolClient } from "pg";
import type { DomainEvent } from "./events.ts";
import { conflict } from "../http/problem.ts";

/**
 * Aggregate storage with a transactional outbox (SSOT 50, A.30): saving an aggregate and recording its
 * events happen in one transaction, so an event is never lost and never published without the change.
 */

export type Stored<T> = { id: string; version: number; data: T };

/**
 * Equality on fields of the stored document: { customerId: "c-1", status: "OPEN" }, or nested: { offer: { id: "o-1" } }.
 * A top-level null means "missing or null"; an array means "the field is an array holding all of these" ({ invitedVendorIds: ["V-1"] }).
 */
export type Match = { [field: string]: string | number | boolean | null | readonly (string | number)[] | Match };

function matches(data: unknown, match: Match, top: boolean): boolean {
  if (typeof data !== "object" || data === null) return false;
  const record = data as Record<string, unknown>;
  return Object.entries(match).every(([k, v]) => {
    if (Array.isArray(v)) return Array.isArray(record[k]) && v.every((x) => (record[k] as unknown[]).includes(x));
    if (v !== null && typeof v === "object") return matches(record[k], v as Match, false);
    if (v === null) return top ? record[k] === undefined || record[k] === null : record[k] === null;
    return record[k] === v;
  });
}

/** One page of rows in id order; `after` is the last id of the previous page (keyset pagination). */
export type PageOptions = {
  limit?: number;
  after?: string | null;
  /** Only rows whose ISO time in `field` is at or after `at` (UTC, as the platform writes times). */
  since?: { field: string; at: string };
};

export const MAX_PAGE = 1000;

export interface AggregateStore<T> {
  get(id: string): Promise<Stored<T> | null>;
  /** Every row. Only for rare, bounded jobs (merges, exports); request paths use find or page. */
  list(): Promise<Stored<T>[]>;
  /** Rows whose fields equal `match`, in id order, at most `limit` (default and cap MAX_PAGE). Indexed in PostgreSQL. */
  find(match: Match, options?: PageOptions): Promise<Stored<T>[]>;
  /** Rows whose text field equals `value`, ignoring case (e.g. a property's source address). */
  findText(field: string, value: string, options?: PageOptions): Promise<Stored<T>[]>;
  /** How many rows match (no cap). */
  count(match: Match): Promise<number>;
  /** Insert (expectedVersion = 0) or update (expectedVersion = current) with events. Throws 409 on a stale version. */
  save(id: string, data: T, expectedVersion: number, events?: DomainEvent[]): Promise<Stored<T>>;
}

export type ClaimedEvent = { event: DomainEvent; /** This try included. */ attempts: number; handled: string[] };

export interface Outbox {
  /** Undelivered events, oldest first (looking only). */
  pending(limit: number): Promise<DomainEvent[]>;
  /** Takes the oldest events that are due; no other copy of the API gets them until the lease ends. */
  claim(limit: number, leaseSeconds: number): Promise<ClaimedEvent[]>;
  markDelivered(eventIds: string[]): Promise<void>;
  /** Try again later, or never again by itself (`retryInSeconds: null`). */
  markFailed(eventId: string, failure: { error: string; handled: string[]; retryInSeconds: number | null }): Promise<void>;
  /** The outboxes behind this one, when it joins several databases. */
  parts?: Outbox[];
}

/* ---------------- In-memory (default for development and tests) ---------------- */

export class MemoryOutbox implements Outbox {
  readonly events: { event: DomainEvent; delivered: boolean; claimedUntil: number; attempts: number; handled: string[]; failed: boolean }[] = [];
  add(events: DomainEvent[]) {
    for (const event of events) this.events.push({ event, delivered: false, claimedUntil: 0, attempts: 0, handled: [], failed: false });
  }
  async pending(limit: number) {
    return this.events.filter((e) => !e.delivered).slice(0, limit).map((e) => e.event);
  }
  async claim(limit: number, leaseSeconds: number) {
    const due = this.events.filter((e) => !e.delivered && !e.failed && e.claimedUntil <= Date.now()).slice(0, limit);
    for (const e of due) {
      e.claimedUntil = Date.now() + leaseSeconds * 1000;
      e.attempts++;
    }
    return due.map(({ event, attempts, handled }) => ({ event, attempts, handled }));
  }
  async markFailed(id: string, failure: { handled: string[]; retryInSeconds: number | null }) {
    for (const e of this.events) {
      if (e.event.eventId !== id) continue;
      e.handled = failure.handled;
      e.failed = failure.retryInSeconds === null;
      e.claimedUntil = Date.now() + (failure.retryInSeconds ?? 0) * 1000;
    }
  }
  async markDelivered(ids: string[]) {
    for (const e of this.events) if (ids.includes(e.event.eventId)) e.delivered = true;
  }
}

export class MemoryStore<T> implements AggregateStore<T> {
  private rows = new Map<string, Stored<T>>();
  private outbox: MemoryOutbox;

  constructor(outbox: MemoryOutbox) {
    this.outbox = outbox;
  }

  async get(id: string) {
    const row = this.rows.get(id);
    return row ? structuredClone(row) : null;
  }

  async list() {
    return [...this.rows.values()].map((r) => structuredClone(r));
  }

  private page(test: (data: Record<string, unknown>) => boolean, options: PageOptions) {
    const limit = pageLimit(options.limit);
    return [...this.rows.values()]
      .filter((r) => (!options.after || r.id > options.after) && (!options.since || String((r.data as Record<string, unknown>)[options.since.field] ?? "") >= options.since.at) && test(r.data as Record<string, unknown>))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, limit)
      .map((r) => structuredClone(r));
  }

  async find(match: Match, options: PageOptions = {}) {
    return this.page((data) => matches(data, match, true), options);
  }

  async count(match: Match) {
    return [...this.rows.values()].filter((r) => matches(r.data, match, true)).length;
  }

  async findText(field: string, value: string, options: PageOptions = {}) {
    const wanted = value.toLowerCase();
    return this.page((data) => typeof data[field] === "string" && (data[field] as string).toLowerCase() === wanted, options);
  }

  async save(id: string, data: T, expectedVersion: number, events: DomainEvent[] = []) {
    const current = this.rows.get(id);
    if ((current?.version ?? 0) !== expectedVersion) throw conflict("This record was changed by someone else. Reload and try again.");
    const row = { id, version: expectedVersion + 1, data: structuredClone(data) };
    this.rows.set(id, row);
    this.outbox.add(events);
    return structuredClone(row);
  }
}

/* ---------------- PostgreSQL (STORAGE=postgres) ---------------- */

const IDENT = /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/;
const FIELD = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function pageLimit(limit: number | undefined): number {
  return Number.isInteger(limit) && (limit as number) > 0 ? Math.min(limit as number, MAX_PAGE) : MAX_PAGE;
}

export class PgOutbox implements Outbox {
  private pool: Pool;
  constructor(pool: Pool) {
    this.pool = pool;
  }
  async pending(limit: number) {
    const { rows } = await this.pool.query<{ event: DomainEvent }>(
      "select event from platform.outbox where delivered_at is null and failed_at is null order by id limit $1",
      [limit],
    );
    return rows.map((r) => r.event);
  }
  async claim(limit: number, leaseSeconds: number) {
    // "skip locked": two copies asking at the same moment get different events.
    const { rows } = await this.pool.query<ClaimedEvent & { id: string }>(
      `update platform.outbox set claimed_until = now() + $2 * interval '1 second', attempts = attempts + 1
       where id in (
         select id from platform.outbox
         where delivered_at is null and failed_at is null and (claimed_until is null or claimed_until <= now())
         order by id limit $1 for update skip locked)
       returning id, event, attempts, handled`,
      [limit, leaseSeconds],
    );
    return rows.sort((a, b) => Number(a.id) - Number(b.id)).map(({ event, attempts, handled }) => ({ event, attempts, handled }));
  }
  async markFailed(id: string, failure: { error: string; handled: string[]; retryInSeconds: number | null }) {
    await this.pool.query(
      `update platform.outbox set handled = $2, last_error = $3, claimed_until = now() + coalesce($4::int, 0) * interval '1 second',
         failed_at = case when $4::int is null then now() end where event_id = $1`,
      [id, failure.handled, failure.error, failure.retryInSeconds],
    );
  }
  async markDelivered(ids: string[]) {
    if (ids.length) await this.pool.query("update platform.outbox set delivered_at = now() where event_id = any($1::uuid[])", [ids]);
  }
}

/** One table per aggregate type: (id text primary key, version int, data jsonb, updated_at). */
export class PgStore<T> implements AggregateStore<T> {
  private pool: Pool;
  private table: string;

  constructor(pool: Pool, table: string) {
    if (!IDENT.test(table)) throw new Error(`Invalid table name ${table}`);
    this.pool = pool;
    this.table = table;
  }

  async get(id: string) {
    const { rows } = await this.pool.query<Stored<T>>(`select id, version, data from ${this.table} where id = $1`, [id]);
    return rows[0] ?? null;
  }

  async list() {
    const { rows } = await this.pool.query<Stored<T>>(`select id, version, data from ${this.table} order by id`);
    return rows;
  }

  /** Containment (data @> match) uses the table's GIN index (migration 008). A null in match means "field is null". */
  /** Containment for the given values; top-level nulls become "missing or null". Field names are checked, values are parameters. */
  private where(match: Match): { sql: string; json: string } {
    const present: Match = {};
    const nulls: string[] = [];
    for (const [k, v] of Object.entries(match)) {
      if (!FIELD.test(k)) throw new Error(`Invalid field ${k}`);
      if (v === null) nulls.push(k);
      else present[k] = v;
    }
    const nullSql = nulls.map((k) => ` and (data->'${k}' is null or data->'${k}' = 'null'::jsonb)`).join("");
    return { sql: `data @> $1::jsonb${nullSql}`, json: JSON.stringify(present) };
  }

  async find(match: Match, options: PageOptions = {}) {
    const where = this.where(match);
    if (options.since && !FIELD.test(options.since.field)) throw new Error(`Invalid field ${options.since.field}`);
    const since = options.since ? ` and data->>'${options.since.field}' >= $4` : "";
    const { rows } = await this.pool.query<Stored<T>>(
      `select id, version, data from ${this.table} where ${where.sql} and ($2::text is null or id > $2)${since} order by id limit $3`,
      [where.json, options.after ?? null, pageLimit(options.limit), ...(options.since ? [options.since.at] : [])],
    );
    return rows;
  }

  async count(match: Match) {
    const where = this.where(match);
    const { rows } = await this.pool.query<{ n: string }>(`select count(*) as n from ${this.table} where ${where.sql}`, [where.json]);
    return Number(rows[0]?.n ?? 0);
  }

  async findText(field: string, value: string, options: PageOptions = {}) {
    if (!FIELD.test(field)) throw new Error(`Invalid field ${field}`);
    const { rows } = await this.pool.query<Stored<T>>(
      `select id, version, data from ${this.table} where lower(data->>'${field}') = lower($1) and ($2::text is null or id > $2) order by id limit $3`,
      [value, options.after ?? null, pageLimit(options.limit)],
    );
    return rows;
  }

  async save(id: string, data: T, expectedVersion: number, events: DomainEvent[] = []) {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("begin");
      let result;
      if (expectedVersion === 0) {
        result = await client.query<Stored<T>>(
          `insert into ${this.table} (id, version, data, updated_at) values ($1, 1, $2, now()) on conflict (id) do nothing returning id, version, data`,
          [id, JSON.stringify(data)],
        );
      } else {
        result = await client.query<Stored<T>>(
          `update ${this.table} set data = $2, version = version + 1, updated_at = now() where id = $1 and version = $3 returning id, version, data`,
          [id, JSON.stringify(data), expectedVersion],
        );
      }
      if (result.rowCount !== 1) throw conflict("This record was changed by someone else. Reload and try again.");
      for (const event of events) {
        await client.query("insert into platform.outbox (event_id, event_type, aggregate_id, event) values ($1, $2, $3, $4)", [
          event.eventId,
          event.eventType,
          event.aggregateId,
          JSON.stringify(event),
        ]);
      }
      await client.query("commit");
      return result.rows[0] as Stored<T>;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }
}

/** Every matching row, page by page: for jobs that must see all of one customer's or property's rows (erasure, export, merge). */
export async function findEvery<T>(store: AggregateStore<T>, match: Match, since?: PageOptions["since"]): Promise<Stored<T>[]> {
  const rows: Stored<T>[] = [];
  let after: string | null = null;
  for (;;) {
    const page: Stored<T>[] = await store.find(match, { limit: MAX_PAGE, after, ...(since ? { since } : {}) });
    rows.push(...page);
    if (page.length < MAX_PAGE) return rows;
    after = page[page.length - 1]!.id;
  }
}
