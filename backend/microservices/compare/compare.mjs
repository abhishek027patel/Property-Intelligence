// Sends the same requests to the monolith and to the microservices (through their gateway) and lists every difference in
// status, body and the headers our apps read. The monolith is what users have today, so it is right by definition.
//   MONOLITH=http://localhost:8090 SERVICES=http://localhost:8080 node compare.mjs
// Writes results/differences.md and .json. Fails when an operation differs that is not in known-differences.json, when a
// known one is gone (so the list only gets shorter), or when an implemented operation was never asked.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compare, fill, here, known, PATIENCE_MS, pick, send, show, sides, used, withoutKnown } from "./both.mjs";
import { implementedOps } from "./operations.mjs";
import { rehearse } from "./rehearse.mjs";
import { scenario } from "./scenario.mjs";

const ops = implementedOps();
const matcher = ops.map((op) => { const [method, path] = op.split(" "); return { op, method, rx: new RegExp(`^${path.split(/\{[^}]+\}/).map((p) => p.replace(/[.*+?^$()[\]{}|\\]/g, "\\$&")).join("[^/]+")}$`) }; });
const seen = new Map(ops.map((op) => [op, { steps: 0, differences: [] }]));

const reads = new Map();

async function step(name, s) {
  const [method, path] = name.split(/ (.*)/);
  const st = { ...s, method, path };
  const bare = fill(path, sides[0].vars).replace(/^https?:\/\/[^/]+/, "").split("?")[0];
  const op = matcher.find((m) => m.method === method && m.rx.test(bare))?.op;
  if (!op) throw new Error(`${name} is not an operation that a service implements`);
  const a = await send(sides[0], st);
  const stop = Date.now() + 6 * PATIENCE_MS;
  let until = Date.now() + PATIENCE_MS, last = "";
  let b = await send(sides[1], st), d;
  const remember = () => { for (const [r, side] of [[a, sides[0]], [b, sides[1]]]) for (const [k, p] of Object.entries(s.save ?? {})) { const v = p.startsWith("header:") ? r.headers[p.slice(7)] : pick(r.body, p); if (v !== undefined && v !== null) { side.vars[k] = v; if (typeof v === "string" && v.length > 5 && !v.includes("/") && !p.startsWith("header:")) side.names.set(v, k); } } };
  remember();
  while ((d = withoutKnown(op, compare(s, a, b))).size && (JSON.stringify([...d]) === last || ((last = JSON.stringify([...d])), (until = Date.now() + PATIENCE_MS))) && Date.now() < until && Date.now() < stop && (method === "GET" || b.status >= 400)) {
    await new Promise((r) => setTimeout(r, 500));
    b = await send(sides[1], st);
    remember();
  }
  // Asked again after the records were moved (rehearse.mjs). A shared Passport counts its visitors, so asking changes it.
  const read = s.at ? "" : fill(path, sides[0].vars);
  if (method === "GET" && a.status === 200 && read.startsWith("/v1/") && !read.startsWith("/v1/shared/")) reads.set(`${read} ${s.as?.id ?? ""}`, { op, path: read, as: s.as, anyOrder: s.anyOrder, loose: s.loose });
  const entry = seen.get(op);
  entry.steps++;
  if (d.size) entry.differences.push({ step: s.note ?? name, as: s.as?.role ?? null, status: a.status, differences: Object.fromEntries(d) });
  if (a.status !== (s.expect ?? a.status)) console.log(`NOTE  ${name} (${s.note ?? ""}): the monolith answered ${a.status}, the scenario expected ${s.expect}: ${show(a.body)}`);
  process.stdout.write(d.size ? "x" : ".");
}

for (const side of sides) for (let i = 0; ; i++) {
  if (await fetch(`${side.base}/healthz`).then((r) => r.ok, () => false)) break;
  if (i > 90) throw new Error(`${side.name} did not start at ${side.base}`);
  await new Promise((r) => setTimeout(r, 1000));
}
// The gateway is up before the services behind it: each must answer once. Asked rarely, or the
// gateway counts the refusals and rests the service just when it is ready. One that does not start is reported at the end.
const each = [["operations", "/v1/ops/jobs"], ["operations", "/v1/admin/properties"], ["qa", "/v1/admin/documents"], ["platform_admin", "/v1/admin/ai-usage"], ["operations", "/v1/admin/jobs/JOB-0/evidence"]];
for (const [role, path] of each) for (let i = 0; i < 12; i++) {
  if (await fetch(sides[1].base + path, { headers: { "x-actor-role": role, "x-actor-id": "compare" } }).then((r) => r.status < 500, () => false)) break;
  await new Promise((r) => setTimeout(r, 10_000));
}
await scenario(step, sides);
console.log();

const differing = [...seen].filter(([, e]) => e.differences.length), untested = [...seen].filter(([, e]) => !e.steps).map(([op]) => op);
const md = [`# Monolith and microservices compared`, ``, `${ops.length} operations implemented by a service: ${ops.length - differing.length - untested.length} the same, ${differing.length} different, ${untested.length} not asked. Known and explained: ${used.size}.`, ``];
for (const [op, e] of differing) {
  md.push(`## ${op}`);
  for (const x of e.differences) md.push(`- ${x.step}${x.as ? ` (${x.as})` : ""}, monolith ${x.status}`, ...Object.entries(x.differences).map(([p, v]) => `  - \`${p}\`: ${v}`));
  md.push("");
}
if (untested.length) md.push("## Not asked", ...untested.map((op) => `- ${op}`));
mkdirSync(join(here, "results"), { recursive: true });
writeFileSync(join(here, "results", "differences.md"), `${md.join("\n")}\n`);
writeFileSync(join(here, "results", "differences.json"), JSON.stringify(Object.fromEntries(differing), null, 1));
console.log(md.join("\n"));
const fresh = differing.map(([op]) => op);
const gone = Object.entries(known).flatMap(([op, why]) => (typeof why === "string" ? [""] : Object.keys(why)).map((part) => `${op} ${part}`)).filter((k) => !used.has(k));
for (const op of fresh) console.log(`NEW DIFFERENCE  ${op}`);
for (const op of gone) console.log(`NO LONGER DIFFERENT, remove it from known-differences.json  ${op}`);
for (const op of untested) console.log(`NOT ASKED  ${op}`);
const same = !fresh.length && !gone.length && !untested.length;
if (same && process.argv.includes("--rehearse")) console.log("\n# Rehearsal of the switch, and of going back\n");
process.exit(same && (!process.argv.includes("--rehearse") || (await rehearse([...reads.values()]))) ? 0 : 1);
