// Parity check: which OpenAPI operations each microservice implements, and where the gateway sends them.
// Fails (exit 1) on any routing that would 404 or split data: see the rules in routes.json ($comment).
// Operations no service implements yet are reported as "monolith" (the gateway's strangler route) — not a failure.
// Usage: node backend/microservices/scripts/parity.mjs [--markdown]
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const contractPath = join(root, "..", "contracts", "openapi", "property-intelligence.v1.yaml");
const METHODS = ["get", "post", "put", "patch", "delete"];

function walk(dir, pred, out = []) {
  for (const name of readdirSync(dir)) {
    if (["node_modules", "target", "dist", ".pytest_cache", "__pycache__", "bin", "obj", "tests", "test"].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, pred, out);
    else if (pred(p)) out.push(p);
  }
  return out;
}

/** Operations that the contract gives no sign-in (security: []). */
const openOps = [];

/** "GET /v1/x/{a}" for every contract operation. */
function contractOps() {
  const ops = [];
  let inPaths = false, current = null;
  for (const line of readFileSync(contractPath, "utf8").split("\n")) {
    if (/^\S/.test(line)) { inPaths = line.startsWith("paths:"); current = null; continue; }
    if (!inPaths) continue;
    const p = /^ {2}(\/\S*):\s*$/.exec(line);
    if (p) { current = p[1]; continue; }
    const m = /^ {4}([a-z]+):/.exec(line);
    if (current && m && METHODS.includes(m[1])) ops.push(`${m[1].toUpperCase()} ${current}`);
    if (line.includes("security: []")) openOps.push(ops.at(-1));
  }
  return ops;
}

const norm = (path) => path.replace(/\{[^}]+\}/g, "{}").replace(/<[^>]+>/g, "{}").replace(/:[A-Za-z_]+/g, "{}").replace(/\/+$/, "") || "/";

/** Routes per service, read from the source (Spring, Django, FastAPI, Express/Node http). */
function serviceRoutes() {
  const services = {};
  const add = (svc, method, path) => (services[svc] ??= new Set()).add(`${method.toUpperCase()} ${norm(path.startsWith("/") ? path : `/${path}`)}`);
  for (const svc of ["property-service", "inspection-service"]) {
    for (const f of walk(join(root, svc, "src", "main"), (p) => p.endsWith(".java"))) {
      const src = readFileSync(f, "utf8");
      const base = /@RequestMapping\(\s*"([^"]*)"\s*\)\s*(?:public\s+)?(?:final\s+)?class/.exec(src)?.[1] ?? "";
      for (const m of src.matchAll(/@(Get|Post|Put|Patch|Delete)Mapping\(\s*(?:value\s*=\s*|path\s*=\s*)?"([^"]*)"/g)) add(svc, m[1], base + m[2]);
    }
  }
  for (const f of walk(join(root, "document-service"), (p) => p.endsWith("urls.py"))) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/path\(\s*"([^"]*)"\s*,\s*([\w.]+)/g)) {
      if (m[1] === "" || m[2].startsWith("include")) continue;
      // Django views declare their methods with @api_view([...]) next to the function.
      const view = m[2].split(".").pop();
      const views = walk(join(root, "document-service"), (p) => p.endsWith("views.py")).map((v) => readFileSync(v, "utf8")).join("\n");
      const decl = new RegExp(`@api_view\\(\\[([^\\]]*)\\]\\)\\s*(?:@[^\\n]*\\n\\s*)*def ${view}\\b`).exec(views);
      const methods = decl ? [...decl[1].matchAll(/"(\w+)"/g)].map((x) => x[1]) : ["GET"];
      for (const method of methods) add("document-service", method, m[1]);
    }
  }
  for (const svc of ["evidence-service", "ai-service"]) {
    for (const f of walk(join(root, svc, "app"), (p) => p.endsWith(".py"))) {
      for (const m of readFileSync(f, "utf8").matchAll(/@(?:app|router)\.(get|post|put|patch|delete)\(\s*"([^"]+)"/g)) add(svc, m[1], m[2]);
    }
  }
  for (const f of walk(join(root, "notification-service", "src"), (p) => p.endsWith(".ts"))) {
    for (const m of readFileSync(f, "utf8").matchAll(/route\(\s*"(GET|POST|PUT|PATCH|DELETE)"\s*,\s*"([^"]+)"/g)) add("notification-service", m[1], m[2]);
  }
  // These run the monolith's own modules (ADR-006); their app.ts says which.
  const monolith = join(root, "..", "monolith", "src");
  for (const service of ["design-service", "account-service"]) {
    const app = readFileSync(join(root, service, "src", "app.ts"), "utf8");
    for (const m of app.matchAll(/^import \{ [^}]*Router[^}]* \} from "[./]+\/monolith\/src\/(modules\/[^"]+)";$/gm)) {
      const src = readFileSync(join(monolith, m[1]), "utf8"), base = /path = "(\/v1\/[^"]+)"/.exec(src)?.[1] ?? "";
      for (const r of src.matchAll(/router\.(get|post|put|patch|delete)\((?:"([^"]+)"|path\b|`\$\{path\}([^`]*)`)/g)) add(service, r[1], r[2] ?? base + (r[3] ?? ""));
    }
  }
  for (const f of walk(join(root, "gateway"), (p) => p.endsWith(".cs"))) {
    for (const m of readFileSync(f, "utf8").matchAll(/app\.Map(Get|Post|Put|Patch|Delete)\(\s*"([^"]+)"/g)) add("gateway", m[1], m[2]);
  }
  return services;
}

/** YARP routes in order: [{ cluster, pattern(RegExp), order }]. */
function gatewayRoutes() {
  const cfg = JSON.parse(readFileSync(join(root, "gateway", "appsettings.json"), "utf8")).ReverseProxy;
  const clusters = Object.fromEntries(Object.entries(cfg.Clusters).map(([k, v]) => [k, Object.values(v.Destinations)[0].Address]));
  return Object.entries(cfg.Routes)
    .map(([name, r]) => {
      // Split on placeholders, escape every literal piece, then join with the placeholder patterns.
      const rx = "^" + r.Match.Path.split(/(\{\*\*[^}]+\}|\{[^}]+\})/).map((part) => (part.startsWith("{**") ? ".*" : part.startsWith("{") ? "[^/]+" : escapeRegex(part))).join("") + "$";
      return { name, cluster: r.ClusterId, address: clusters[r.ClusterId], order: r.Order ?? 0, rx: new RegExp(rx), methods: r.Match.Methods ?? null };
    })
    .sort((a, b) => a.order - b.order);
}

/** Escapes every regular-expression metacharacter, backslash included. */
function escapeRegex(text) {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
}

const SERVICE_BY_PORT = { 8081: "property-service", 8082: "inspection-service", 8083: "document-service", 8084: "evidence-service", 8085: "ai-service", 8086: "notification-service", 8087: "design-service", 8088: "account-service", 8080: "monolith" };

// The gateway maps the platform endpoints only once that group is live (gen-gateways writes Platform.Live).
const platformLive = JSON.parse(readFileSync(join(root, "gateway", "appsettings.json"), "utf8")).Platform?.Live === true;

const ops = contractOps();
const services = serviceRoutes();
const routes = gatewayRoutes();
const spec = JSON.parse(readFileSync(join(root, "routes.json"), "utf8"));
const CLUSTER_SERVICE = { property: "property-service", inspection: "inspection-service", documents: "document-service", evidence: "evidence-service", ai: "ai-service", notifications: "notification-service", design: "design-service", accounts: "account-service", gateway: "gateway" };
const plan = new Map(spec.operations.map((o) => [o.op, o]));
const errors = [];
const isLive = (group) => spec.groups[group]?.live === true;

for (const o of spec.operations) {
  if (!ops.includes(o.op)) errors.push(`routes.json plans ${o.op}, which is not in the contract`);
  if (!spec.groups[o.group]) errors.push(`${o.op}: unknown group ${o.group}`);
  if (!CLUSTER_SERVICE[o.cluster]) errors.push(`${o.op}: unknown cluster ${o.cluster}`);
}
for (const [name, g] of Object.entries(spec.groups)) {
  for (const r of g.reads) if (!spec.groups[r]) errors.push(`group ${name} reads unknown group ${r}`);
  if (!g.live) continue;
  // Neither side publishes to the other yet, so live data must only be read by live groups, and the other way round.
  for (const r of g.reads.filter((r) => !isLive(r))) errors.push(`group ${name} is live but reads ${r}, which is still on the monolith`);
  for (const [other, og] of Object.entries(spec.groups)) {
    if (!og.live && og.reads.includes(name)) errors.push(`group ${name} is live but ${other} (still on the monolith) reads its data`);
  }
}

// The gateway must let through exactly what the contract leaves open, or a shared link asks for a sign-in (or worse, the reverse).
const openPaths = new RegExp(/publicPaths = new Regex\(@"([^"]+)"/.exec(readFileSync(join(root, "gateway", "Program.cs"), "utf8"))[1]);
for (const op of ops.filter((o) => o.includes(" /v1/"))) {
  const open = openPaths.test(op.split(" ")[1].replace(/\{[^}]+\}/g, "x1").replace("/webhooks/x1", "/webhooks/razorpay"));
  if (open !== openOps.includes(op)) errors.push(`${op}: the contract ${open ? "needs a sign-in, the gateway asks for none" : "is open, the gateway asks for a sign-in"}`);
}

const rows = [];
for (const op of ops) {
  const [method, path] = op.split(" ");
  const sample = path.replace(/\{[^}]+\}/g, "x1");
  const planned = plan.get(op) ?? null;
  const owner = planned ? CLUSTER_SERVICE[planned.cluster] : null;
  const implementedBy = Object.entries(services).filter(([, set]) => set.has(`${method} ${norm(path)}`)).map(([s]) => s);
  const local = implementedBy.includes("gateway") && platformLive;
  const route = local ? null : routes.find((r) => r.rx.test(sample) && (!r.methods || r.methods.includes(method)));
  const target = local ? "gateway" : route ? SERVICE_BY_PORT[new URL(route.address).port] ?? route.cluster : "none";
  const done = owner !== null && implementedBy.includes(owner);
  const live = planned !== null && isLive(planned.group);
  // Health probes are answered by each process itself and never routed.
  if (/^GET \/(healthz|readyz)$/.test(op)) continue;
  if (!planned) errors.push(`${op} is not planned in routes.json`);
  if (live && !done) errors.push(`${op}: group ${planned.group} is live but ${owner} does not implement it`);
  if (live && target !== owner) errors.push(`${op}: group ${planned.group} is live but the gateway sends it to ${target} (run gen-gateways.mjs)`);
  if (!live && target !== "monolith" && target !== "none") errors.push(`${op}: the gateway sends it to ${target}, but group ${planned?.group ?? "?"} is not live`);
  rows.push({ op, group: planned?.group ?? "—", owner: owner ?? "—", done, target });
}

const groups = Object.entries(spec.groups).map(([name, g]) => {
  const mine = rows.filter((r) => r.group === name);
  return { name, live: g.live, done: mine.filter((r) => r.done).length, total: mine.length };
});
if (process.argv.includes("--implemented")) {
  console.log(JSON.stringify(rows.filter((r) => r.done).map((r) => r.op)));
  process.exit(0);
}
if (process.argv.includes("--markdown")) {
  console.log(`| Group | Live | Implemented |\n|---|---|---|`);
  for (const g of groups) console.log(`| ${g.name} | ${g.live ? "yes" : "no"} | ${g.done} / ${g.total} |`);
  console.log(`\n| Operation | Group | Owner | Implemented | Gateway sends it to |\n|---|---|---|---|---|`);
  for (const r of rows) console.log(`| \`${r.op}\` | ${r.group} | ${r.owner} | ${r.done ? "yes" : "no"} | ${r.target} |`);
}
const implemented = rows.filter((r) => r.done).length;
const served = rows.filter((r) => r.target !== "monolith" && r.target !== "none").length;
console.log(`\n${implemented} of ${rows.length} operations implemented by their target service; ${served} served by services, the rest by the monolith (health probes excluded).`);
console.log(groups.map((g) => `  ${g.name}${g.live ? " (live)" : ""}: ${g.done}/${g.total}`).join("\n"));
for (const e of errors) console.log(`ERROR: ${e}`);
process.exit(errors.length ? 1 : 0);
