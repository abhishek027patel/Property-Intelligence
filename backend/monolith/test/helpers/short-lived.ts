import type { ShortLived } from "../../src/platform/redis.ts";

/** Redis's promises, in memory. `away` makes every call fail; `reads` counts what was asked for. */
export class MemoryShortLived implements ShortLived {
  kept = new Map<string, { value: string; until: number }>();
  away = false;
  reads = 0;
  private live(key: string) {
    if (this.away) throw new Error("connection refused");
    const k = this.kept.get(key);
    return k && k.until > Date.now() ? k : null;
  }
  async count(keys: string[], ttlsMs: number[]) {
    return keys.map((key, i) => {
      const n = Number(this.live(key)?.value ?? 0) + 1;
      this.kept.set(key, { value: String(n), until: Date.now() + ttlsMs[i]! });
      return n;
    });
  }
  async get(key: string) { this.reads++; return this.live(key)?.value ?? null; }
  async set(key: string, value: string, ttlMs: number) { this.live(key); this.kept.set(key, { value, until: Date.now() + ttlMs }); }
  async delete(key: string) { this.live(key); this.kept.delete(key); }
}
