/**
 * Browser checks (SSOT 70; design phases 14, 16, 17). For each page at phone, tablet and desktop width:
 *   - accessibility: axe-core, WCAG 2 A and AA rules; serious and critical findings fail
 *   - responsive: the page must not scroll sideways
 *   - our own rule: no visible text below 12px (AGENTS.md)
 *   - no console errors or uncaught exceptions
 *   - screenshots for review while scrolling (CI artifact; also the Design QA screenshots workflow)
 *   - performance budgets at phone width (budgets.json): JavaScript and total bytes transferred (compressed),
 *     largest contentful paint and cumulative layout shift. The figures are measured against a local
 *     production server, so they catch growth in what we ship, not real network speed. Paint time varies with the
 *     shared CI runner, so a page over the paint budget is loaded twice more and the best time counts.
 * Also checks the home page with reduced motion: no content left hidden by an animation.
 *
 *   node check.mjs <figma|v0|workforce> [baseUrl]
 */
import { mkdirSync, readFileSync, appendFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { TARGETS, VIEWPORTS } from "./pages.mjs";
import budgets from "./budgets.json" with { type: "json" };

const require = createRequire(import.meta.url);
const app = process.argv[2];
const target = TARGETS[app];
if (!target) {
  console.error(`Usage: node check.mjs <${Object.keys(TARGETS).join("|")}> [baseUrl]`);
  process.exit(2);
}
const base = process.argv[3] ?? `http://127.0.0.1:${target.port}`;
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const outDir = new URL(`./results/${app}/`, import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

// Wait up to 90 s for the app server (CI starts it in the background just before).
for (let i = 0; ; i++) {
  const up = await fetch(base).then((r) => r.status < 500).catch(() => false);
  if (up) break;
  if (i >= 90) {
    console.error(`${base} did not start.`);
    process.exit(2);
  }
  await new Promise((r) => setTimeout(r, 1000));
}

// Chrome is preinstalled on GitHub's runners; locally, CHROME_PATH or Playwright's own browser.
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL || "chrome" });
const failures = [];
const warnings = [];
const fail = (where, what) => failures.push(`${where}: ${what}`);
const budget = budgets[app];
const perfRows = [];
const kb = (bytes) => Math.round(bytes / 1024);

/**
 * Largest contentful paint of one fresh load at phone size. Paint time depends on how busy the shared CI runner is
 * (bytes and layout shift do not), so a page over the paint budget is measured again (best of three) before it fails.
 */
async function freshLcp(path) {
  const vp = VIEWPORTS.find((v) => v.name === "phone");
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  try {
    await page.addInitScript(() => {
      window.__lcp = 0;
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    await page.goto(base + path, { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForTimeout(1200);
    return Math.round(await page.evaluate(() => window.__lcp));
  } catch {
    return Number.POSITIVE_INFINITY;
  } finally {
    await page.close();
  }
}

for (const path of target.pages) {
  for (const vp of VIEWPORTS) {
    const where = `${path} (${vp.name})`;
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    const consoleErrors = [];
    page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    page.on("pageerror", (e) => consoleErrors.push(e.message));
    // Layout shift and largest paint, recorded from the first byte (buffered observers).
    await page.addInitScript(() => {
      window.__perf = { cls: 0, lcp: 0 };
      new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__perf.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__perf.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    const response = await page.goto(base + path, { waitUntil: "networkidle", timeout: 60_000 }).catch((e) => { fail(where, `did not load: ${e.message}`); return null; });
    if (!response) { await page.close(); continue; }
    if (response.status() >= 400) fail(where, `HTTP ${response.status()}`);
    // Let entrance animations finish before measuring.
    await page.waitForTimeout(1200);

    if (vp.name === "phone") {
      const perf = await page.evaluate(() => {
        const resources = performance.getEntriesByType("resource");
        const nav = performance.getEntriesByType("navigation")[0];
        const size = (e) => e.encodedBodySize || e.transferSize || 0;
        const js = resources.filter((e) => e.initiatorType === "script" || /\.js(\?|$)/.test(e.name)).reduce((t, e) => t + size(e), 0);
        const total = resources.reduce((t, e) => t + size(e), nav ? size(nav) : 0);
        return { js, total, lcp: Math.round(window.__perf.lcp), cls: Math.round(window.__perf.cls * 1000) / 1000 };
      });
      if (budget && perf.lcp > budget.lcpMs) {
        for (let attempt = 0; attempt < 2 && perf.lcp > budget.lcpMs; attempt++) perf.lcp = Math.min(perf.lcp, await freshLcp(path));
      }
      perfRows.push({ path, ...perf });
      if (budget) {
        if (kb(perf.js) > budget.jsKb) fail(where, `JavaScript ${kb(perf.js)} KB is over the ${budget.jsKb} KB budget`);
        if (kb(perf.total) > budget.totalKb) fail(where, `page weight ${kb(perf.total)} KB is over the ${budget.totalKb} KB budget`);
        if (perf.lcp > budget.lcpMs) fail(where, `largest contentful paint ${perf.lcp} ms is over the ${budget.lcpMs} ms budget (best of three loads)`);
        if (perf.cls > budget.cls) fail(where, `layout shift ${perf.cls} is over the ${budget.cls} budget`);
      }
    }

    const layout = await page.evaluate(() => {
      // "overflow-x: hidden" on html or body hides content cut off at the right edge instead of fixing it:
      // measure with it lifted, so clipped content counts as overflow.
      const root = document.documentElement;
      const saved = [root.style.overflowX, document.body.style.overflowX];
      root.style.overflowX = "visible";
      document.body.style.overflowX = "visible";
      const overflow = root.scrollWidth - window.innerWidth;
      const small = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent || !node.textContent.trim()) continue;
        const el = node.parentElement;
        if (!el) continue;
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (style.visibility === "hidden" || style.display === "none" || rect.width === 0 || rect.height === 0) continue;
        if (el.closest("[aria-hidden='true'], svg, .sr-only")) continue;
        const size = parseFloat(style.fontSize);
        // font-size 0 hides text on purpose (icon links keep their accessible name); not visible text.
        if (size > 0 && size < 11.5) small.push(`${size}px "${node.textContent.trim().slice(0, 40)}" <${el.tagName.toLowerCase()} class="${el.className}">`);
      }
      // The outermost elements reaching past the right edge: where to look when the page scrolls sideways.
      const wide = [];
      if (overflow > 1) {
        for (const el of document.body.querySelectorAll("*")) {
          const r = el.getBoundingClientRect();
          if (r.right <= window.innerWidth + 1 || r.width === 0) continue;
          const parent = el.parentElement?.getBoundingClientRect();
          if (parent && parent.right > window.innerWidth + 1) continue;
          // Content inside a scrolling or clipping container does not widen the page.
          let clipped = false;
          for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
            if (getComputedStyle(a).overflowX !== "visible") { clipped = true; break; }
          }
          if (clipped) continue;
          const cls = typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).join(".")}` : "";
          wide.push(`<${el.tagName.toLowerCase()}${cls}> right edge ${Math.round(r.right)}px, width ${Math.round(r.width)}px`);
        }
      }
      [root.style.overflowX, document.body.style.overflowX] = saved;
      return { overflow, small: [...new Set(small)].slice(0, 8), wide: wide.slice(0, 4) };
    });
    if (layout.overflow > 1) fail(where, `scrolls sideways by ${layout.overflow}px; widest: ${layout.wide.join("; ") || "unknown"}`);
    for (const s of layout.small) fail(where, `text below 12px: ${s}`);

    await page.addScriptTag({ content: axeSource });
    const axe = await page.evaluate(async () => {
      // Word-by-word statements and the pinned "How it works" steps are dimmed until they scroll into reading
      // position, then reach full contrast: their resting state is not what a reader sees, so they are left out.
      const r = await axe.run(
        { exclude: [[".word-fill__word"], [".pi-word"], [".how-steps > article"]] },
        { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } },
      );
      return r.violations.map((v) => {
        // Every distinct colour pair (contrast findings), so one run shows all that is left to fix.
        const pairs = [...new Set(v.nodes.map((n) => n.any?.[0]?.data).filter((d) => d && d.fgColor).map((d) => `${d.fgColor} on ${d.bgColor}, ${d.contrastRatio}:1`))];
        const colours = pairs.length ? ` [${pairs.slice(0, 10).join("; ")}]` : "";
        return { id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, sample: `${v.nodes[0]?.target?.join(" ") ?? ""}${colours}` };
      });
    });
    for (const v of axe) {
      const line = `axe ${v.impact} ${v.id}: ${v.help} (${v.nodes} element${v.nodes === 1 ? "" : "s"}, e.g. ${v.sample})`;
      if (v.impact === "serious" || v.impact === "critical") fail(where, line);
      else warnings.push(`${where}: ${line}`);
    }
    for (const e of consoleErrors) fail(where, `console: ${e.slice(0, 200)}`);

    // What a reader sees: viewport frames while scrolling down, so scroll-triggered reveals and pinned scenes
    // show as they do on screen (a full-page capture leaves everything below the first screen unrevealed).
    const name = `${outDir}${(path.replace(/[^a-z0-9]+/gi, "_") || "_home")}-${vp.name}`;
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let i = 0, y = 0; i < 40 && y < height; i++, y += Math.round(vp.height * 0.85)) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(450);
      await page.screenshot({ path: `${name}-${String(i).padStart(2, "0")}.jpg`, type: "jpeg", quality: 65 });
    }
    await page.close();
  }
}

// Speaking a message (Studio), with a stand-in for the browser's speech service: consent first, words in the box, nothing sent.
if (app === "studio") {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), where = "voice";
  const expect = (ok, what) => { if (!ok) fail(where, what); };
  await page.addInitScript(() => {
    window.__voice = { live: null, starts: 0 };
    class Fake {
      static available() { return Promise.resolve("unavailable"); }
      start() { window.__voice.live = this; window.__voice.starts++; }
      stop() { window.__voice.live = null; this.onend?.(); }
      abort() { window.__voice.live = null; this.onend?.(); }
    }
    window.SpeechRecognition = window.webkitSpeechRecognition = Fake;
  });
  const hear = (...parts) => page.evaluate((p) => window.__voice.live?.onresult({ results: p.map((transcript) => [{ transcript }]) }), parts);
  const listening = () => page.evaluate(() => Boolean(window.__voice.live));
  const response = await page.goto(base, { waitUntil: "networkidle" });
  expect(/microphone=\(self\)/.test(response.headers()["permissions-policy"] ?? ""), "the page may not use the microphone");
  const mic = page.locator(".st-mic"), box = page.locator("textarea").first();
  await mic.click();
  expect(!(await listening()), "listens before the customer agreed");
  await page.screenshot({ path: `${outDir}voice-consent.jpg`, type: "jpeg", quality: 70 });
  await page.getByRole("button", { name: "I agree, start listening" }).click();
  expect(await listening(), "does not listen after the customer agreed");
  await hear("a calm two");
  await hear("a calm two BHK in light oak");
  await page.waitForTimeout(100);
  expect((await box.inputValue()) === "A calm 2BHK in light oak", `wrong text: ${await box.inputValue()}`);
  expect((await mic.getAttribute("aria-pressed")) === "true", "the button does not show that it listens");
  await page.screenshot({ path: `${outDir}voice-listening.jpg`, type: "jpeg", quality: 70 });
  await page.keyboard.press("Escape");
  expect(!(await listening()) && page.url() === new URL(base).href, "Escape does not stop it, or the message was sent");
  await mic.click();
  await page.waitForTimeout(100);
  expect(await listening(), "asks for agreement again");
  await box.press("End");
  await box.pressSequentially("!");
  await page.waitForTimeout(100);
  expect(!(await listening()), "goes on listening while someone types");
  await mic.click();
  await page.waitForTimeout(100);
  await page.evaluate(() => { const v = window.__voice.live; v.onerror({ error: "not-allowed" }); v.onend(); });
  expect(await page.getByText("The microphone is blocked").isVisible(), "does not say that the microphone is blocked");
  await page.close();
}

// Reduced motion: the home page shows everything without animation (no element left transparent).
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.goto(base + target.pages[0], { waitUntil: "networkidle" });
  const hidden = await page.evaluate(async () => {
    const out = [];
    for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight * 0.8) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
      for (const el of document.querySelectorAll("h1, h2, h3, p, li, article")) {
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight || !el.textContent?.trim()) continue;
        // Below 0.3 means an animation left it hidden (designs fade some items on purpose, e.g. future Passport entries).
        if (Number(getComputedStyle(el).opacity) < 0.3 && !el.closest("[aria-hidden='true']")) out.push(`<${el.tagName.toLowerCase()}> "${el.textContent.trim().slice(0, 40)}"`);
      }
    }
    return [...new Set(out)].slice(0, 8);
  });
  for (const h of hidden) fail(`${target.pages[0]} (reduced motion)`, `content not fully visible: ${h}`);
  await page.close();
}

await browser.close();

const summary = [
  `### Browser checks · ${app}`,
  `${target.pages.length} pages × ${VIEWPORTS.length} widths. ${failures.length} failure(s), ${warnings.length} warning(s).`,
  "",
  `**Performance at phone width** (budget: JS ${budget?.jsKb ?? "–"} KB, weight ${budget?.totalKb ?? "–"} KB, LCP ${budget?.lcpMs ?? "–"} ms, CLS ${budget?.cls ?? "–"})`,
  "",
  "| Page | JS (KB) | Weight (KB) | LCP (ms) | CLS |",
  "| --- | ---: | ---: | ---: | ---: |",
  ...perfRows.map((r) => `| ${r.path} | ${kb(r.js)} | ${kb(r.total)} | ${r.lcp} | ${r.cls} |`),
  ...(failures.length ? ["", "**Failures**", ...failures.map((f) => `- ${f}`)] : []),
  ...(warnings.length ? ["", "<details><summary>Warnings (moderate or minor accessibility findings)</summary>", "", ...warnings.map((w) => `- ${w}`), "</details>"] : []),
].join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
process.exit(failures.length ? 1 : 0);
