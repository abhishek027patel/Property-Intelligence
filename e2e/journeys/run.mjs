/**
 * Journeys (audit ISS-030): people doing their work through the screens, on the real API and PostgreSQL, from adding a
 * property to reading the report. A stand-in signs people in (identity.mjs); everything else is what we ship, built for
 * production.
 *
 *   DATABASE_URL=postgres://pi:pi@localhost:5432/journeys node journeys/run.mjs      (from e2e/, with an EMPTY database)
 *
 * SKIP_BUILD=1 uses the last build (made with the settings below). HEADED=1 shows the browser.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, openSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startIdentity } from "./identity.mjs";

const root = new URL("../..", import.meta.url).pathname;
const out = new URL("../results/journeys/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const DB = process.env.DATABASE_URL;
if (!DB) throw new Error("Set DATABASE_URL to an empty PostgreSQL database.");
const API = "http://127.0.0.1:8080", CUSTOMER = "http://127.0.0.1:3000", STAFF = "http://127.0.0.1:3002", IDENTITY = 8190;
const issuer = (realm) => `http://127.0.0.1:${IDENTITY}/realms/${realm}`;
/** The platform renews a token in its last 30 seconds: with 40, everyone's is renewed every 10 seconds. */
const TOKEN_SECONDS = 40;

const people = {
  "pi-customers": [{ id: "c-asha", name: "Asha Verma", email: "asha@example.test", roles: ["customer"] }],
  "pi-staff": [
    { id: "s-lead", name: "Lead", email: "lead@example.test", roles: ["inspector_lead"] },
    { id: "s-ops", name: "Operations", email: "ops@example.test", roles: ["operations"] },
    { id: "s-inspector", name: "Inspector", email: "inspector@example.test", roles: ["inspector"] },
    { id: "s-qa", name: "Quality", email: "qa@example.test", roles: ["qa"] },
    { id: "s-admin", name: "Admin", email: "admin@example.test", roles: ["platform_admin"] },
  ],
};

/* ---------------- Start everything ---------------- */

const children = [];
const stop = () => { for (const c of children) try { process.kill(-c.pid); } catch { /* already gone */ } };
process.on("exit", stop);
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));
function run(name, command, args, cwd, env) {
  const log = openSync(join(out, `${name}.log`), "w");
  const child = spawn(command, args, { cwd: join(root, cwd), env: { ...process.env, ...env }, stdio: ["ignore", log, log], detached: true });
  children.push(child);
  return child;
}
async function up(url) {
  for (let i = 0; i < 90; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${url} did not start; see e2e/results/journeys/*.log`);
}
const site = (realm, client) => ({ NODE_ENV: "production", NEXT_PUBLIC_API_URL: API, NEXT_PUBLIC_OIDC_ISSUER: issuer(realm), NEXT_PUBLIC_OIDC_CLIENT_ID: client, CSP_UPLOAD_ORIGINS: API, BFF_SESSION_SECRET: "journeys-only-".padEnd(40, "x") });
const sites = { figma: site("pi-customers", "pi-customer-web"), workforce: site("pi-staff", "pi-workforce") };
if (!process.env.SKIP_BUILD) {
  for (const [app, env] of Object.entries(sites)) execFileSync("pnpm", ["--filter", `./frontend/${app}`, "build"], { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "inherit"] });
  execFileSync("pnpm", ["--filter", "@pi/backend-monolith", "build"], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
}
const identity = await startIdentity(IDENTITY, people, TOKEN_SECONDS, [CUSTOMER, STAFF]);
run("api", "node", ["dist/backend/monolith/src/server.js"], "backend/monolith", {
  NODE_ENV: "production", PORT: "8080", STORAGE: "postgres", DATABASE_URL: DB, ALLOW_SHARED_DATABASE: "true", AUTH_MODE: "oidc",
  OIDC_CUSTOMER_ISSUER: issuer("pi-customers"), OIDC_STAFF_ISSUER: issuer("pi-staff"), CORS_ORIGINS: `${CUSTOMER},${STAFF}`, PUBLIC_API_URL: API, CUSTOMER_APP_URL: CUSTOMER,
  OBJECT_STORAGE_PROVIDER: "local", OBJECT_STORAGE_LOCAL_DIR: mkdtempSync(join(tmpdir(), "pi-journeys-")), OBJECT_STORAGE_SIGNING_KEY: "journeys-only-signing-key-0123456789",
});
run("customer-site", "pnpm", ["exec", "next", "start", "--port", "3000"], "frontend/figma", { ...sites.figma, API_URL: API, APP_URL: CUSTOMER });
run("staff-app", "pnpm", ["exec", "next", "start", "--port", "3002"], "frontend/workforce", { ...sites.workforce, API_URL: API, APP_URL: STAFF });
await Promise.all([up(`${API}/readyz`), up(CUSTOMER), up(STAFF)]);

/* ---------------- Helpers ---------------- */

const browser = await chromium.launch({ headless: !process.env.HEADED, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL || "chrome" }) });
const pages = new Map(), problems = [];
/** Someone's own browser, signed in through the site's own sign-in. */
async function person(name, at, path = "/", options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "Asia/Kolkata", locale: "en-IN", ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  // 401: signed out although nobody asked for it. 5xx: our fault, whatever the page shows.
  page.on("response", (r) => { if (r.status() === 401 || r.status() >= 500) problems.push(`${name}: ${r.status()} ${new URL(r.url()).pathname}`); });
  pages.set(name, page);
  await page.goto(`${at}/bff/login?returnTo=${encodeURIComponent(path)}`);
  await page.getByRole("link", { name, exact: true }).click();
  await page.waitForURL((u) => u.href.startsWith(at) && !u.pathname.startsWith("/bff"));
  return page;
}
const see = (page, text) => page.getByText(text).first().waitFor();
function same(got, wanted, what) { if (JSON.stringify(got) !== JSON.stringify(wanted)) throw new Error(`${what}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(got)}`); }
async function journey(name, steps) {
  console.log(`\n${name}`);
  await steps(async (what, work) => {
    const began = Date.now();
    try {
      await work();
      if (problems.length) throw new Error(`The screens reported: ${[...new Set(problems)].join("; ")}`);
      console.log(`  ok    ${what} (${((Date.now() - began) / 1000).toFixed(1)} s)`);
    } catch (e) {
      console.log(`  FAIL  ${what}\n${e.stack ?? e}`);
      for (const [who, page] of pages) await page.screenshot({ path: join(out, `${who.replace(/\W+/g, "-")}.png`), fullPage: true }).catch(() => undefined);
      console.log(readFileSync(join(out, "api.log"), "utf8").split("\n").filter((l) => /"level":"error"|"status":[45]\d\d/.test(l)).slice(-15).join("\n"));
      process.exit(1);
    }
  });
}

/* ---------------- 1. From a property to its report ---------------- */

await journey("A buyer adds a property, books, and reads the report; QA sends the inspection back once", async (step) => {
  let asha, lead, ops, inspector, qa, propertyId = "", jobId = "";
  const jpeg = join(out, "wall.jpg");

  await step("The buyer signs in and adds a flat", async () => {
    asha = await person("Asha Verma", CUSTOMER, "/properties/new");
    await asha.getByRole("button", { name: /^⌖\s*Address/ }).click();
    await asha.getByLabel("Property address").fill("Flat 12, Journey Heights, Vijay Nagar, Indore");
    await asha.getByRole("button", { name: /^Continue/ }).click();
    await asha.getByLabel("City").fill("Indore");
    for (let i = 0; i < 3; i++) await asha.getByRole("button", { name: /^Continue/ }).click();
    await asha.getByRole("button", { name: /^Confirm property/ }).click();
    const consent = asha.getByRole("checkbox");
    for (let i = 0; i < (await consent.count()); i++) await consent.nth(i).check();
    await asha.locator(".start-intelligence").click();
    propertyId = /PI-IND-\d{4}-\d+/.exec(await asha.locator(".confirmation.is-started").innerText())?.[0] ?? "";
    if (!propertyId) throw new Error("No property ID on the last screen");
  });
  await asha.screenshot({ path: jpeg, type: "jpeg" }); // any real photo will do
  await step("and books an inspection", async () => {
    await asha.goto(`${CUSTOMER}/account`);
    await asha.getByRole("link", { name: /book/i }).first().click();
    await asha.getByRole("button", { name: "Request inspection" }).waitFor();
    const accept = asha.getByLabel(/I accept the/);
    await asha.waitForTimeout(800); // the privacy notice is asked for separately
    if (await accept.count()) await accept.check();
    await asha.getByRole("button", { name: "Request inspection" }).click();
    await see(asha, /Request received for/);
  });
  await step("The lead inspector adds an inspector for Indore", async () => {
    lead = await person("Lead", STAFF, "/inspectors/new");
    await lead.getByLabel(/Inspector ID/).fill("INS-91");
    await lead.getByLabel("Name", { exact: true }).fill("Journey Inspector");
    await lead.getByLabel(/Cities covered/).fill("Indore");
    await lead.getByLabel(/Linked sign-in/).fill("s-inspector");
    await lead.getByRole("button", { name: "Add inspector" }).click();
    await lead.waitForURL("**/inspectors/INS-91");
  });
  await step("Operations record the payment and plan the visit", async () => {
    ops = await person("Operations", STAFF, "/ops");
    await ops.locator("a.ops-card").first().click();
    await ops.waitForURL("**/ops/jobs/*");
    jobId = new URL(ops.url()).pathname.split("/").pop();
    await ops.getByLabel(/^Reference/).fill("UTR-JOURNEY-1");
    await ops.getByRole("button", { name: "Record payment" }).click();
    await see(ops, "Payment recorded.");
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await ops.getByLabel("Date and time").fill(`${tomorrow}T10:30`);
    await ops.getByRole("button", { name: "Save schedule" }).click();
    await see(ops, "Inspection scheduled.");
  });
  await step("The inspector does the checklist on a phone, with one issue and its photo, and submits", async () => {
    inspector = await person("Inspector", STAFF, "/inspector", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await inspector.getByRole("link", { name: new RegExp(jobId) }).click();
    await inspector.getByRole("button", { name: "Check in on arrival" }).click();
    await inspector.getByRole("button", { name: /^Checklist/ }).click();
    await inspector.locator(".insp-group button").first().click();
    for (let first = true; ; first = false) {
      await inspector.getByRole("button", { name: "Assessed", exact: true }).click();
      if (first) {
        await inspector.locator("fieldset").filter({ hasText: "Issue found?" }).getByRole("button").nth(1).click();
        await inspector.getByLabel("What did you observe?").fill("Damp patch, 30 cm wide, on the north wall below the window.");
        await inspector.locator('input[type="file"]').setInputFiles(jpeg);
        await inspector.locator(".insp-photos li").waitFor();
      }
      const next = inspector.getByRole("button", { name: "Next item →" });
      if (!(await next.count())) break;
      const before = await inspector.locator(".insp-kicker").innerText();
      await next.click();
      await inspector.waitForFunction((t) => document.querySelector(".insp-kicker")?.innerText !== t, before);
    }
    await inspector.getByRole("button", { name: "Back to checklist" }).click();
    await inspector.getByRole("button", { name: "Review and submit" }).click();
    await inspector.getByRole("button", { name: "Submit inspection" }).click();
    await see(inspector, "Inspection submitted");
  });
  const openJob = async (page) => { await page.goto(`${STAFF}/ops/jobs/${jobId}`); await page.getByRole("heading", { name: "Next steps" }).waitFor(); };
  await step("Operations see that it waits for QA", async () => { await openJob(ops); await see(ops, "Waiting for QA to start the review."); });
  await step("QA asks for a change and sends it back", async () => {
    qa = await person("Quality", STAFF);
    await openJob(qa);
    await qa.getByRole("button", { name: "Start QA review" }).click();
    await see(qa, "QA review started.");
    await qa.locator(".ops-qa-row").first().getByRole("textbox").fill("Say how far it is from the floor.");
    await qa.locator(".ops-qa-row").first().getByRole("button", { name: "Request changes" }).click();
    await qa.locator(".ops-qa-row--changes_requested").waitFor();
    await qa.getByLabel("What must the inspector fix?").fill("Give the height of the damp patch.");
    await qa.getByRole("button", { name: "Return to inspector" }).click();
    await see(qa, "Returned to the inspector.");
  });
  await step("Opening the inspection on a second device shows the work and erases nothing", async () => {
    const tablet = await person("Inspector", STAFF, `/inspector/jobs/${jobId}`);
    await see(tablet, "QA sent this back");
    await tablet.waitForTimeout(4000); // an untouched copy would have been sent by now
    await tablet.getByRole("button", { name: /^Checklist/ }).click();
    await tablet.locator(".insp-group button").first().click();
    if (!(await tablet.getByLabel("What did you observe?").inputValue()).startsWith("Damp patch, 30 cm wide")) throw new Error("the second device does not have the inspector's words");
  });
  await step("The inspector sees why, corrects it on the same phone, and submits again", async () => {
    await inspector.goto(`${STAFF}/inspector/jobs/${jobId}`);
    await see(inspector, "QA sent this back");
    await see(inspector, "Give the height of the damp patch.");
    await inspector.getByRole("button", { name: /^Checklist/ }).click();
    await inspector.locator(".insp-group button").first().click();
    await inspector.getByLabel("What did you observe?").fill("Damp patch, 30 cm wide, on the north wall below the window, 40 cm above the floor.");
    await inspector.getByRole("button", { name: /Next item/ }).click();
    await inspector.getByRole("button", { name: "← Checklist" }).click();
    await inspector.getByRole("button", { name: "Review and submit" }).click();
    await inspector.getByRole("button", { name: "Submit inspection" }).click();
    await see(inspector, "Inspection submitted");
  });
  await step("QA approves the findings and writes the report from the inspection", async () => {
    await openJob(qa);
    await qa.getByRole("button", { name: "Start QA review" }).click();
    await see(qa, "QA review started.");
    const rows = await qa.locator(".ops-qa-row").count();
    for (let i = 0; i < rows; i++) {
      await qa.locator(".ops-qa-row").nth(i).getByRole("button", { name: "Approve", exact: true }).click();
      await qa.waitForFunction((n) => document.querySelectorAll(".ops-qa-row--approved").length === n, i + 1);
    }
    await qa.goto(`${STAFF}/reports/${jobId}`);
    await qa.getByRole("button", { name: "Start report draft from inspection" }).click();
    await qa.getByRole("textbox", { name: "Decision signal (one line)", exact: true }).fill("Proceed after the damp is looked at");
    await qa.getByRole("textbox", { name: "Inspection date", exact: true }).fill(new Date().toISOString().slice(0, 10));
    await qa.getByRole("textbox", { name: "Executive summary", exact: true }).fill("One area of damp was seen. Everything else on the checklist was assessed.");
    await qa.getByRole("textbox", { name: "What to do next", exact: true }).fill("Ask a waterproofing contractor to look at the north wall.");
    await qa.getByRole("textbox", { name: "Report basis and limitations", exact: true }).fill("Visual inspection on one day. No walls were opened.");
    for (const s of await qa.locator('select[aria-label$=" coverage"]').all()) await s.selectOption("ASSESSED");
    const text = await qa.locator(".ops-finding").innerText();
    if (!(await qa.locator(".ops-finding textarea").first().inputValue()).includes("40 cm above the floor")) throw new Error(`The correction is not in the report: ${text}`);
    await qa.getByRole("textbox", { name: "Location", exact: true }).fill("Living room, north wall");
    await qa.getByRole("textbox", { name: "Confidence basis", exact: true }).fill("Seen and photographed on site");
    await qa.getByRole("textbox", { name: "Recommendation", exact: true }).fill("Have the source of the damp found before repainting.");
    await qa.locator(".ops-finding").getByRole("checkbox").check(); // needs a quote
    await qa.getByRole("button", { name: "Save draft" }).click();
    await see(qa, "Saved as a new version.");
    same(await qa.locator(".ops-problems li").allInnerTexts(), [], "What still stops the report");
    await openJob(qa);
    await qa.getByRole("button", { name: "Approve report" }).click();
    await see(qa, "Report approved.");
  });
  await step("Operations deliver it", async () => {
    await openJob(ops);
    await ops.getByRole("button", { name: "Deliver report" }).click();
    await see(ops, "Marked as delivered.");
  });
  await step("The buyer reads it, with the photo", async () => {
    await asha.goto(`${CUSTOMER}/account`);
    await asha.locator(`a[href="/properties/${propertyId}/report"], a[href="/properties/${propertyId}"]`).first().click();
    await asha.goto(`${CUSTOMER}/properties/${propertyId}/report`);
    await see(asha, "Proceed after the damp is looked at");
    await see(asha, /40 cm above the floor/);
    await asha.goto(`${CUSTOMER}/properties/${propertyId}/evidence`);
    await asha.waitForFunction(() => [...document.images].some((i) => i.src.startsWith("blob:") && i.naturalWidth > 0));
  });
  const report = `${CUSTOMER}/properties/${propertyId}/report`;
  const mistake = async (wrong, suggestion) => {
    await asha.goto(report);
    await asha.getByRole("button", { name: "Report a mistake" }).click();
    await asha.getByLabel("Part of the report").selectOption("SUMMARY");
    await asha.getByLabel("What is wrong?").fill(wrong);
    await asha.getByLabel("What do you suggest?").fill(suggestion);
    await asha.getByRole("button", { name: "Send", exact: true }).click();
    await see(asha, "We have received it.");
  };
  const popup = (page) => page.locator(".ops-notice article");
  await step("The buyer reports a mistake, and QA and the admin get a message with it", async () => {
    await mistake("The summary says one area of damp; I also saw damp in the kitchen.", "Say that the kitchen was not checked for damp.");
    await qa.goto(`${STAFF}/`);
    await popup(qa).getByText("I also saw damp in the kitchen").waitFor();
    await qa.screenshot({ path: join(out, "popup-qa.png") });
    const admin = await person("Admin", STAFF);
    await popup(admin).getByText("Say that the kitchen was not checked for damp.").waitFor();
    same(await popup(admin).getByRole("button", { name: /Accept|Reject/ }).count(), 0, "Decisions offered to the admin");
    await admin.goto(`${STAFF}/corrections`);
    await see(admin, "I also saw damp in the kitchen");
  });
  await step("QA accepts it, corrects a copy and publishes it", async () => {
    await popup(qa).getByRole("button", { name: "Accept" }).click();
    await popup(qa).waitFor({ state: "detached" });
    await qa.goto(`${STAFF}/reports/${jobId}`);
    await see(qa, "You are correcting an approved report");
    await qa.getByRole("textbox", { name: "Executive summary", exact: true }).fill("One area of damp was seen. The kitchen was not checked for damp.");
    await qa.getByRole("button", { name: "Save draft" }).click();
    await see(qa, "Saved as a new version.");
    await asha.goto(report);
    await see(asha, "Everything else on the checklist was assessed."); // still the approved one
    await qa.screenshot({ path: join(out, "correcting.png") });
    await qa.getByLabel(/What changed\?/).fill("The summary now says that the kitchen was not checked for damp.");
    await qa.getByRole("button", { name: "Approve and publish the corrected report" }).click();
    await see(qa, "The corrected report is published.");
  });
  await step("The buyer sees the corrected report and what changed", async () => {
    await asha.goto(report);
    await asha.locator(".report-corrected").getByText("The summary now says that the kitchen was not checked").waitFor();
    await see(asha, "One area of damp was seen. The kitchen was not checked for damp.");
    await see(asha, "The report was corrected");
    await asha.screenshot({ path: join(out, "corrected.png") });
  });
  await step("QA rejects another one, and the buyer reads why", async () => {
    await mistake("The report should say the flat is worth the price.", "Add that the price is fair for this area.");
    await qa.goto(`${STAFF}/`);
    await popup(qa).getByRole("button", { name: "Reject" }).click();
    await popup(qa).getByRole("textbox").fill("The report describes the condition of the flat, not its price.");
    await popup(qa).getByRole("button", { name: "Reject it" }).click();
    await popup(qa).waitFor({ state: "detached" });
    const admin = pages.get("Admin");
    await admin.goto(`${STAFF}/corrections`);
    await admin.getByRole("button", { name: /^All/ }).click();
    await see(admin, /not its price/);
    await admin.screenshot({ path: join(out, "admin-list.png"), fullPage: true });
    await asha.goto(report);
    await see(asha, "Our answer: The report describes the condition of the flat, not its price.");
    await asha.locator(".report-mistake").screenshot({ path: join(out, "buyer-list.png") });
  });
});

/* ---------------- 2. Sign-in that lasts ---------------- */

await journey("Nobody is signed out while they work", async (step) => {
  await step("Many calls at once after the token ran out: one renewal, nobody signed out", async () => {
    const ops = pages.get("Operations");
    for (let round = 0; round < 3; round++) {
      await ops.waitForTimeout(12_000);
      const before = identity.stats.refreshes;
      same(await ops.evaluate(() => Promise.all(Array.from({ length: 12 }, () => fetch("/bff/api/v1/admin/metrics").then((r) => r.status)))), Array(12).fill(200), "Answers");
      same(identity.stats.refreshes - before, 1, "Renewals");
    }
    same(identity.stats.reused, 0, "One-time tokens used twice");
  });
});

/* ---------------- 3. A busy board ---------------- */

await journey("Staff see every open job, however many there are", async (step) => {
  const COUNT = 150;
  await step(`${COUNT} more jobs, all on the board`, async () => {
    execFileSync("psql", [DB, "-v", "ON_ERROR_STOP=1", "-qc", `insert into operations.jobs (id, version, data, updated_at)
      select 'JOB-9' || lpad(i::text, 5, '0'), 1, jsonb_build_object('id', 'JOB-9' || lpad(i::text, 5, '0'), 'propertyId', 'PI-JOURNEY-' || i, 'propertyTitle', 'Flat ' || i, 'city', 'Indore',
        'customerName', 'Journey customer ' || i, 'customerId', 'journey-' || i, 'product', 'Inspection + Report', 'priceInr', 8999, 'payment', 'PAID', 'status', 'REQUESTED',
        'requestedAt', to_char(now() at time zone 'utc' - (i || ' hours')::interval, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'scheduledAt', null, 'inspectorId', null, 'customerNotes', '', 'internalNotes', '', 'qa', '[]'::jsonb, 'audit', '[]'::jsonb), now()
      from generate_series(1, ${COUNT}) i`]);
    const ops = pages.get("Operations");
    await ops.goto(`${STAFF}/ops`);
    await ops.locator("a.ops-card").first().waitFor();
    await ops.waitForFunction((n) => new Set([...document.querySelectorAll('a.ops-card')].map((a) => a.href)).size >= n, COUNT);
    await ops.goto(`${STAFF}/ops/jobs/JOB-9${String(COUNT).padStart(5, "0")}`);
    await see(ops, `Journey customer ${COUNT}`);
  });
});

console.log(`\nAll journeys passed. Sign-ins renewed ${identity.stats.refreshes} times.`);
await browser.close();
identity.close();
process.exit(0);
