import pg from "pg";
import { AREA_OF, SERVICES } from "./databases.ts";
import { MoveRefused, toMonolith, toServices, type Databases } from "./move.ts";
import type { Service } from "./tables.ts";

/**
 *   pnpm --filter @pi/data-move move to-services [--dry-run]     monolith → services, before a switch
 *   pnpm --filter @pi/data-move move to-monolith [--dry-run]     services → monolith, to go back after one
 *
 * MONOLITH_DATABASE_URL, or MONOLITH_DATABASE_URL_<AREA> as the monolith has them; SERVICES_DATABASE_URL with {name} where the
 * database's name goes, or SERVICES_DATABASE_URL_<NAME>. See docs/architecture/microservices-switch.md first.
 */
const [direction, ...flags] = process.argv.slice(2), env = (name: string) => process.env[name]?.trim() || null;
const unknown = flags.filter((f) => f !== "--dry-run" && f !== "--overwrite");
if ((direction !== "to-services" && direction !== "to-monolith") || unknown.length) {
  console.error("Say to-services or to-monolith; --dry-run changes nothing.");
  process.exit(2);
}
const pools = new Map<string, pg.Pool>();
function pool(url: string | null, setting: string): pg.Pool {
  if (!url) throw new MoveRefused(`${setting} is not set.`);
  return pools.get(url) ?? pools.set(url, new pg.Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 5000 })).get(url)!;
}
const databases: Databases = {
  monolith: (table) => { const area = AREA_OF[table.split(".")[0]!]!.toUpperCase(); return pool(env(`MONOLITH_DATABASE_URL_${area}`) ?? env("MONOLITH_DATABASE_URL"), `MONOLITH_DATABASE_URL_${area}`); },
  service: (name: Service) => pool(env(`SERVICES_DATABASE_URL_${name.toUpperCase()}`) ?? env("SERVICES_DATABASE_URL")?.replace("{name}", SERVICES[name]) ?? null, `SERVICES_DATABASE_URL_${name.toUpperCase()}`),
};
try {
  const options = { dryRun: flags.includes("--dry-run"), overwrite: flags.includes("--overwrite") };
  const report = await (direction === "to-services" ? toServices : toMonolith)(databases, options);
  console.table(report.tables);
  for (const o of report.onlyThere) console.log(`Only on the other side, left as it is: ${o.table} ${o.ids.slice(0, 10).join(", ")}${o.ids.length > 10 ? ` and ${o.ids.length - 10} more` : ""}`);
  console.log(`${report.dryRun ? "Tried, nothing was changed" : "Done"} in ${report.seconds} s.`);
} catch (error) {
  console.error(error instanceof MoveRefused ? `Nothing was changed. ${error.message}` : error);
  process.exitCode = 1;
} finally {
  await Promise.all([...pools.values()].map((p) => p.end()));
}
