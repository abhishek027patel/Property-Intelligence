import type { EventBus } from "./events.ts";
import type { Outbox } from "./store.ts";

/** Polls the outbox and dispatches events. One relay per process; handlers must be idempotent. */
export class OutboxRelay {
  private outbox: Outbox;
  private bus: EventBus;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(outbox: Outbox, bus: EventBus) {
    this.outbox = outbox;
    this.bus = bus;
  }

  /** Deliver everything currently pending. Returns the number of events delivered. */
  async drain(batchSize = 100): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let delivered = 0;
    try {
      for (;;) {
        const batch = await this.outbox.pending(batchSize);
        if (batch.length === 0) break;
        for (const event of batch) {
          await this.bus.dispatch(event);
          await this.outbox.markDelivered([event.eventId]);
          delivered++;
        }
      }
    } catch (error) {
      console.error(JSON.stringify({ level: "error", msg: "outbox relay failed; will retry", error: String(error) }));
    } finally {
      this.running = false;
    }
    return delivered;
  }

  start(intervalMs = 1000): void {
    this.timer ??= setInterval(() => void this.drain(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
