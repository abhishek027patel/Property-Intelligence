import type { Pool, PoolClient } from "pg";
import type { DomainEvent } from "./events.ts";
import { conflict } from "../http/problem.ts";
import { changeMarker, CHECK_AUDIT_AFTER_SECONDS } from "./change-context.ts";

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
  /** Large fields the caller does not read, such as a report's old versions: they stay in the database, and are missing from the rows. */
  without?: string[];
};

export const MAX_PAGE = 1000;

/**
 * Free-text search over a few fields, newest first. Every word must be found (or `atLeast` of them), ignoring case.
 * With `orIn`, a word also counts when the row's `field` is one of `values[i]`: a customer's name, say, looked up elsewhere.
 */
export type Search = { words: string[]; fields: string[]; atLeast?: number; orIn?: { field: string; values: string[][] }; newestBy: string; limit: number };

export interface AggregateStore<T> {
  get(id: string): Promise<Stored<T> | null>;
  /** Every row. Only for rare, bounded jobs (merges, exports); request paths use find or page. */
  list(): Promise<Stored<T>[]>;
  /** Rows whose fields equal `match`, in id order, at most `limit` (default and cap MAX_PAGE). Indexed in PostgreSQL. */
  find(match: Match, options?: PageOptions): Promise<Stored<T>[]>;
  /** Rows whose text field equals `value`, ignoring case (e.g. a property's source address). */
  findText(field: string, value: string, options?: PageOptions): Promise<Stored<T>[]>;
  /** Rows whose field is one of `values`: one query for a page of results, not one per row. No cap; pass a bounded list. */
  findIn(field: string, values: string[]): Promise<Stored<T>[]>;
  getMany(ids: string[]): Promise<Stored<T>[]>;
  /** Which of these ids exist, without reading the rows. */
  existing(ids: string[]): Promise<Set<string>>;
  search(search: Search): Promise<Stored<T>[]>;
  /** How many rows match (no cap). */
  count(match: Match): Promise<number>;
  /** Insert (expectedVersion = 0) or update (expectedVersion = current) with events. Throws 409 on a stale version. */
  save(id: string, data: T, expectedVersion: number, events?: DomainEvent[]): Promise<Stored<T>>;
  /** The same save, to be made together with others by saveTogether(). */
  change(id: string, data: T, expectedVersion: number, events?: DomainEvent[]): Change;
}

/** One save among several. `db` is the database (or, in memory, the outbox) it belongs to. */
export type Change = { id: string } & ({ kind: "pg"; db: Pool; run: (client: PoolClient) => Promise<void> } | { kind: "memory"; db: MemoryOutbox; check: () => void; run: () => void });

/**
 * Saves records of one business area in one transaction: all of them or none. For records in different areas there is
 * no such thing: save first what may exist without the rest, and last what makes it visible, so a retry can finish it.
 */
export async function saveTogether(changes: Change[]): Promise<void> {
  const [first] = changes;
  if (!first) return;
  if (changes.some((c) => c.db !== first.db)) throw new Error("saveTogether needs records of one database");
  const marker = changeMarker(first.id);
  try {
    if (first.kind === "pg") {
      await inTransaction(first.db, async (client) => {
        for (const c of changes) if (c.kind === "pg") await c.run(client);
        if (marker) await addEvents(client, [marker.event], CHECK_AUDIT_AFTER_SECONDS);
      });
    } else {
      for (const c of changes) if (c.kind === "memory") c.check();
      for (const c of changes) if (c.kind === "memory") c.run();
      if (marker) first.db.add([marker.event], CHECK_AUDIT_AFTER_SECONDS);
    }
  } catch (error) {
    marker?.undo();
    throw error;
  }
}

async function inTransaction(pool: Pool, work: (client: PoolClient) => Promise<void>): Promise<void> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query("begin");
    await work(client);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch((e: Error) => { broken = e; }); // the connection is gone: do not use it again
    throw error;
  } finally {
    client.release(broken);
  }
}

async function addEvents(client: PoolClient, events: DomainEvent[], waitSeconds = 0): Promise<void> {
  for (const event of events) {
    await client.query("insert into platform.outbox (event_id, event_type, aggregate_id, event, claimed_until) values ($1, $2, $3, $4, case when $5::int > 0 then now() + $5::int * interval '1 second' end)", [
      event.eventId, event.eventType, event.aggregateId, JSON.stringify(event), waitSeconds,
    ]);
  }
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
  /** Deletes a batch of events delivered longer ago than this. */
  clearDelivered(olderThanDays: number): Promise<void>;
  /** The outboxes behind this one, when it joins several databases. */
  parts?: Outbox[];
}

/* ---------------- In-memory (default for development and tests) ---------------- */

export class MemoryOutbox implements Outbox {
  readonly events: { event: DomainEvent; delivered: boolean; claimedUntil: number; attempts: number; handled: string[]; failed: boolean }[] = [];
  add(events: DomainEvent[], waitSeconds = 0) {
    for (const event of events) this.events.push({ event, delivered: false, claimedUntil: waitSeconds ? Date.now() + waitSeconds * 1000 : 0, attempts: 0, handled: [], failed: false });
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
  async clearDelivered() {
    // Memory is gone at the next restart anyway.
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
      .map((r) => structuredClone(options.without ? { ...r, data: Object.fromEntries(Object.entries(r.data as object).filter(([k]) => !options.without!.includes(k))) as T } : r));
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

  async findIn(field: string, values: string[]) {
    const wanted = new Set<unknown>(values);
    return [...this.rows.values()].filter((r) => wanted.has((r.data as Record<string, unknown>)[field])).map((r) => structuredClone(r));
  }

  async getMany(ids: string[]) {
    return [...new Set(ids)].flatMap((id) => { const r = this.rows.get(id); return r ? [structuredClone(r)] : []; });
  }

  async existing(ids: string[]) {
    return new Set(ids.filter((id) => this.rows.has(id)));
  }

  async search(s: Search) {
    const words = s.words.map((w) => w.toLowerCase());
    const text = (r: Stored<T>, field: string) => String((r.data as Record<string, unknown>)[field] ?? "");
    return [...this.rows.values()]
      .filter((r) => {
        const hay = s.fields.map((f) => text(r, f)).join(" ").toLowerCase();
        return words.filter((w, i) => hay.includes(w) || s.orIn?.values[i]?.includes(text(r, s.orIn.field))).length >= (s.atLeast ?? words.length);
      })
      .sort((a, b) => text(b, s.newestBy).localeCompare(text(a, s.newestBy)) || (a.id < b.id ? 1 : -1))
      .slice(0, pageLimit(s.limit))
      .map((r) => structuredClone(r));
  }

  change(id: string, data: T, expectedVersion: number, events: DomainEvent[] = []): Change {
    const check = () => {
      if ((this.rows.get(id)?.version ?? 0) !== expectedVersion) throw conflict("This record was changed by someone else. Reload and try again.");
    };
    const run = () => {
      this.rows.set(id, { id, version: expectedVersion + 1, data: structuredClone(data) });
      this.outbox.add(events);
    };
    return { id, kind: "memory", db: this.outbox, check, run };
  }

  async save(id: string, data: T, expectedVersion: number, events: DomainEvent[] = []) {
    await saveTogether([this.change(id, data, expectedVersion, events)]);
    return structuredClone(this.rows.get(id)!);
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
  async clearDelivered(olderThanDays: number) {
    await this.pool.query("delete from platform.outbox where id in (select id from platform.outbox where delivered_at < now() - $1 * interval '1 day' order by id limit 5000)", [olderThanDays]);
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
      `select id, version, ${options.without ? `data - $${options.since ? 5 : 4}::text[] as data` : "data"} from ${this.table} where ${where.sql} and ($2::text is null or id > $2)${since} order by id limit $3`,
      [where.json, options.after ?? null, pageLimit(options.limit), ...(options.since ? [options.since.at] : []), ...(options.without ? [options.without] : [])],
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

  /** One look in the GIN index per value. */
  async findIn(field: string, values: string[]) {
    if (!FIELD.test(field)) throw new Error(`Invalid field ${field}`);
    if (values.length === 0) return [];
    const { rows } = await this.pool.query<Stored<T>>(
      `select t.id, t.version, t.data from unnest($1::text[]) as wanted(v) join ${this.table} t on t.data @> jsonb_build_object('${field}', wanted.v) order by t.id`,
      [[...new Set(values)]],
    );
    return rows;
  }

  async getMany(ids: string[]) {
    if (ids.length === 0) return [];
    const { rows } = await this.pool.query<Stored<T>>(`select id, version, data from ${this.table} where id = any($1::text[])`, [ids]);
    return rows;
  }

  async existing(ids: string[]) {
    if (ids.length === 0) return new Set<string>();
    const { rows } = await this.pool.query<{ id: string }>(`select id from ${this.table} where id = any($1::text[])`, [ids]);
    return new Set(rows.map((r) => r.id));
  }

  /** Reads the table in the database (no index for text inside words), but only the page of results leaves it. */
  async search(s: Search) {
    for (const f of [...s.fields, s.newestBy, ...(s.orIn ? [s.orIn.field] : [])]) if (!FIELD.test(f)) throw new Error(`Invalid field ${f}`);
    const params: unknown[] = [pageLimit(s.limit)];
    const add = (value: unknown) => `$${params.push(value)}`;
    const found = s.words.map((w, i) => {
      const inText = `position(${add(w.toLowerCase())} in hay.t) > 0`;
      const ids = s.orIn?.values[i];
      return ids?.length ? `(${inText} or data->>'${s.orIn!.field}' = any(${add(ids)}::text[]))` : `(${inText})`;
    });
    const all = s.atLeast === undefined || s.atLeast >= found.length;
    const where = found.length === 0 ? "" : all ? `where ${found.join(" and ")}` : `where ${found.map((f) => `${f}::int`).join(" + ")} >= ${add(s.atLeast)}::int`;
    const { rows } = await this.pool.query<Stored<T>>(
      `select id, version, data from ${this.table}
       ${found.length ? `cross join lateral (select lower(concat_ws(' ', ${s.fields.map((f) => `data->>'${f}'`).join(", ")})) as t offset 0) hay` : ""}
       ${where} order by data->>'${s.newestBy}' desc nulls last, id desc limit $1`,
      params,
    );
    return rows;
  }

  change(id: string, data: T, expectedVersion: number, events: DomainEvent[] = [], saved?: (row: Stored<T>) => void): Change {
    const run = async (client: PoolClient) => {
      const json = JSON.stringify(data);
      const result =
        expectedVersion === 0
          ? await client.query<Stored<T>>(`insert into ${this.table} (id, version, data, updated_at) values ($1, 1, $2, now()) on conflict (id) do nothing returning id, version, data`, [id, json])
          : await client.query<Stored<T>>(`update ${this.table} set data = $2, version = version + 1, updated_at = now() where id = $1 and version = $3 returning id, version, data`, [id, json, expectedVersion]);
      const [row] = result.rows;
      if (!row) throw conflict("This record was changed by someone else. Reload and try again.");
      saved?.(row);
      await addEvents(client, events);
    };
    return { id, kind: "pg", db: this.pool, run };
  }

  async save(id: string, data: T, expectedVersion: number, events: DomainEvent[] = []) {
    let row: Stored<T> | null = null;
    await saveTogether([this.change(id, data, expectedVersion, events, (r) => { row = r; })]);
    return row as unknown as Stored<T>;
  }
}

/** Every matching row, page by page: for jobs that must see all of one customer's or property's rows (erasure, export, merge). */
export async function findEvery<T>(store: Pick<AggregateStore<T>, "find">, match: Match, since?: PageOptions["since"]): Promise<Stored<T>[]> {
  const rows: Stored<T>[] = [];
  let after: string | null = null;
  for (;;) {
    const page: Stored<T>[] = await store.find(match, { limit: MAX_PAGE, after, ...(since ? { since } : {}) });
    rows.push(...page);
    if (page.length < MAX_PAGE) return rows;
    after = page[page.length - 1]!.id;
  }
}
