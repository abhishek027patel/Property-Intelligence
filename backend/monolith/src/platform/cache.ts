import type { ShortLived } from "./redis.ts";
import { warnings } from "./warnings.ts";

/**
 * Answers kept for a short time, for public reads that many people ask for (ADR-007). Never for anything personal, and
 * never where an old value would do harm: a booking's price is always read from the database.
 */
export interface Cache {
  through<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T>;
  /** After a change. If it fails, or a read started before the change, the old value ends with its time. */
  drop(...keys: string[]): Promise<void>;
}

export const noCache: Cache = { through: (_key, _seconds, load) => load(), drop: async () => {} };

export class SharedCache implements Cache {
  private store: ShortLived;
  private warn = warnings("cache not available; reading from the database");
  constructor(store: ShortLived) {
    this.store = store;
  }

  async through<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> {
    const place = `pi:cache:${key}`;
    try {
      const kept = await this.store.get(place);
      if (kept !== null) return JSON.parse(kept) as T;
    } catch (error) {
      this.warn(error);
      return load();
    }
    const value = await load();
    await this.store.set(place, JSON.stringify(value), seconds * 1000).catch(this.warn);
    return value;
  }

  async drop(...keys: string[]): Promise<void> {
    await Promise.all(keys.map((k) => this.store.delete(`pi:cache:${k}`).catch(this.warn)));
  }
}
