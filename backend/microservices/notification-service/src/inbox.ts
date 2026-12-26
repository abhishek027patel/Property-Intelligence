import type { Pool } from "pg";
import type { DomainEvent } from "../../../monolith/src/platform/events.ts";
import { MemoryOutbox, PgOutbox, type Outbox } from "../../../monolith/src/platform/store.ts";

/** Kafka may deliver an event more than once; it is kept once, and Kafka is told only after it is kept. */
export interface Inbox {
  readonly events: Outbox;
  keep(event: DomainEvent): Promise<void>;
}

/** Development and tests: gone after a restart. */
export class MemoryInbox implements Inbox {
  readonly events = new MemoryOutbox();
  async keep(event: DomainEvent) {
    if (!this.events.events.some((e) => e.event.eventId === event.eventId)) this.events.add([event]);
  }
}

export class PgInbox implements Inbox {
  readonly events: Outbox;
  private readonly pool: Pool;
  constructor(pool: Pool) {
    this.pool = pool;
    this.events = new PgOutbox(pool);
  }
  async keep(event: DomainEvent) {
    await this.pool.query("insert into platform.outbox (event_id, event_type, aggregate_id, event) values ($1, $2, $3, $4) on conflict (event_id) do nothing", [event.eventId, event.eventType, event.aggregateId, JSON.stringify(event)]);
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** An event as the services send it, or null when it is not one of ours: asking for it again would stop everything behind it. */
export function parseEnvelope(raw: string | null | undefined): DomainEvent | null {
  try {
    const e = JSON.parse(raw ?? "null") as Partial<DomainEvent> | null;
    if (!e || typeof e.eventId !== "string" || !UUID.test(e.eventId) || typeof e.eventType !== "string" || typeof e.aggregateId !== "string") return null;
    return {
      eventId: e.eventId, eventType: e.eventType, eventVersion: e.eventVersion ?? 1, occurredAt: e.occurredAt ?? new Date().toISOString(), producer: e.producer ?? "",
      aggregateId: e.aggregateId, correlationId: e.correlationId ?? null, causationId: e.causationId ?? null, payload: e.payload && typeof e.payload === "object" ? e.payload : {},
    };
  } catch {
    return null;
  }
}
