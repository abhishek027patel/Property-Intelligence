// Rehearses the switch to the services and the way back (docs/architecture/microservices-switch.md), after the
// comparison and on its stack: `node compare.mjs --rehearse`. Nothing here touches a real environment: it only knows the compose project of the comparison.
//   1. empty services   2. the monolith's records and files move   3. everything people had read is read on both sides
//   4. people work in the services   5. the records move back   6. everything is read on both sides again
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { compare, here, mode, send, show, sides, withoutKnown } from "./both.mjs";

const DATABASES = ["property", "inspection", "documents", "partners", "evidence", "ai", "design", "account", "notifications", "audit"];
const [monolith, services] = sides;
const run = (command, args, env = {}) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, ...env }, maxBuffer: 50_000_000 });
const compose = (...args) => run("docker", ["compose", ...args]);
const sql = (database, text) => compose("exec", "-T", "postgres", "psql", "-U", "pi", "-d", database, "-Atq", "-v", "ON_ERROR_STOP=1", "-c", text).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (text) => console.log(text);
async function until(what, ready, seconds = 180) {
  for (const stop = Date.now() + seconds * 1000; ; await sleep(1000)) {
    if (await Promise.resolve().then(ready).catch(() => false)) return;
    if (Date.now() > stop) throw new Error(`${what}: not within ${seconds} seconds`);
  }
}
const move = (...args) => run("node", ["--experimental-strip-types", "--no-warnings", join(here, "../data-move/src/cli.ts"), ...args], { MONOLITH_DATABASE_URL: "postgres://pi:pi@localhost:5433/pi", SERVICES_DATABASE_URL: "postgres://pi:pi@localhost:5433/{name}" });
const changes = (report) => report.split("\n").map((l) => l.split("│").map((c) => c.trim())).filter((c) => c.length > 5 && /^\d+$/.test(c[1]) && (c[4] !== "0" || c[5] !== "0")).map((c) => c[2].replaceAll("'", ""));

/** What waits for a quiet moment (the check that every change reached the audit log) is due now: this is a rehearsal. */
const settleMonolith = () => { sql("pi", "update platform.outbox set claimed_until = null where delivered_at is null and failed_at is null and attempts = 0"); return until("the monolith's messages", () => sql("pi", "select count(*) from platform.outbox where delivered_at is null and failed_at is null") === "0"); };
const EVENTS = [["property", "outbox"], ["inspection", "outbox"], ["documents", "documents_outboxevent"], ["partners", "partners_outboxevent"], ["evidence", "outbox"]];
const settleServices = () => until("the services' events", () => EVENTS.every(([d, t]) => sql(d, `select count(*) from ${t} where published_at is null`) === "0"));

/** The audit log first: opening some of the other pages is itself recorded, on each side with an id of its own. */
const isAudit = (r) => r.op === "GET /v1/admin/audit";
async function readEverything(when, reads) {
  const wrong = [];
  for (const r of reads) {
    const s = { ...r, method: "GET" };
    const d = withoutKnown(r.op, compare(s, await send(monolith, s), await send(services, s)));
    if (d.size) wrong.push(`${r.path} (${r.as?.role ?? "nobody"}): ${[...d].slice(0, 6).map(([k, v]) => `\`${k}\` ${v}`).join("; ")}`);
  }
  say(`${when}: ${reads.length - wrong.length} of ${reads.length} answers are the same on both sides.`);
  for (const w of wrong) say(`- DIFFERENT ${w}`);
  return wrong.length;
}

/** `reads`: every page that was read in the comparison, as { op, path, as }. Says whether all went well. */
export async function rehearse(reads) {
  mode.exact = true;
  for (const side of sides) side.names.clear();
  reads.sort((a, b) => Number(isAudit(b)) - Number(isAudit(a)));
  let failed = 0;
  try {
    const started = Date.now(), app = compose("config", "--services").split("\n").filter((s) => s && !["postgres", "monolith", "model"].includes(s));
    compose("rm", "-sf", ...app);
    for (const d of DATABASES) { sql("pi", `drop database if exists ${d} with (force)`); sql("pi", `create database ${d}`); }
    compose("up", "-d", "--no-deps", "redpanda", "redis");
    await until("the event broker", () => compose("ps", "redpanda", "--format", "{{.Health}}").includes("healthy"));
    compose("up", "-d", "--no-deps", ...app);
    const checks = [["operations", "/v1/ops/jobs"], ["operations", "/v1/admin/properties"], ["qa", "/v1/admin/documents"], ["platform_admin", "/v1/admin/ai-usage"], ["operations", "/v1/admin/jobs/JOB-0/evidence"], ["vendor_manager", "/v1/admin/design-products"], ["vendor_manager", "/v1/admin/vendors"], ["security_admin", "/v1/admin/accounts"], ["customer", "/v1/me/devices"]];
    for (const [role, path] of checks) await until(path, async () => { const r = await fetch(services.base + path, { headers: { "x-actor-role": role, "x-actor-id": "rehearsal" } }); if (r.status >= 500) await sleep(9000); return r.status < 500; });
    // The Studio asks once a minute whether AI may be used.
    await until("AI at the Studio", async () => (await send(services, { method: "GET", path: "/v1/designs", as: { role: "customer", id: "rehearsal" } })).body.ai === true);
    say(`Empty services started in ${Math.round((Date.now() - started) / 1000)} s.`);

    await settleMonolith();
    const dry = move("to-services", "--dry-run");
    say(`Tried first: ${changes(dry).length} kinds of records to move; nothing written (${sql("property", "select count(*) from properties")} properties in the services).`);
    const moved = Date.now(), first = move("to-services");
    // One bucket in production, so files stay where they are; here each side has its own folder.
    compose("cp", "monolith:/repo/backend/monolith/data/objects", "/tmp/rehearsal-objects");
    compose("cp", "/tmp/rehearsal-objects/.", "evidence-service:/data/objects");
    compose("exec", "-T", "-u", "0", "evidence-service", "chmod", "-R", "a+rwX", "/data/objects");
    say(`Moved ${changes(first).length} kinds of records and the files in ${((Date.now() - moved) / 1000).toFixed(1)} s.`);
    const again = changes(move("to-services"));
    if (again.length) { failed++; say(`- WRONG a second move changed ${again.join(", ")}`); }
    failed += await readEverything("After the move", reads);

    // People work in the services: a new home and booking, a call note, a rate, a message to support, a vendor's profile.
    const customer = { role: "customer", id: "cust-rehearsal", name: "Nila Rao", email: "nila@example.test" }, ops = { role: "operations", id: "ops-1", name: "Person ops-1" };
    const work = async (method, path, as, body, headers) => {
      const r = await send(services, { method, path, as, body, headers });
      if (r.status >= 300 || r.status === 0) throw new Error(`${method} ${path} in the services: ${r.status} ${show(r.body)}`);
      return r;
    };
    const admin = { role: "platform_admin", id: "admin-1", name: "Person admin-1" }, settings = await work("GET", "/v1/admin/settings", admin);
    await work("PUT", "/v1/admin/settings", admin, { ...settings.body, features: { ...settings.body.features, bookings: true } }, { "if-match": settings.headers.etag });
    await until("bookings open", async () => (await send(services, { method: "GET", path: "/v1/site" })).body.features.bookings === true);
    const home = (await work("POST", "/v1/properties", customer, { sourceMode: "address", source: "Flat 9, Rehearsal Court, Pune", propertyType: "Apartment", intent: "Considering purchase", city: "Pune", bedrooms: "3", area: "1400 sq ft", consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() } })).body.id;
    await until("the new home at the other services", async () => (await send(services, { method: "GET", path: `/v1/properties/${home}/documents`, as: customer })).status === 200);
    // The switch is known to the other services a moment later.
    await until("bookings open for them too", async () => (await send(services, { method: "GET", path: `/v1/properties/${home}/quote?product=${encodeURIComponent("Inspection + Report")}`, as: customer })).body.bookingsOpen !== false);
    const job = (await work("POST", `/v1/properties/${home}/inspection-requests`, customer, { product: "Inspection + Report", notes: "Ring twice", accessContact: "Guard", preferredDates: ["2027-05-10"], phone: "98765 43211", whatsappOptIn: false, acceptPolicies: true })).body;
    const jobId = job.id ?? job.jobId;
    await work("POST", "/v1/admin/payments", ops, { jobId, kind: "PAYMENT", amountInr: job.priceInr, method: "UPI", reference: "UTR-REHEARSAL-1", note: "" });
    await work("POST", "/v1/me/cases", customer, { kind: "QUESTION", subject: "When will you come?", text: "I am at home after ten, when will you come?" });
    reads.push(...[["GET /v1/me/properties", "/v1/me/properties", customer], ["GET /v1/properties/{propertyId}", `/v1/properties/${home}`, customer], ["GET /v1/ops/jobs/{jobId}", `/v1/ops/jobs/${jobId}`, ops], ["GET /v1/me/cases", "/v1/me/cases", customer], ["GET /v1/me/privacy", "/v1/me/privacy", customer]].map(([op, path, as]) => ({ op, path, as })));

    let refused = "";
    try { move("to-services"); } catch (e) { refused = String(e.status); }
    if (refused !== "1") { failed++; say("- WRONG a move into services where people worked was not refused"); }
    await settleServices();
    const back = Date.now(), wrote = changes(move("to-monolith", "--overwrite")); // the pages read above were recorded in the monolith too
    say(`Moved back in ${((Date.now() - back) / 1000).toFixed(1)} s: ${wrote.join(", ")}.`);
    compose("restart", "monolith"); // it was stopped during a real switch, and remembers some figures for a while
    await until("the monolith", async () => (await fetch(`${monolith.base}/readyz`)).ok);
    failed += await readEverything("After going back", reads.filter((r) => !isAudit(r)));
  } catch (error) {
    failed++;
    say(`STOPPED ${error.stack}`);
  }
  return failed === 0;
}
