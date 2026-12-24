import { randomUUID } from "node:crypto";

/** Business event envelope (SSOT 101). Events are facts in the past tense. */
export type DomainEvent = {
  eventId: string;
  eventType: string;
  eventVersion: number;
  occurredAt: string;
  producer: string;
  aggregateId: string;
  correlationId: string | null;
  causationId: string | null;
  payload: Record<string, unknown>;
};

export function newEvent(
  eventType: string,
  producer: string,
  aggregateId: string,
  payload: Record<string, unknown>,
  correlationId: string | null = null,
): DomainEvent {
  return {
    eventId: randomUUID(),
    eventType,
    eventVersion: 1,
    occurredAt: new Date().toISOString(),
    producer,
    aggregateId,
    correlationId,
    causationId: null,
    payload,
  };
}

export type EventHandler = (event: DomainEvent) => Promise<void> | void;

/** Some handlers did their part before one failed; `handled` names them, so that a retry does not repeat them. */
export class HandlerError extends Error {
  readonly handled: string[];
  constructor(cause: unknown, handled: string[]) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.handled = handled;
  }
}

/**
 * Delivers events from the outbox to in-process subscribers (modules) and to an external publisher. Each subscriber
 * has a name that must stay the same between releases: it records who has already handled an event.
 */
export class EventBus {
  private handlers = new Map<string, { name: string; run: EventHandler }[]>();
  private publisher: ExternalPublisher;

  constructor(publisher: ExternalPublisher) {
    this.publisher = publisher;
  }

  subscribe(eventType: string, name: string, run: EventHandler): void {
    const list = this.handlers.get(eventType) ?? [];
    if (list.some((h) => h.name === name)) throw new Error(`${name} already handles ${eventType}`);
    this.handlers.set(eventType, [...list, { name, run }]);
  }

  /** Runs every handler not in `handled`. One that fails does not stop the others; then this throws a HandlerError. */
  async dispatch(event: DomainEvent, handled: readonly string[] = []): Promise<void> {
    const done = [...handled];
    let failure: { cause: unknown } | null = null;
    const all = [...(this.handlers.get(event.eventType) ?? []), ...(this.handlers.get("*") ?? []), { name: "publisher", run: (e: DomainEvent) => this.publisher.publish(e) }];
    for (const { name, run } of all) {
      if (done.includes(name)) continue;
      try {
        await run(event);
        done.push(name);
      } catch (cause) {
        failure ??= { cause };
      }
    }
    if (failure) throw new HandlerError(failure.cause, done);
  }
}

/** External broker (Kafka/Redpanda). Not needed for the monolith MVP (SSOT 49 v2.1 note). */
export interface ExternalPublisher {
  publish(event: DomainEvent): Promise<void>;
}

export class NoopPublisher implements ExternalPublisher {
  async publish(): Promise<void> {}
}

/** Placeholder for a Kafka publisher; enable when KAFKA_BROKERS is set and a client is added. */
export class KafkaPublisherNotConfigured implements ExternalPublisher {
  async publish(event: DomainEvent): Promise<void> {
    if (process.env.NODE_ENV !== "test") {
      console.log(JSON.stringify({ level: "warn", msg: "kafka not configured; event kept in outbox only", eventType: event.eventType }));
    }
  }
}
