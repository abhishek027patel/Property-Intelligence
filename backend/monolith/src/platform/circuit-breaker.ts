import { recordCircuit } from "./metrics.ts";

/**
 * Circuit breakers for the services we call (SSOT 74, A.42). When a service keeps failing, it is not asked for a while:
 * people get an answer at once instead of waiting for the time limit, and the service gets a chance to recover.
 *
 *   closed     calls go through; the last ones are remembered
 *   open       too many failed: calls fail at once, for `pauseMs`
 *   half open  the pause is over: one call is let through. If it works all go through again, else a new pause starts
 *
 * Each copy of the API keeps its own state, so one copy's network fault does not stop the others.
 * A breaker never turns a failure into a success: a file that was not scanned stays not scanned.
 */

/** The service was not called at all. Whatever was asked has certainly not happened, so it is safe to ask again later. */
export class CircuitOpenError extends Error {
  readonly retryAt: number;
  constructor(service: string, retryAt: number) {
    super(`${service} is not answering; it will be tried again shortly.`);
    this.retryAt = retryAt;
  }
}

export type CircuitState = "closed" | "open" | "half-open";
export type CircuitOptions = {
  /** Opens after this many failures among the last `REMEMBERED` calls, when they are also at least half of them. */
  failures?: number;
  /** Calls older than this no longer count. */
  windowMs?: number;
  pauseMs?: number;
  now?: () => number;
};

const REMEMBERED = 20;

export class CircuitBreaker {
  readonly name: string;
  private readonly o: Required<CircuitOptions>;
  private recent: { at: number; failed: boolean }[] = [];
  private openUntil: number | null = null;
  private trying = false;
  /** Goes up with every change, so that a slow call started before one does not count after it. */
  private round = 0;

  constructor(name: string, options: CircuitOptions = {}) {
    this.name = name;
    this.o = { failures: 5, windowMs: 60_000, pauseMs: 30_000, now: Date.now, ...options };
  }

  get state(): CircuitState {
    if (this.openUntil === null) return "closed";
    return this.o.now() < this.openUntil ? "open" : "half-open";
  }

  /** When the service is asked again, while it is paused; otherwise null. */
  get pausedUntil(): string | null {
    return this.openUntil === null ? null : new Date(this.openUntil).toISOString();
  }

  /**
   * Runs the call, or throws CircuitOpenError without running it. `failed` says which results, and `counts` which
   * errors, mean that the service itself is unwell; a request it refused for its own reasons does not.
   */
  async run<T>(call: () => Promise<T>, is: { failed?: (result: T) => boolean; counts?: (error: unknown) => boolean } = {}): Promise<T> {
    const state = this.state;
    if (state === "open" || (state === "half-open" && this.trying)) throw new CircuitOpenError(this.name, this.openUntil ?? this.o.now());
    if (state === "half-open") this.trying = true;
    const round = this.round;
    try {
      const result = await call();
      this.note(round, is.failed?.(result) ?? false);
      return result;
    } catch (error) {
      this.note(round, is.counts?.(error) ?? true);
      throw error;
    }
  }

  private note(round: number, failed: boolean): void {
    if (round !== this.round) return;
    const at = this.o.now();
    if (this.trying) return failed ? this.open(at) : this.close();
    this.recent = [...this.recent.filter((r) => at - r.at < this.o.windowMs), { at, failed }].slice(-REMEMBERED);
    const bad = this.recent.filter((r) => r.failed).length;
    if (bad >= this.o.failures && bad * 2 >= this.recent.length) this.open(at);
  }

  private open(at: number): void {
    const first = this.openUntil === null;
    this.openUntil = at + this.o.pauseMs;
    this.changed(true);
    if (first) this.log("warn", "service paused: it keeps failing");
  }

  private close(): void {
    this.openUntil = null;
    this.changed(false);
    this.log("info", "service answers again");
  }

  private changed(paused: boolean): void {
    this.round++;
    this.trying = false;
    this.recent = [];
    recordCircuit(this.name, paused);
  }

  private log(level: "warn" | "info", msg: string): void {
    if (process.env.NODE_ENV !== "test") console[level](JSON.stringify({ level, msg, service: this.name, pausedUntil: this.pausedUntil }));
  }
}

/** Answers that mean "not now": server errors and "too many requests". Anything else is the service doing its job. */
const unwell = (res: { status: number }) => res.status >= 500 || res.status === 429;

/** `fetch` behind a breaker, for the adapters: no answer, a server error or "too many requests" counts as a failure. */
export function guardedFetch(breaker: CircuitBreaker, inner: typeof fetch = fetch): typeof fetch {
  return (input, init) => breaker.run(() => inner(input, init), { failed: unwell });
}
