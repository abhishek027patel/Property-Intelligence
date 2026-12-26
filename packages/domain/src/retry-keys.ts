/**
 * Idempotency keys for writes (SSOT 100). When the answer to a request is lost, the person tries again: that must be the
 * same request to the server, or a quote is asked for twice. So a key is kept until the server gave a clear answer, and
 * the same request gets it again. A refusal is a clear answer too; a 5xx is not.
 */
const KEEP_MS = 10 * 60 * 1000;

export function retryKeys(newKey: () => string, now: () => number = Date.now) {
  const open = new Map<string, { key: string; until: number }>();
  return {
    /** The key for this request: that of the last try, if nobody knows how it ended. */
    keyFor(request: string): string {
      for (const [r, k] of open) if (k.until < now()) open.delete(r);
      const kept = open.get(request) ?? { key: newKey(), until: now() + KEEP_MS };
      open.set(request, kept);
      return kept.key;
    },
    answered(request: string, status: number): void {
      if (status < 500) open.delete(request);
    },
  };
}
