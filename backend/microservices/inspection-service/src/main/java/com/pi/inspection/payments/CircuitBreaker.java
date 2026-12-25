package com.pi.inspection.payments;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.function.LongSupplier;

/**
 * Circuit breaker (SSOT 74, A.42), with the same rules as the monolith's circuit-breaker.ts: after five failures within a
 * minute (and at least half of the last calls) the service is not called for 30 seconds; then one call tries it.
 * Each copy of this service keeps its own state.
 */
public final class CircuitBreaker {
  private static final int REMEMBERED = 20;
  private static final int FAILURES = 5;
  private static final long WINDOW_MS = 60_000;
  private static final long PAUSE_MS = 30_000;

  private record Call(long at, boolean failed) {}

  private final LongSupplier now;
  private final Deque<Call> recent = new ArrayDeque<>();
  private Long openUntil;
  private boolean trying;
  /** Goes up with every change: a slow call started before one does not count after it. */
  private long round;

  public CircuitBreaker() { this(System::currentTimeMillis); }

  CircuitBreaker(LongSupplier now) { this.now = now; }

  /** Whether the service may be called now, and if so the ticket to hand back to {@link #done}; otherwise null. */
  public synchronized Long enter() {
    if (openUntil != null) {
      if (trying || now.getAsLong() < openUntil) return null;
      trying = true;
    }
    return round;
  }

  /** Every ticket is handed back once. {@code failed}: no answer, a server error or "too many requests"; a refusal is an answer. */
  public synchronized void done(long ticket, boolean failed) {
    if (ticket != round) return;
    long at = now.getAsLong();
    if (trying) {
      change(failed ? at + PAUSE_MS : null);
      return;
    }
    recent.addLast(new Call(at, failed));
    if (recent.size() > REMEMBERED) recent.removeFirst();
    recent.removeIf(c -> at - c.at() >= WINDOW_MS);
    long bad = recent.stream().filter(Call::failed).count();
    if (bad >= FAILURES && bad * 2 >= recent.size()) change(at + PAUSE_MS);
  }

  private void change(Long until) {
    openUntil = until;
    trying = false;
    round++;
    recent.clear();
  }
}
