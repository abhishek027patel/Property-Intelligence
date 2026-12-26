import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

/** Pool size and statement timeout come from config.database (DB_POOL_MAX, DB_STATEMENT_TIMEOUT_MS). */
export function createPool(databaseUrl: string, options: { poolMax?: number; statementTimeoutMs?: number } = {}): pg.Pool {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: options.poolMax ?? 20,
    idleTimeoutMillis: 30_000,
    // A request waits at most 5 s for a free connection instead of queueing forever.
    connectionTimeoutMillis: 5_000,
    statement_timeout: options.statementTimeoutMs ?? 15_000,
  });
  // A database that restarts ends its idle connections. Without a listener that error would stop the whole process.
  pool.on("error", (error) => console.error(JSON.stringify({ level: "warn", msg: "idle database connection lost", error: error.message })));
  return pool;
}

/** Fixed key for pg_advisory_lock so replicas starting together apply migrations one at a time. */
const MIGRATION_LOCK = 724_210_001;

/**
 * Applies migrations/<area>/*.sql in name order, once each, to the area's database (ADR-005). Recorded as
 * "<area>/<file>", so areas sharing one database (development) keep separate histories.
 */
export async function migrate(pool: pg.Pool, area: string, root = new URL("../../migrations/", import.meta.url)): Promise<string[]> {
  const dir = new URL(`${area}/`, root);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  const client = await pool.connect();
  try {
    // The limit for requests must not end a long change, or the wait for another copy that is making one: it would fail
    // the same way at every start.
    await client.query("set statement_timeout = 0");
    await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK]);
    await client.query("create schema if not exists platform");
    await client.query("create table if not exists platform.schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    for (const file of files) {
      const name = `${area}/${file}`;
      const done = await client.query("select 1 from platform.schema_migrations where name = $1", [name]);
      if (done.rowCount) continue;
      const sql = await readFile(new URL(file, dir), "utf8");
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query("insert into platform.schema_migrations (name) values ($1)", [name]);
        await client.query("commit");
        applied.push(name);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    }
  } finally {
    await client.query("select pg_advisory_unlock($1)", [MIGRATION_LOCK]).catch(() => undefined);
    client.release(true); // not back to the pool: it has no time limit
  }
  return applied;
}
