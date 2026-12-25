// Decides which CI jobs a change needs (.github/ci/targets.json) and writes them as GitHub Actions outputs.
// Usage: node .github/ci/changes.mjs <base-sha> | --all      (no network, no dependencies)
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const config = JSON.parse(readFileSync(new URL("./targets.json", import.meta.url), "utf8"));

/** `**` = any number of folders, `*` = anything within one folder name. */
export function globToRegExp(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      out += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
      i += glob[i + 2] === "/" ? 2 : 1;
    } else if (c === "*") out += "[^/]*";
    else out += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

export function affected(files, cfg = config) {
  const expand = (patterns) => patterns.flatMap((p) => (p.startsWith("@") ? cfg.groups[p.slice(1)] ?? [] : [p])).map(globToRegExp);
  const all = expand(cfg.everything);
  if (files === null || files.some((f) => all.some((r) => r.test(f)))) return new Set(Object.keys(cfg.targets));
  return new Set(Object.entries(cfg.targets).filter(([, patterns]) => {
    const rx = expand(patterns);
    return files.some((f) => rx.some((r) => r.test(f)));
  }).map(([name]) => name));
}

/** The job outputs: a flag per single job, and a list (or matrix rows) per matrix job. */
export function outputs(run, cfg = config) {
  const names = (prefix) => [...run].filter((t) => t.startsWith(`${prefix}:`)).map((t) => t.slice(prefix.length + 1)).sort();
  const rows = (prefix) => names(prefix).map((n) => cfg.matrices[prefix][n]);
  return {
    frontend: JSON.stringify(names("frontend")),
    mobile: JSON.stringify(names("mobile")),
    java: JSON.stringify(names("java")),
    python: JSON.stringify(rows("python")),
    docker: JSON.stringify(rows("docker")),
    packages: String(run.has("packages")),
    render: String(run.has("render")),
    monolith: String(run.has("monolith")),
    journeys: String(run.has("journeys")),
    node: String(run.has("node:notification-service")),
    dotnet: String(run.has("dotnet:gateway")),
    kong: String(run.has("kong")),
    compare: String(run.has("compare")),
    identity: String(run.has("identity")),
    kubernetes: String(run.has("kubernetes")),
  };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const base = process.argv[2];
  let files = null; // null = everything (push to main, manual run, or no base to compare with)
  if (base && base !== "--all" && !/^0+$/.test(base)) {
    files = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { encoding: "utf8" }).split("\n").filter(Boolean);
  }
  const run = affected(files);
  const out = outputs(run);
  console.log(files === null ? "Running every job." : `${files.length} changed file(s):\n  ${files.join("\n  ")}`);
  console.log(`Jobs: ${[...run].sort().join(", ") || "none"}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(out).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Jobs for this change\n\n${files === null ? "Everything (push to main, manual run, or CI changed)." : [...run].sort().map((t) => `- ${t}`).join("\n") || "None: only documentation or unrelated files changed."}\n`);
  }
}
