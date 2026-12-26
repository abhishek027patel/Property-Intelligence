import type { Pool } from "pg";
import type { Device } from "./domain/mobile.ts";

export type Stored = { data: Device; version: number };

/** The devices people sign in on. A save with an old version is refused (false), so two changes at once cannot undo each other. */
export interface DeviceStore {
  readonly provider: string;
  get(id: string): Promise<Stored | null>;
  find(userId: string, installationId: string, app: string): Promise<Stored | null>;
  ofUser(userId: string): Promise<Stored[]>;
  withToken(pushToken: string): Promise<Stored[]>;
  /** Version 0 adds the device; a person has each installation of an app once. */
  save(device: Device, version: number): Promise<boolean>;
}

/** Development and tests only: gone after a restart. */
export class MemoryDevices implements DeviceStore {
  readonly provider = "memory";
  private rows = new Map<string, Stored>();

  async get(id: string) { return this.rows.get(id) ?? null; }
  async find(userId: string, installationId: string, app: string) {
    return [...this.rows.values()].find(({ data: d }) => d.userId === userId && d.installationId === installationId && d.app === app) ?? null;
  }
  async withToken(pushToken: string) { return [...this.rows.values()].filter((r) => r.data.pushToken === pushToken); }
  async ofUser(userId: string) { return [...this.rows.values()].filter((r) => r.data.userId === userId); }
  async save(device: Device, version: number) {
    const same = await this.find(device.userId, device.installationId, device.app);
    if ((this.rows.get(device.id)?.version ?? 0) !== version || (same && same.data.id !== device.id)) return false;
    this.rows.set(device.id, { data: device, version: version + 1 });
    return true;
  }
}

const TABLE = `create table if not exists devices (
  id text primary key,
  user_id text not null,
  installation_id text not null,
  app text not null,
  body jsonb not null,
  version integer not null,
  unique (user_id, installation_id, app)
)`;

export class PgDevices implements DeviceStore {
  readonly provider = "postgres";
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  /** Creates the table; tries again while the database is still starting. */
  async prepare(tries = 30, pauseMs = 2000): Promise<void> {
    for (let n = 1; ; n++) {
      try {
        await this.pool.query(TABLE);
        return;
      } catch (error) {
        if (n >= tries) throw error;
        await new Promise((next) => setTimeout(next, pauseMs));
      }
    }
  }

  private async rows(where: string, values: string[]): Promise<Stored[]> {
    const { rows } = await this.pool.query<{ body: Device; version: number }>(`select body, version from devices where ${where}`, values);
    return rows.map((r) => ({ data: r.body, version: r.version }));
  }

  async get(id: string) { return (await this.rows("id = $1", [id]))[0] ?? null; }
  async find(userId: string, installationId: string, app: string) { return (await this.rows("user_id = $1 and installation_id = $2 and app = $3", [userId, installationId, app]))[0] ?? null; }
  async withToken(pushToken: string) { return this.rows("body->>'pushToken' = $1", [pushToken]); }
  async ofUser(userId: string) { return this.rows("user_id = $1", [userId]); }
  async save(d: Device, version: number) {
    const values = [d.id, d.userId, d.installationId, d.app, JSON.stringify(d)];
    const result = version === 0
      ? await this.pool.query("insert into devices (id, user_id, installation_id, app, body, version) values ($1, $2, $3, $4, $5, 1) on conflict do nothing", values)
      : await this.pool.query("update devices set user_id = $2, installation_id = $3, app = $4, body = $5, version = version + 1 where id = $1 and version = $6", [...values, version]);
    return result.rowCount === 1;
  }
}
