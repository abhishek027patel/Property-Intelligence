// Sends the same requests to the monolith and to the microservices (through their gateway) and lists every difference in
// status, body and the headers our apps read. The monolith is what users have today, so it is right by definition.
//   MONOLITH=http://localhost:8090 SERVICES=http://localhost:8080 node compare.mjs
// Writes results/differences.md and .json. Fails when an operation differs that is not in known-differences.json, when a
// known one is gone (so the list only gets shorter), or when an implemented operation was never asked.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { implementedOps } from "./operations.mjs";
import { scenario } from "./scenario.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sides = [
  { name: "monolith", base: process.env.MONOLITH ?? "http://localhost:8090", vars: {}, names: new Map() },
  { name: "services", base: process.env.SERVICES ?? "http://localhost:8080", vars: {}, names: new Map() },
];
/** The services learn from each other through events, so an answer may need a moment. One that stays the same this long is final. */
const PATIENCE_MS = Number(process.env.PATIENCE_MS ?? 2500);
const HEADERS = ["etag", "location", "content-type", "content-disposition", "cache-control", "referrer-policy", "x-robots-tag", "x-next-cursor", "idempotent-replay", "retry-after"];

const fill = (value, vars) => JSON.parse(JSON.stringify(value).replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]).replace(/["\\]/g, "\\$&") : all)));
const pick = (body, path) => path.split(".").reduce((o, k) => o?.[k], body);

async function send(side, s) {
  const path = s.at ? s.at(side.vars) : fill(s.path, side.vars);
  const url = path.startsWith("http") ? side.base + new URL(path).pathname + new URL(path).search : side.base + path;
  const headers = { ...(s.as ? { "x-actor-role": s.as.role, "x-actor-id": s.as.id, ...(s.as.name ? { "x-actor-name": s.as.name } : {}), ...(s.as.email ? { "x-actor-email": s.as.email } : {}) } : {}),
    ...(s.method === "GET" ? {} : { "idempotency-key": s.key ?? randomUUID() }), ...(s.bytes ? { "content-type": s.type } : s.body === undefined ? {} : { "content-type": "application/json" }), ...fill(s.headers ?? {}, side.vars) };
  try {
    const res = await fetch(url, { method: s.method, headers, body: s.bytes ?? (s.body === undefined ? undefined : typeof s.body === "string" ? s.body : JSON.stringify(typeof s.body === "function" ? s.body(side.vars) : fill(s.body, side.vars))), signal: AbortSignal.timeout(30_000), redirect: "manual" });
    const raw = Buffer.from(await res.arrayBuffer());
    const text = raw.toString("utf8");
    let body = text;
    // A PDF is compared by its words: where a line breaks depends on the ids, which differ.
    if (/pdf/.test(res.headers.get("content-type") ?? "")) body = [...raw.toString("latin1").matchAll(/ Td \((.*?)\) Tj ET/g)].map((m) => m[1]).filter((l) => !/Page \d+ of \d+$/.test(l)).join(" ");
    if (/json/.test(res.headers.get("content-type") ?? "")) try { body = JSON.parse(text); } catch { /* stays text */ }
    return { status: res.status, body, headers: Object.fromEntries(HEADERS.map((h) => [h, res.headers.get(h)]).filter(([h, v]) => v !== null && !(h === "etag" && v.startsWith("W/")))) };
  } catch (error) {
    return { status: 0, body: String(error), headers: {} };
  }
}

/** Ids, addresses and times of the moment differ on every run; what they stand for must not. */
function plain(side, value, key = "") {
  if (Array.isArray(value)) return value.map((v) => plain(side, v, key));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([k]) => k !== "correlationId" && k !== "instance").map(([k, v]) => [plain(side, k), plain(side, v, k)]));
  if (key === "medianLatencyMs" && typeof value === "number") return "<milliseconds>";
  if (typeof value !== "string") return value;
  let s = value;
  for (const [id, name] of [...side.names].sort((a, b) => b[0].length - a[0].length)) s = s.replaceAll(id, `<${name}>`);
  s = s.replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)/g, (t) => { const at = Date.parse(t); const days = Math.round((at - Date.now()) / 86_400_000); return Math.abs(at - Date.now() - days * 86_400_000) < 3_600_000 && (!days || /\.\d/.test(t)) ? (days ? `<now and ${days} days>` : "<now>") : new Date(at).toISOString(); });
  s = s.replace(/\/shared\/passport\/[\w-]{43}$/, "/shared/passport/<secret>");
  if (/^https?:\/\/.*\/v1\/storage\/objects\//.test(s)) return "<upload link>";
  return s.replace(/\b([A-Z]{2,5}-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, "$1<uuid>").replace(/\b([A-Z]{2,5}-)?[0-9a-f]{32}\b/g, "$1<uuid>").replace(/\bJOB-[0-9A-Z]{4,}\b/g, "JOB-<n>").replace(/\bPI-IND-20\d\d-(?!000184)\d{6}\b/g, "PI-<n>");
}

/** For lists whose order is by chance on both sides. */
const sorted = (v) => Array.isArray(v) ? v.map(sorted).sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1)) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;

const show = (v) => { const s = JSON.stringify(v); return s === undefined ? "nothing" : s.length > 160 ? `${s.slice(0, Number(process.env.SHOW ?? 160))}…` : s; };
function diff(a, b, path, out) {
  if (out.size > 40) return;
  if (typeof a === "string" && typeof b === "string" && a !== b && a.includes("\r\n") && b.includes("\r\n")) return diff(a.split("\r\n"), b.split("\r\n"), path, out);
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.set(`${path}: number of entries`, `${a.length} → ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff(a[i], b[i], `${path}[]`, out);
  } else if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if ((a[k] ?? null) === null && (b[k] ?? null) === null) continue; // our apps read "null" and "left out" alike
      if (!(k in b)) out.set(`${path}.${k}`, `${show(a[k])} → missing`);
      else if (!(k in a)) out.set(`${path}.${k}`, `not there → ${show(b[k])}`);
      else diff(a[k], b[k], `${path}.${k}`, out);
    }
  } else if (a !== b) out.set(path, `${show(a)} → ${show(b)}`);
}
/** A refused form: the apps show our title and mark the fields. The words of each field come from the language's own checker. */
const refused = (v) => v?.type?.endsWith?.("/validation") && Array.isArray(v.errors) ? { ...v, errors: [...new Set(v.errors.map((e) => String(e.field).split(".")[0]))].sort() } : v;
/** Known: { "GET /path": "why" } for the whole operation, or { "GET /path": { "body.part": "why" } } for one part of the answer. */
const knownFile = join(here, "known-differences.json");
const known = existsSync(knownFile) ? JSON.parse(readFileSync(knownFile, "utf8")) : {};
const used = new Set();
function withoutKnown(op, d) {
  for (const key of [...d.keys()]) {
    const part = typeof known[op] === "string" ? "" : Object.keys(known[op] ?? {}).find((p) => key === p || key.startsWith(`${p}.`) || key.startsWith(`${p}[`) || key.startsWith(`${p}:`));
    if (part === undefined) continue;
    used.add(`${op} ${part}`);
    d.delete(key);
  }
  return d;
}

function compare(s, a, b) {
  const out = new Map();
  if (a.status !== b.status) out.set("status", `${a.status} → ${b.status} ${a.status < 400 || b.status < 400 ? show(plain(sides[1], b.body)) : ""}`.trim());
  else if (s.loose) { /* only the status */ }
  else {
    const order = s.anyOrder ? sorted : (v) => v;
    diff(order(refused(plain(sides[0], a.body))), order(refused(plain(sides[1], b.body))), "body", out);
    const head = (r, side) => Object.fromEntries(Object.entries(r.headers).map(([k, v]) => [k, k === "x-next-cursor" ? "<cursor>" : k === "content-type" ? v.split(";")[0].trim() : plain(side, v)]));
    diff(head(a, sides[0]), head(b, sides[1]), "headers", out);
  }
  return out;
}

const ops = implementedOps();
const matcher = ops.map((op) => { const [method, path] = op.split(" "); return { op, method, rx: new RegExp(`^${path.split(/\{[^}]+\}/).map((p) => p.replace(/[.*+?^$()[\]{}|\\]/g, "\\$&")).join("[^/]+")}$`) }; });
const seen = new Map(ops.map((op) => [op, { steps: 0, differences: [] }]));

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
process.exit(fresh.length || gone.length || untested.length ? 1 : 0);
