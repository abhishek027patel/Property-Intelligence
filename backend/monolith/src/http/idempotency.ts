import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { Pool } from "pg";
import type { Actor } from "./middleware.ts";
import { ProblemError } from "./problem.ts";

/**
 * Repeated requests (SSOT 100): a POST or PUT sent again with the same Idempotency-Key gets the first answer, also when
 * both arrive at once or reach different copies of the API. The key is claimed before any work is done.
 */

type Answer = { status: number; body: unknown; headers: Record<string, string> };
/** "yours": do the work, then finish or release. "busy": another request is doing it now. */
export type Claim = "yours" | "busy" | Answer;

export interface IdempotencyStore {
  claim(key: string): Promise<Claim>;
  finish(key: string, answer: Answer): Promise<void>;
  /** The work failed: the next request with this key does it again. */
  release(key: string): Promise<void>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Longer than any request takes; after a crash the key is free again. */
const LEASE_MS = 3 * 60 * 1000;

export class MemoryIdempotencyStore implements IdempotencyStore {
  private rows = new Map<string, { until: number; answer: Answer | null }>();
  private lastSweep = 0;
  async claim(key: string): Promise<Claim> {
    const now = Date.now();
    if (now - this.lastSweep > 60_000) {
      this.lastSweep = now;
      for (const [k, r] of this.rows) if (r.until < now) this.rows.delete(k);
    }
    const row = this.rows.get(key);
    if (row && row.until >= now) return row.answer ?? "busy";
    this.rows.set(key, { until: now + LEASE_MS, answer: null });
    return "yours";
  }
  async finish(key: string, answer: Answer) {
    this.rows.set(key, { until: Date.now() + DAY_MS, answer: structuredClone(answer) });
  }
  async release(key: string) {
    this.rows.delete(key);
  }
}

const hash = (key: string) => createHash("sha256").update(`id|${key}`).digest("hex");
const secret = (key: string) => createHash("sha256").update(`answer|${key}`).digest();

function seal(key: string, answer: Answer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret(key), iv);
  const text = Buffer.concat([cipher.update(JSON.stringify(answer), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), text]);
}
function open(key: string, sealed: Buffer): Answer {
  const decipher = createDecipheriv("aes-256-gcm", secret(key), sealed.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(sealed.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString("utf8")) as Answer;
}

/**
 * Keys shared by every copy of the API, in the platform database. If it cannot be reached, this copy's own memory is
 * used instead (as for request limits), and the problem is logged once a minute at most.
 */
export class PostgresIdempotencyStore implements IdempotencyStore {
  private local = new MemoryIdempotencyStore();
  private lastWarning = 0;
  private lastSweep = 0;
  private pool: Pool;
  constructor(pool: Pool) {
    this.pool = pool;
  }

  async claim(key: string): Promise<Claim> {
    try {
      // One statement decides: a new key, one whose request died, or one that has expired is ours.
      const mine = await this.pool.query(
        `insert into platform.idempotency_keys as k (key_hash, claimed_until, expires_at) values ($1, now() + $2 * interval '1 millisecond', now() + $3 * interval '1 millisecond')
         on conflict (key_hash) do update set claimed_until = excluded.claimed_until, expires_at = excluded.expires_at, status = null, answer = null
         where k.expires_at < now() or (k.status is null and k.claimed_until < now())
         returning key_hash`,
        [hash(key), LEASE_MS, DAY_MS],
      );
      void this.sweep();
      if (mine.rowCount) return "yours";
      const { rows } = await this.pool.query<{ answer: Buffer | null }>("select answer from platform.idempotency_keys where key_hash = $1", [hash(key)]);
      return rows[0]?.answer ? open(key, rows[0].answer) : "busy";
    } catch (error) {
      this.warn(error);
      return this.local.claim(key);
    }
  }

  async finish(key: string, answer: Answer) {
    await this.local.finish(key, answer);
    await this.pool
      .query("update platform.idempotency_keys set status = $2, answer = $3 where key_hash = $1", [hash(key), answer.status, seal(key, answer)])
      .then(() => this.local.release(key), (error: unknown) => this.warn(error));
  }

  async release(key: string) {
    await this.local.release(key);
    await this.pool.query("delete from platform.idempotency_keys where key_hash = $1 and status is null", [hash(key)]).catch((error: unknown) => this.warn(error));
  }

  private warn(error: unknown) {
    if (Date.now() - this.lastWarning < 60_000) return;
    this.lastWarning = Date.now();
    console.warn(JSON.stringify({ level: "warn", msg: "shared idempotency keys unavailable; using this copy's memory", error: error instanceof Error ? error.message : String(error) }));
  }

  /** At most every 5 minutes per copy. */
  private async sweep() {
    if (Date.now() - this.lastSweep < 300_000) return;
    this.lastSweep = Date.now();
    await this.pool.query("delete from platform.idempotency_keys where expires_at < now()").catch(() => undefined);
  }
}

const KEPT_HEADERS = ["content-type", "etag", "location"];
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function idempotency(store: IdempotencyStore = new MemoryIdempotencyStore(), waitMs = 10_000) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "POST" && req.method !== "PUT") return next();
    const sent = req.header("idempotency-key");
    if (!sent) return next(new ProblemError(400, "idempotency-key-required", "Idempotency-Key header is required"));
    if (sent.length > 200) return next(new ProblemError(400, "idempotency-key-invalid", "Idempotency-Key is too long"));
    const actor = (res.locals.actor as Actor | undefined)?.id ?? "anonymous";
    const key = `${actor}:${req.method}:${req.originalUrl}:${sent}`;

    let claim = await store.claim(key);
    for (const until = Date.now() + waitMs; claim === "busy" && Date.now() < until; ) {
      await pause(150);
      claim = await store.claim(key);
    }
    if (claim === "busy") {
      res.setHeader("retry-after", "5");
      // Not a 409: the apps read that as "someone else changed this".
      return next(new ProblemError(503, "still-working", "This request is still being handled", "Try again in a moment."));
    }
    if (claim !== "yours") {
      for (const [name, value] of Object.entries(claim.headers)) res.setHeader(name, value);
      res.setHeader("idempotent-replay", "true");
      res.status(claim.status);
      return claim.body === undefined ? res.end() : res.json(claim.body);
    }

    let answered = false;
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      if (answered) return res; // an error after the answer: the answer stands
      answered = true;
      const status = res.statusCode;
      const headers = Object.fromEntries(KEPT_HEADERS.flatMap((h) => { const v = res.getHeader(h); return v === undefined ? [] : [[h, String(v)]]; }));
      // Kept before it is sent, so a caller that repeats the request at once finds it.
      const kept = status < 500 ? store.finish(key, { status, body, headers }) : store.release(key);
      void kept.catch(() => undefined).then(() => {
        res.statusCode = status;
        json(body);
      });
      return res;
    };
    // Answers without JSON: an empty one is kept, a file or a failure is not.
    res.on("finish", () => {
      if (answered) return;
      void (res.statusCode === 204 ? store.finish(key, { status: 204, body: undefined, headers: {} }) : store.release(key)).catch(() => undefined);
    });
    next();
  };
}
