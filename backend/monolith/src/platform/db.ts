import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

export function createPool(databaseUrl: string): pg.Pool {
  return new pg.Pool({ connectionString: databaseUrl, max: 10, idleTimeoutMillis: 30_000 });
}

/** Applies migrations/*.sql in name order, once each. */
export async function migrate(pool: pg.Pool, dir = new URL("../../migrations/", import.meta.url)): Promise<string[]> {
  await pool.query("create schema if not exists platform");
  await pool.query("create table if not exists platform.schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const file of files) {
    const done = await pool.query("select 1 from platform.schema_migrations where name = $1", [file]);
    if (done.rowCount) continue;
    const sql = await readFile(new URL(file, dir), "utf8");
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(sql);
      await client.query("insert into platform.schema_migrations (name) values ($1)", [file]);
      await client.query("commit");
      applied.push(file);
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }
  return applied;
}
