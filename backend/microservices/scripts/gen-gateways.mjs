// Writes the YARP routes (gateway/appsettings.json) and the Kong services (gateway-kong/kong.yml) from routes.json.
// CI runs this and fails if either file changes, so the two gateways always route the same way.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const spec = JSON.parse(readFileSync(join(root, "routes.json"), "utf8"));
// Only operations of live groups leave the monolith; the gateway serves "gateway" operations itself.
const live = spec.operations
  .filter((o) => spec.groups[o.group]?.live === true && o.cluster !== "gateway")
  .map((o) => {
    const [method, path] = o.op.split(" ");
    return { cluster: o.cluster, method, path };
  });
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const routeName = (r) => `${r.cluster}-${r.method.toLowerCase()}-${slug(r.path)}`;

/* ---- YARP ---- */
const appPath = join(root, "gateway", "appsettings.json");
const app = JSON.parse(readFileSync(appPath, "utf8"));
const routes = {};
for (const r of live) {
  routes[routeName(r)] = { ClusterId: r.cluster, Order: 10, Match: { Path: r.path, Methods: [r.method] } };
}
routes[spec.fallback] = { ClusterId: spec.fallback, Order: 100, Match: { Path: "/v1/{**rest}" } };
app.ReverseProxy.Routes = routes;
// The gateway serves the platform group itself (/v1/me, the audit log) and records writes only once it is live.
app.Platform = { Live: spec.groups.platform?.live === true };
// Time limit and circuit breaker (SSOT 74): a service that sends nothing for TIME_LIMIT_S is given up (its own calls to
// others take 60 s at most), and one that does not answer half of the requests is left alone for 30 seconds.
const TIME_LIMIT_S = 75;
const clock = (s) => `00:0${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
app.ReverseProxy.Clusters = Object.fromEntries(
  Object.entries(spec.clusters).map(([name, c]) => [name, {
    HttpRequest: { ActivityTimeout: clock(TIME_LIMIT_S) },
    HealthCheck: { AvailableDestinationsPolicy: "HealthyAndUnknown", Passive: { Enabled: true, Policy: "TransportFailureRate", ReactivationPeriod: clock(30) } },
    Destinations: { d1: { Address: `http://localhost:${c.localPort ?? c.port}` } },
  }]),
);
writeFileSync(appPath, `${JSON.stringify(app, null, 2)}\n`);

/* ---- Kong ---- */
/** Escapes regular-expression metacharacters, backslash included. */
const escapeRegex = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
const pattern = (path) => path.split(/(\{[^}]+\})/).map((part) => (part.startsWith("{") ? "[^/]+" : escapeRegex(part))).join("");
const regex = (r) => `~${pattern(r.path)}$`;
const lines = ["services:"];
for (const [name, c] of Object.entries(spec.clusters)) {
  const mine = live.filter((r) => r.cluster === name);
  if (name !== spec.fallback && mine.length === 0) continue;
  lines.push(`  - name: ${name}`, `    url: http://${c.host}:${c.port}`, "    connect_timeout: 5000", `    read_timeout: ${TIME_LIMIT_S * 1000}`, `    write_timeout: ${TIME_LIMIT_S * 1000}`, "    routes:");
  for (const r of mine) {
    lines.push(`      - name: ${routeName(r)}`, `        paths: ["${regex(r)}"]`);
    lines.push(`        methods: ["${r.method}"]`);
    lines.push("        regex_priority: 10", "        strip_path: false");
  }
  if (name === spec.fallback) {
    lines.push(`      - name: ${spec.fallback}-fallback`, `        paths: ["~/v1/.*$"]`, "        regex_priority: 0", "        strip_path: false");
  }
}
const kongPath = join(root, "gateway-kong", "kong.yml");
const kong = readFileSync(kongPath, "utf8");
const start = kong.indexOf("services:");
const end = kong.indexOf("\nplugins:");
writeFileSync(kongPath, `${kong.slice(0, start)}${lines.join("\n")}\n${kong.slice(end)}`);
console.log(`Wrote ${Object.keys(routes).length} YARP routes and the Kong services from routes.json (live groups: ${Object.entries(spec.groups).filter(([, g]) => g.live).map(([n]) => n).join(", ") || "none"})`);
