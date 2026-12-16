import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

/** Pool size and statement timeout come from config.database (DB_POOL_MAX, DB_STATEMENT_TIMEOUT_MS). */
export function createPool(databaseUrl: string, options: { poolMax?: number; statementTimeoutMs?: number } = {}): pg.Pool {
  return new pg.Pool({
    connectionString: databaseUrl,
    max: options.poolMax ?? 20,
    idleTimeoutMillis: 30_000,
    // A request waits at most 5 s for a free connection instead of queueing forever.
    connectionTimeoutMillis: 5_000,
    statement_timeout: options.statementTimeoutMs ?? 15_000,
  });
}

/** Applies migrations/*.sql in name order, once each. */
/** Fixed key for pg_advisory_lock so replicas starting together apply migrations one at a time. */
const MIGRATION_LOCK = 724_210_001;

export async function migrate(pool: pg.Pool, dir = new URL("../../migrations/", import.meta.url)): Promise<string[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK]);
    await client.query("create schema if not exists platform");
    await client.query("create table if not exists platform.schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    for (const file of files) {
      const done = await client.query("select 1 from platform.schema_migrations where name = $1", [file]);
      if (done.rowCount) continue;
      const sql = await readFile(new URL(file, dir), "utf8");
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query("insert into platform.schema_migrations (name) values ($1)", [file]);
        await client.query("commit");
        applied.push(file);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    }
  } finally {
    await client.query("select pg_advisory_unlock($1)", [MIGRATION_LOCK]).catch(() => undefined);
    client.release();
  }
  return applied;
}
