import { test } from "node:test";
import assert from "node:assert/strict";
import { affected, globToRegExp, outputs } from "./changes.mjs";

const jobs = (files) => [...affected(files)].sort();

test("globs", () => {
  assert.ok(globToRegExp("packages/**").test("packages/domain/src/a.ts"));
  assert.ok(globToRegExp("tsconfig*.json").test("tsconfig.base.json"));
  assert.ok(!globToRegExp("tsconfig*.json").test("frontend/v0/tsconfig.json"));
  assert.ok(globToRegExp("backend/**/fixtures/**").test("backend/monolith/src/fixtures/x.json"));
});

test("a change in one service runs only that service, its image and the gateway checks", () => {
  assert.deepEqual(jobs(["backend/microservices/inspection-service/src/main/java/A.java"]), ["compare", "docker:inspection-service", "java:inspection-service", "kong"]);
});

test("shared rules run every service that reads them", () => {
  const run = affected(["packages/domain/test/vectors/report.json"]);
  for (const t of ["java:inspection-service", "java:property-service", "python:document-service", "python:ai-service", "monolith", "packages", "frontend:figma", "kong", "compare"]) assert.ok(run.has(t), t);
  assert.ok(!run.has("identity") && !run.has("dotnet:gateway"));
});

test("documentation alone runs nothing; CI changes and pushes to main run everything", () => {
  assert.deepEqual(jobs(["docs/product/implementation-status.md", "README.md"]), []);
  assert.equal(affected([".github/ci/targets.json"]).size, affected(null).size);
});

test("outputs feed the matrices", () => {
  const out = outputs(affected(["backend/microservices/evidence-service/app/main.py"]));
  assert.deepEqual(JSON.parse(out.python).map((r) => r.service), ["evidence-service"]);
  assert.deepEqual(JSON.parse(out.docker).map((r) => r.app), ["evidence-service"]);
  assert.equal(out.java, "[]");
  assert.equal(out.monolith, "false");
});

test("a change to the inspector app runs only its own job (plus the shared JS checks it reads)", () => {
  const run = affected(["mobile/inspector/app/index.tsx"]);
  assert.deepEqual(JSON.parse(outputs(run).mobile), ["inspector"]);
  assert.ok(!run.has("frontend:figma") && !run.has("monolith"));
  assert.ok(affected(["packages/domain/src/mobile.ts"]).has("mobile:inspector"), "the app compiles the shared rules in");
});
