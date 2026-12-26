import type { Pool, PoolClient } from "pg";
import { COPIES, differsAt, KINDS, LOGS, pinnedJob, sameContent, type Facts, type Json, type Row, type Service, type Stored } from "./tables.ts";

/** Every database, by what is in it. The monolith's areas may share one; so may services in development. */
export type Databases = { monolith: (table: string) => Pool; service: (name: Service) => Pool };
export type Report = { direction: "to-services" | "to-monolith"; dryRun: boolean; seconds: number; tables: { table: string; records: number; added: number; changed: number }[]; onlyThere: { table: string; ids: string[] }[] };
export class MoveRefused extends Error {}

const PAGE = 500;
const EVENT_TABLES: [Service, string][] = [["property", "outbox"], ["inspection", "outbox"], ["documents", "documents_outboxevent"], ["partners", "partners_outboxevent"], ["evidence", "outbox"]];
const quoted = (name: string) => name.split(".").map((p) => `"${p}"`).join(".");

/** One transaction per database, all committed at the end: a problem anywhere leaves every database as it was. */
class Work {
  private open = new Map<Pool, PoolClient>();
  async on(pool: Pool): Promise<PoolClient> {
    const there = this.open.get(pool);
    if (there) return there;
    const client = await pool.connect();
    this.open.set(pool, client);
    await client.query("begin");
    await client.query("set local statement_timeout = 0");
    return client;
  }
  async end(keep: boolean): Promise<void> {
    const clients = [...this.open.values()];
    this.open.clear();
    try {
      if (keep) for (const c of clients) await c.query("set constraints all immediate"); // what would fail at the end fails now
      for (const c of clients) await c.query(keep ? "commit" : "rollback");
    } finally {
      // One that still has a transaction open is closed instead of going back to the pool.
      for (const c of clients) c.release(!keep);
    }
  }
}

async function* pages<T extends Json>(db: PoolClient, table: string, id: string, columns = "*"): AsyncGenerator<T[]> {
  for (let after: unknown = null; ; ) {
    const { rows } = await db.query<{ r: T }>(`select to_jsonb(t) r from (select ${columns} from ${quoted(table)} where $1::text is null or ${quoted(id)}::text > $1::text order by ${quoted(id)}::text limit ${PAGE}) t`, [after]);
    if (!rows.length) return;
    yield rows.map((r) => r.r);
    after = rows.at(-1)!.r[id];
  }
}

/** Adds what is missing and changes what differs, in one statement; rows that are right are not touched. */
async function write(db: PoolClient, table: string, key: string, rows: Json[]): Promise<{ added: number; changed: number }> {
  if (!rows.length) return { added: 0, changed: 0 };
  const keys = key.split(","), columns = Object.keys(rows[0]!), rest = columns.filter((c) => !keys.includes(c)), t = quoted(table), q = (c: string) => `"${c}"`;
  // JSON kept as text compares by its writing, so both sides are read as jsonb.
  const differ = rest.map((c) => `to_jsonb(t.${q(c)}) is distinct from to_jsonb(excluded.${q(c)})`).join(" or ");
  const { rows: done } = await db.query<{ added: boolean }>(
    `insert into ${t} as t (${columns.map(q)}) select ${columns.map(q)} from jsonb_populate_recordset(null::${t}, $1::jsonb)
     on conflict (${keys.map(q)}) do ${rest.length ? `update set ${rest.map((c) => `${q(c)} = excluded.${q(c)}`)} where ${differ}` : "nothing"} returning (xmax = 0) as added`,
    [JSON.stringify(rows)],
  );
  const added = done.filter((r) => r.added).length;
  return { added, changed: done.length - added };
}

/** The audit log says where people last worked: an entry that only one side has was written there after the last move. */
async function newerIn(here: PoolClient, table: string, there: PoolClient, other: string): Promise<number> {
  let count = 0;
  for await (const page of pages<{ id: string }>(here, table, "id", "id")) {
    const known = new Set((await there.query<{ id: string }>(`select id::text id from ${quoted(other)} where id = any($1::uuid[])`, [page.map((p) => p.id)])).rows.map((r) => r.id));
    count += page.filter((p) => !known.has(p.id)).length;
  }
  return count;
}

async function run(direction: Report["direction"], db: Databases, options: { dryRun?: boolean; overwrite?: boolean }, steps: (work: Work, report: Report) => Promise<void>): Promise<Report> {
  const started = Date.now(), work = new Work(), report: Report = { direction, dryRun: options.dryRun ?? false, seconds: 0, tables: [], onlyThere: [] };
  let done = false;
  try {
    const log = await work.on(db.monolith("platform.audit_log")), served = await work.on(db.service("audit"));
    const lost = direction === "to-services" ? await newerIn(served, "audit_log", log, "platform.audit_log") : await newerIn(log, "platform.audit_log", served, "audit_log");
    if (lost && !options.overwrite) throw new MoveRefused(`People worked in the ${direction === "to-services" ? "services" : "monolith"} after the last move (${lost} audit entries that the other side does not have). This move would undo their work.`);
    await steps(work, report);
    done = true;
  } finally {
    await work.end(done && !report.dryRun);
    report.seconds = Math.round((Date.now() - started) / 100) / 10;
  }
  return report;
}

const monolithRows = (db: PoolClient, table: string) => pages<Stored & Json>(db, table, "id", "id, version, data, updated_at");

/** The monolith's records into the services: their own and the copies they keep of each other's. Can be run again. */
export function toServices(db: Databases, options: { dryRun?: boolean; overwrite?: boolean } = {}): Promise<Report> {
  return run("to-services", db, options, async (work, report) => {
    const waiting = (await (await work.on(db.monolith("platform.audit_log"))).query<{ n: number }>("select count(*)::int n from platform.outbox where delivered_at is null and failed_at is null")).rows[0]!.n;
    if (waiting) throw new MoveRefused(`${waiting} messages of the monolith are still to be sent. Keep it running without visitors until none are left.`);
    const facts: Facts = { customerNames: new Map(), pinned: new Map() };
    const jobs = await work.on(db.monolith("operations.jobs")), named: { id: string; name: string; at: string }[] = [];
    for await (const page of monolithRows(jobs, "operations.jobs")) for (const { data: d } of page) if (d.customerId) named.push({ id: String(d.customerId), name: String(d.customerName), at: String(d.requestedAt) });
    for (const n of named.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) facts.customerNames.set(n.id, n.name);
    for await (const page of monolithRows(await work.on(db.monolith("inspection.jobs")), "inspection.jobs")) for (const p of page) facts.pinned.set(p.id, p.data);

    const lost: string[] = [], given = new Map<string, Set<string>>();
    for (const kind of KINDS) {
      const line = { table: kind.from, records: 0, added: 0, changed: 0 };
      for await (const page of monolithRows(await work.on(db.monolith(kind.from)), kind.from)) {
        const tables = new Map<string, { at: Row; rows: Map<string, Json> }>();
        for (const s of page) {
          const rows = kind.out(s, facts), again = kind.back(rows[0]!.row);
          if (!sameContent(again, s.data)) lost.push(`${kind.from} ${s.id}: ${differsAt(s.data, again)}`);
          for (const r of rows) {
            const id = `${r.db} ${r.table}`, t = tables.get(id) ?? tables.set(id, { at: r, rows: new Map() }).get(id)!;
            t.rows.set(r.key.split(",").map((k) => String(r.row[k])).join("\u0000"), r.row);
          }
        }
        line.records += page.length;
        if (lost.length) continue; // finish looking, so that every place is named at once
        for (const { at, rows } of tables.values()) {
          const n = await write(await work.on(db.service(at.db)), at.table, at.key, [...rows.values()]);
          const id = `${at.db} ${at.table}`, all = given.get(id) ?? given.set(id, new Set()).get(id)!;
          for (const k of rows.keys()) all.add(k);
          if (at.db === kind.own.db && at.table === kind.own.table) { line.added += n.added; line.changed += n.changed; }
        }
      }
      report.tables.push(line);
      await onlyIn(await work.on(db.service(kind.own.db)), kind.own.table, kind.id, given.get(`${kind.own.db} ${kind.own.table}`) ?? new Set(), report);
    }
    if (lost.length) throw new MoveRefused(`The services have no place for part of ${lost.length} records:\n  ${lost.slice(0, 20).join("\n  ")}`);
    // What a customer agreed to last, for bookings.
    const consents = new Map<string, Json>();
    for await (const page of monolithRows(await work.on(db.monolith("privacy.consents")), "privacy.consents")) for (const { data: d } of page) if (d.purpose === "service" && !(String(consents.get(String(d.customerId))?.updated_at ?? "") > String(d.at))) consents.set(String(d.customerId), { customer_id: d.customerId, granted: d.granted, terms_version: d.termsVersion, privacy_notice_version: d.privacyNoticeVersion, updated_at: d.at });
    await write(await work.on(db.service("inspection")), "consent_view", "customer_id", [...consents.values()]);
    for (const { db: name, table } of COPIES) await (await work.on(db.service(name))).query(`delete from ${quoted(table)} where not id = any($1)`, [[...(given.get(`${name} ${table}`) ?? [])]]);
    await logs(work, db, "to-services");
  });
}

/** After the switch, and only to go back: what was added or changed in the services, into the monolith's records. */
export function toMonolith(db: Databases, options: { dryRun?: boolean; overwrite?: boolean } = {}): Promise<Report> {
  return run("to-monolith", db, options, async (work, report) => {
    for (const [service, table] of EVENT_TABLES) {
      const n = (await (await work.on(db.service(service))).query<{ n: number }>(`select count(*)::int n from ${quoted(table)} where published_at is null`)).rows[0]!.n;
      if (n) throw new MoveRefused(`${n} events of ${service} are still to be sent. Keep the services running without visitors until none are left.`);
    }
    for (const kind of KINDS) {
      const line = { table: kind.from, records: 0, added: 0, changed: 0 }, target = await work.on(db.monolith(kind.from)), ids = new Set<string>();
      for await (const page of pages<Json>(await work.on(db.service(kind.own.db)), kind.own.table, kind.id)) {
        const n = await save(target, kind.from, page.map((r) => ({ id: String(r[kind.id]), data: kind.back(r) })));
        for (const r of page) ids.add(String(r[kind.id]));
        line.records += page.length;
        line.added += n.added;
        line.changed += n.changed;
        if (kind.from !== "operations.jobs") continue;
        const pinned = await work.on(db.monolith("inspection.jobs")), scheduled = page.filter((r) => r.address !== null && r.scheduled_at !== null);
        const before = await stored(pinned, "inspection.jobs", scheduled.map((r) => String(r.id)));
        await save(pinned, "inspection.jobs", scheduled.map((r) => {
          const job = kind.back(r);
          // The monolith writes this once and then changes only the time.
          return { id: String(r.id), data: { ...pinnedJob(job, r.address, r.checklist_id), ...before.get(String(r.id))?.data, scheduledAt: job.scheduledAt } };
        }));
      }
      report.tables.push(line);
      await onlyIn(target, kind.from, "id", ids, report);
    }
    await logs(work, db, "to-monolith");
  });
}

type Known = Map<string, { id: string; version: number; data: Json }>;
async function stored(db: PoolClient, table: string, ids: string[]): Promise<Known> {
  const { rows } = await db.query<{ id: string; version: number; data: Json }>(`select id, version, data from ${quoted(table)} where id = any($1)`, [ids]);
  return new Map(rows.map((r) => [r.id, r]));
}

/** Writes only what differs, as a new version, so a screen that was open before the move notices that the record changed. */
async function save(db: PoolClient, table: string, records: { id: string; data: Json }[]): Promise<{ added: number; changed: number }> {
  const there = await stored(db, table, records.map((r) => r.id)), at = new Date().toISOString();
  const news = records.filter((r) => !sameContent(there.get(r.id)?.data, r.data));
  return write(db, table, "id", news.map((r) => ({ id: r.id, version: (there.get(r.id)?.version ?? 0) + 1, data: r.data, updated_at: at })));
}

/** Records the target has and the source does not: named in the report, never deleted by the move. */
async function onlyIn(db: PoolClient, table: string, id: string, known: Set<string>, report: Report): Promise<void> {
  const more: string[] = [];
  for await (const page of pages<Json>(db, table, id, `"${id}"`)) for (const r of page) if (!known.has(String(r[id]))) more.push(String(r[id]));
  if (more.length) report.onlyThere.push({ table, ids: more });
}

async function logs(work: Work, db: Databases, direction: Report["direction"]): Promise<void> {
  for (const log of LOGS) {
    const mine = await work.on(db.monolith(log.from)), theirs = await work.on(db.service(log.db));
    const [from, source, to, target] = direction === "to-services" ? [mine, log.from, theirs, log.table] : [theirs, log.table, mine, log.from];
    const columns = log.columns.map((c) => `"${c}"`).join(", ");
    for (let after: string | null = null; ; ) {
      const { rows }: { rows: { r: Json }[] } = await from.query(`select to_jsonb(t) r from (select ${columns} from ${quoted(source)} where $1::text is null or id > $1::${log.serial ? "bigint" : "uuid"} order by id limit ${PAGE}) t`, [after]);
      if (!rows.length) break;
      // The services say "none" where the monolith leaves the provider, version or property of a refused question empty.
      const full = rows.map(({ r }) => (log.serial ? { ...r, provider: r.provider ?? "none", prompt_version: r.prompt_version ?? "", property_id: r.property_id ?? "" } : r));
      await to.query(`insert into ${quoted(target)} (${columns}) select ${columns} from jsonb_populate_recordset(null::${quoted(target)}, $1::jsonb) on conflict (id) do nothing`, [JSON.stringify(full)]);
      after = String(rows.at(-1)!.r.id);
    }
    if (log.serial) await to.query(`select setval(pg_get_serial_sequence($1, 'id'), greatest((select max(id) from ${quoted(target)}), 1))`, [target]);
  }
}
