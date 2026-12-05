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

/**
 * Delivers events from the outbox to in-process subscribers (modules) and to an external publisher.
 * Handlers must be idempotent: the same event may be delivered more than once.
 */
export class EventBus {
  private handlers = new Map<string, EventHandler[]>();
  private publisher: ExternalPublisher;

  constructor(publisher: ExternalPublisher) {
    this.publisher = publisher;
  }

  subscribe(eventType: string, handler: EventHandler): void {
    this.handlers.set(eventType, [...(this.handlers.get(eventType) ?? []), handler]);
  }

  async dispatch(event: DomainEvent): Promise<void> {
    for (const handler of this.handlers.get(event.eventType) ?? []) await handler(event);
    for (const handler of this.handlers.get("*") ?? []) await handler(event);
    await this.publisher.publish(event);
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
