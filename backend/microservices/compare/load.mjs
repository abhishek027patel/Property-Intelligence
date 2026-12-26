// A load test: many customers and some staff at the same time, each asking again as soon as the answer is there.
//   node load.mjs http://localhost:8090 [http://localhost:8080 …]      USERS=50 SECONDS=30
// It adds homes, so it is for local copies and staging only: another address is refused unless LOAD_TEST_HOST names it.
// The callers are development headers (AUTH_MODE=dev-header) and RATE_LIMITS=off, or the limits are what gets measured.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const targets = process.argv.slice(2), USERS = Number(process.env.USERS ?? 50), SECONDS = Number(process.env.SECONDS ?? 30);
if (!targets.length) throw new Error("Say which address to test.");
for (const t of targets) if (!["localhost", "127.0.0.1", process.env.LOAD_TEST_HOST].includes(new URL(t).hostname)) throw new Error(`${t} is not local. Set LOAD_TEST_HOST to its name if it is a staging copy, never production.`);

const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;

async function test(base) {
  const times = new Map(), until = Date.now() + SECONDS * 1000;
  let failed = 0;
  const examples = new Set();
  async function ask(name, path, as, method = "GET", body) {
    const started = performance.now();
    let status = 0, answer = null;
    try {
      const res = await fetch(base + path, { method, headers: { "x-actor-role": as.role, "x-actor-id": as.id, "x-actor-name": "Load test", ...(body ? { "content-type": "application/json", "idempotency-key": randomUUID() } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
      status = res.status;
      answer = await res.json().catch(() => null);
    } catch { /* counted below */ }
    (times.get(name) ?? times.set(name, []).get(name)).push(performance.now() - started);
    if (status === 0 || status >= 400) { failed++; if (examples.size < 5) examples.add(`${method} ${name}: ${status || "no answer"}`); }
    return status < 400 ? answer : null;
  }
  async function customer(n) {
    const me = { role: "customer", id: `load-${randomUUID()}` };
    const home = await ask("add a home", "/v1/properties", me, "POST", { sourceMode: "address", source: `Flat ${n}, ${me.id}, Load Street, Indore`, propertyType: "Apartment", intent: "Considering purchase", city: "Indore", bedrooms: "2", area: "1100 sq ft", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } });
    if (home) await ask("a price, right after adding the home", `/v1/properties/${home.id}/quote?product=${encodeURIComponent("Inspection + Report")}`, me);
    while (Date.now() < until) {
      await ask("public settings", "/v1/site", me);
      await ask("my properties", "/v1/me/properties", me);
      if (home) { await ask("one property", `/v1/properties/${home.id}`, me); await ask("a price", `/v1/properties/${home.id}/quote?product=${encodeURIComponent("Inspection + Report")}`, me); }
      await ask("my cases", "/v1/me/cases", me);
      await ask("products", "/v1/products", me);
    }
  }
  async function staff() {
    const me = { role: "operations", id: `load-staff-${randomUUID()}` };
    while (Date.now() < until) { await ask("staff: jobs", "/v1/ops/jobs", me); await ask("staff: find a property", "/v1/admin/properties?q=Load&limit=25", me); }
  }
  // One member of staff for every ten customers.
  await Promise.all(Array.from({ length: USERS }, (_, n) => (n % 11 === 10 ? staff() : customer(n))));
  const all = [...times.values()].flat().sort((a, b) => a - b), ms = (n) => Math.round(n * 10) / 10;
  return { base, perSecond: Math.round(all.length / SECONDS), requests: all.length, failed, examples: [...examples], p50: ms(at(all, 0.5)), p95: ms(at(all, 0.95)), p99: ms(at(all, 0.99)),
    operations: [...times].map(([name, t]) => { const s = t.sort((a, b) => a - b); return { name, requests: s.length, p50: ms(at(s, 0.5)), p95: ms(at(s, 0.95)) }; }) };
}

const lines = ["# Load test", "", `${USERS} people at once, ${SECONDS} s for each address in turn, everything on one machine. The numbers compare what runs on that machine; they do not say what a real server can do.`, "", "| | Requests a second | Failed | Half within | 95% within | 99% within |", "|---|---|---|---|---|---|"];
const results = [];
for (const base of targets) {
  const r = await test(base);
  results.push(r);
  lines.push(`| ${base} | ${r.perSecond} | ${r.failed} of ${r.requests} | ${r.p50} ms | ${r.p95} ms | ${r.p99} ms |`);
}
for (const r of results) {
  lines.push("", `## ${r.base}`, "", "| | Requests | Half within | 95% within |", "|---|---|---|---|", ...r.operations.map((o) => `| ${o.name} | ${o.requests} | ${o.p50} ms | ${o.p95} ms |`));
  if (r.examples.length) lines.push("", `Failed, for example: ${r.examples.join("; ")}`);
}
const out = join(dirname(fileURLToPath(import.meta.url)), "results");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "load.md"), `${lines.join("\n")}\n`);
console.log(lines.join("\n"));
if (results.some((r) => r.failed)) process.exitCode = 1;
