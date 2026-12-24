import { HandlerError, type EventBus } from "./events.ts";
import { recordEventGivenUp } from "./metrics.ts";
import type { ClaimedEvent, Outbox } from "./store.ts";

/** Few enough that a claim cannot run out while a slow provider holds up a batch (each call gives up within 15 s). */
const BATCH = 10;
/** How long records of delivered events are kept (decided 25 Dec 2026). Events set aside are kept until someone deals with them. */
export const KEEP_DELIVERED_DAYS = 90;
const CLEAR_EVERY_MS = 60 * 60 * 1000;
const LEASE_SECONDS = 5 * 60;
/** With the waits below, an event is tried for about three hours before it is set aside. */
export const MAX_ATTEMPTS = 12;
export const retryAfterSeconds = (attempts: number) => Math.min(5 * 2 ** attempts, 3600);

/**
 * Delivers events from the outboxes. Every copy of the API runs one; each event is claimed by one copy first, so its
 * messages go out once. Each database is read by itself: one that is down does not hold up the others.
 *
 * If a copy dies between sending a message and noting it, that message is sent again when the claim runs out. That is
 * the one case left, and better than losing it.
 */
export class OutboxRelay {
  private outboxes: Outbox[];
  private bus: EventBus;
  private timer: NodeJS.Timeout | null = null;
  private running = new Map<Outbox, Promise<number>>();
  private stopping = false;
  private lastWarning = 0;
  private lastClear = new Map<Outbox, number>();

  constructor(outboxes: Outbox | Outbox[], bus: EventBus) {
    this.outboxes = Array.isArray(outboxes) ? outboxes : [outboxes];
    this.bus = bus;
  }

  /** Delivers everything that is due. Returns the number of events delivered. */
  async drain(): Promise<number> {
    const counts = await Promise.all(
      this.outboxes.map((outbox) => {
        const job = this.running.get(outbox) ?? this.drainOne(outbox).finally(() => this.running.delete(outbox));
        this.running.set(outbox, job);
        return job;
      }),
    );
    return counts.reduce((a, b) => a + b, 0);
  }

  private async drainOne(outbox: Outbox): Promise<number> {
    let delivered = 0;
    try {
      while (!this.stopping) {
        const batch = await outbox.claim(BATCH, LEASE_SECONDS);
        if (batch.length === 0) break;
        for (const claimed of batch) if (await this.deliver(outbox, claimed)) delivered++;
      }
      if (!this.stopping && Date.now() - (this.lastClear.get(outbox) ?? 0) > CLEAR_EVERY_MS) {
        this.lastClear.set(outbox, Date.now());
        await outbox.clearDelivered(KEEP_DELIVERED_DAYS);
      }
    } catch (error) {
      if (Date.now() - this.lastWarning > 60_000) {
        this.lastWarning = Date.now();
        console.error(JSON.stringify({ level: "error", msg: "outbox cannot be read; will retry", error: String(error) }));
      }
    }
    return delivered;
  }

  private async deliver(outbox: Outbox, { event, attempts, handled }: ClaimedEvent): Promise<boolean> {
    try {
      await this.bus.dispatch(event, handled);
    } catch (error) {
      const giveUp = attempts >= MAX_ATTEMPTS;
      console.error(JSON.stringify({ level: "error", msg: giveUp ? "event set aside" : "event not delivered; will retry", eventId: event.eventId, eventType: event.eventType, attempts, error: String(error) }));
      if (giveUp) recordEventGivenUp(event);
      await outbox.markFailed(event.eventId, { error: String(error).slice(0, 500), handled: error instanceof HandlerError ? error.handled : handled, retryInSeconds: giveUp ? null : retryAfterSeconds(attempts) });
      return false;
    }
    await outbox.markDelivered([event.eventId]);
    return true;
  }

  start(intervalMs = 1000): void {
    this.timer ??= setInterval(() => void this.drain(), intervalMs);
    this.timer.unref();
  }

  /** Takes no new events and waits for the ones in hand. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stopping = true;
    await Promise.allSettled(this.running.values());
  }
}
