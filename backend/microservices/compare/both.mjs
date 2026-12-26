// What compare.mjs and rehearse.mjs share: the two sides, asking both the same, and what counts as a difference.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const here = dirname(fileURLToPath(import.meta.url));
export const sides = [
  { name: "monolith", base: process.env.MONOLITH ?? "http://localhost:8090", vars: {}, names: new Map() },
  { name: "services", base: process.env.SERVICES ?? "http://localhost:8080", vars: {}, names: new Map() },
];
/** The services learn from each other through events, so an answer may need a moment. One that stays the same this long is final. */
export const PATIENCE_MS = Number(process.env.PATIENCE_MS ?? 2500);
const HEADERS = ["etag", "location", "content-type", "content-disposition", "cache-control", "referrer-policy", "x-robots-tag", "x-next-cursor", "idempotent-replay", "retry-after"];

export const fill = (value, vars) => JSON.parse(JSON.stringify(value).replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]).replace(/["\\]/g, "\\$&") : all)));
export const pick = (body, path) => path.split(".").reduce((o, k) => o?.[k], body);

export async function send(side, s) {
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

/** After a move both sides have the same records, so their ids must be the same too. */
export const mode = { exact: false };

/** Ids, addresses and times of the moment differ on every run; what they stand for must not. */
export function plain(side, value, key = "") {
  if (Array.isArray(value)) return value.map((v) => plain(side, v, key));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([k]) => k !== "correlationId" && k !== "instance").map(([k, v]) => [plain(side, k), plain(side, v, k)]));
  if (key === "medianLatencyMs" && typeof value === "number") return "<milliseconds>";
  if (typeof value !== "string") return value;
  let s = value;
  for (const [id, name] of [...side.names].sort((a, b) => b[0].length - a[0].length)) s = s.replaceAll(id, `<${name}>`);
  s = s.replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)/g, (t) => { const at = Date.parse(t); const days = Math.round((at - Date.now()) / 86_400_000); return Math.abs(at - Date.now() - days * 86_400_000) < 3_600_000 && (!days || /\.\d/.test(t)) ? (days ? `<now and ${days} days>` : "<now>") : new Date(at).toISOString(); });
  s = s.replace(/\/shared\/passport\/[\w-]{43}$/, "/shared/passport/<secret>");
  if (/^https?:\/\/.*\/v1\/storage\/objects\//.test(s)) return "<upload link>";
  if (mode.exact) return s;
  return s.replace(/\b([A-Z]{2,5}-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, "$1<uuid>").replace(/\b([A-Z]{2,5}-)?[0-9a-f]{32}\b/g, "$1<uuid>").replace(/\bJOB-[0-9A-Z]{4,}\b/g, "JOB-<n>").replace(/\bPI-IND-20\d\d-(?!000184)\d{6}\b/g, "PI-<n>");
}

/** For lists whose order is by chance on both sides. */
const sorted = (v) => Array.isArray(v) ? v.map(sorted).sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1)) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;

export const show = (v) => { const s = JSON.stringify(v); return s === undefined ? "nothing" : s.length > 160 ? `${s.slice(0, Number(process.env.SHOW ?? 160))}…` : s; };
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
export const known = existsSync(knownFile) ? JSON.parse(readFileSync(knownFile, "utf8")) : {};
export const used = new Set();
export function withoutKnown(op, d) {
  for (const key of [...d.keys()]) {
    const part = typeof known[op] === "string" ? "" : Object.keys(known[op] ?? {}).find((p) => key === p || key.startsWith(`${p}.`) || key.startsWith(`${p}[`) || key.startsWith(`${p}:`));
    if (part === undefined) continue;
    used.add(`${op} ${part}`);
    d.delete(key);
  }
  return d;
}

export function compare(s, a, b) {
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
