import type { Pool, PoolClient } from "pg";
import type { DomainEvent } from "./events.ts";
import { conflict } from "../http/problem.ts";

/**
 * Aggregate storage with a transactional outbox (SSOT 50, A.30): saving an aggregate and recording its
 * events happen in one transaction, so an event is never lost and never published without the change.
 */

export type Stored<T> = { id: string; version: number; data: T };

export interface AggregateStore<T> {
  get(id: string): Promise<Stored<T> | null>;
  list(): Promise<Stored<T>[]>;
  /** Insert (expectedVersion = 0) or update (expectedVersion = current) with events. Throws 409 on a stale version. */
  save(id: string, data: T, expectedVersion: number, events?: DomainEvent[]): Promise<Stored<T>>;
}

export interface Outbox {
  /** Undelivered events, oldest first. */
  pending(limit: number): Promise<DomainEvent[]>;
  markDelivered(eventIds: string[]): Promise<void>;
}

/* ---------------- In-memory (default for development and tests) ---------------- */

export class MemoryOutbox implements Outbox {
  readonly events: { event: DomainEvent; delivered: boolean }[] = [];
  add(events: DomainEvent[]) {
    for (const event of events) this.events.push({ event, delivered: false });
  }
  async pending(limit: number) {
    return this.events.filter((e) => !e.delivered).slice(0, limit).map((e) => e.event);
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

export class PgOutbox implements Outbox {
  private pool: Pool;
  constructor(pool: Pool) {
    this.pool = pool;
  }
  async pending(limit: number) {
    const { rows } = await this.pool.query<{ event: DomainEvent }>(
      "select event from platform.outbox where delivered_at is null order by id limit $1",
      [limit],
    );
    return rows.map((r) => r.event);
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
