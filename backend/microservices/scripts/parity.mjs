// Parity check: which OpenAPI operations each microservice implements, and where the gateway sends them.
// Fails (exit 1) if the gateway routes an operation to a service that does not implement it (a guaranteed 404).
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

const SERVICE_BY_PORT = { 8081: "property-service", 8082: "inspection-service", 8083: "document-service", 8084: "evidence-service", 8085: "ai-service", 8086: "notification-service", 8080: "monolith" };

const ops = contractOps();
const services = serviceRoutes();
const routes = gatewayRoutes();
const rows = [];
let problems = 0;
for (const op of ops) {
  const [method, path] = op.split(" ");
  const sample = path.replace(/\{[^}]+\}/g, "x1");
  const implementedBy = Object.entries(services).filter(([, set]) => set.has(`${method} ${norm(path)}`)).map(([s]) => s);
  const local = implementedBy.includes("gateway");
  const route = local ? null : routes.find((r) => r.rx.test(sample) && (!r.methods || r.methods.includes(method)));
  const target = local ? "gateway" : route ? SERVICE_BY_PORT[new URL(route.address).port] ?? route.cluster : "none";
  const ok = target === "monolith" || target === "none" ? implementedBy.length === 0 : implementedBy.includes(target);
  if (!ok) problems++;
  rows.push({ op, target, implementedBy: implementedBy.join(", ") || "—", ok });
}
const byService = rows.reduce((acc, r) => ((acc[r.target] = (acc[r.target] ?? 0) + 1), acc), {});
const inServices = rows.filter((r) => r.target !== "monolith" && r.target !== "none" && r.ok).length;

if (process.argv.includes("--markdown")) {
  console.log(`| Operation | Gateway sends it to | Implemented by |\n|---|---|---|`);
  for (const r of rows) console.log(`| \`${r.op}\` | ${r.ok ? "" : "❌ "}${r.target} | ${r.implementedBy} |`);
}
console.log(`\n${inServices} of ${ops.length} operations served by microservices; ${byService.monolith ?? 0} still by the monolith (strangler route); ${byService.none ?? 0} unrouted.`);
console.log(Object.entries(byService).sort().map(([k, v]) => `  ${k}: ${v}`).join("\n"));
for (const r of rows.filter((x) => !x.ok)) console.log(`ROUTING ERROR: ${r.op} → ${r.target}, implemented by ${r.implementedBy}`);
process.exit(problems ? 1 : 0);
