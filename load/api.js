/**
 * API load test (SSOT 70). Runs against a monolith with sample data and dev-header sign-in, never production.
 *
 *   k6 run -e BASE_URL=http://localhost:8080 -e VUS=20 -e DURATION=2m load/api.js
 *
 * Traffic mix, per iteration of a virtual user:
 *   - customer reading the sample property workspace (most traffic), their property list and the products
 *   - staff reading jobs, metrics and the report queue
 *   - a customer downloading the report PDF (heavier: built on each request)
 *   - occasionally a new property from intake (a write; each address is unique, so no duplicates)
 *
 * Run with RATE_LIMITS=off: this measures capacity, not the request limits (those have their own tests).
 * Thresholds fail the run: under 1% errors, reads p95 under 500 ms, PDF p95 under 1.5 s, writes p95 under 800 ms.
 */
import http from "k6/http";
import { check, group, sleep } from "k6";

const BASE = __ENV.BASE_URL || "http://localhost:8080";
const SAMPLE = "PI-IND-2026-000184";
const VUS = Number(__ENV.VUS || 20);
const DURATION = __ENV.DURATION || "2m";

export const options = {
  scenarios: {
    mixed: {
      executor: "ramping-vus",
      startVUs: 1,
      stages: [
        { duration: "20s", target: VUS },
        { duration: DURATION, target: VUS },
        { duration: "10s", target: 0 },
      ],
      gracefulRampDown: "10s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    "http_req_duration{kind:read}": ["p(95)<500"],
    "http_req_duration{kind:pdf}": ["p(95)<1500"],
    "http_req_duration{kind:write}": ["p(95)<800"],
    ...Object.fromEntries(["workspace", "my-properties", "products", "ops-jobs", "metrics", "report-queue", "report-pdf", "create-property"].map((e) => [`http_req_duration{endpoint:${e}}`, ["p(95)<60000"]])),
    checks: ["rate>0.99"],
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "max"],
};

const as = (role, kind, endpoint, extra = {}) => ({
  headers: { "x-actor-role": role, "x-actor-id": `load-${role}-${__VU}`, ...extra },
  tags: { kind, endpoint },
});

/** Every endpoint the test calls, reported on its own in the summary (the 60 s limit only makes k6 export it). */
export const ENDPOINTS = ["workspace", "my-properties", "products", "ops-jobs", "metrics", "report-queue", "report-pdf", "create-property"];

const ok = (res, name) => check(res, { [`${name} 2xx`]: (r) => r.status >= 200 && r.status < 300 });

export default function () {
  group("customer reads", () => {
    ok(http.get(`${BASE}/v1/properties/${SAMPLE}/workspace`, as("customer", "read", "workspace")), "workspace");
    ok(http.get(`${BASE}/v1/me/properties`, as("customer", "read", "my-properties")), "my properties");
    ok(http.get(`${BASE}/v1/products`, as("customer", "read", "products")), "products");
  });

  group("staff reads", () => {
    ok(http.get(`${BASE}/v1/ops/jobs`, as("operations", "read", "ops-jobs")), "ops jobs");
    ok(http.get(`${BASE}/v1/admin/metrics`, as("operations", "read", "metrics")), "metrics");
    ok(http.get(`${BASE}/v1/admin/reports`, as("qa", "read", "report-queue")), "report queue");
  });

  if (Math.random() < 0.2) {
    group("report pdf", () => {
      const res = http.get(`${BASE}/v1/properties/${SAMPLE}/report.pdf`, as("customer", "pdf", "report-pdf"));
      check(res, { "pdf is a pdf": (r) => r.status === 200 && String(r.headers["Content-Type"]).includes("pdf") });
    });
  }

  if (Math.random() < 0.05) {
    group("intake", () => {
      const body = JSON.stringify({
        sourceMode: "address",
        source: `Flat ${__VU}-${__ITER}, Load Test Residency ${Date.now()}, Indore`,
        propertyType: "Apartment",
        intent: "Considering purchase",
        city: "Indore",
        bedrooms: "2",
        consent: { authorisedToShare: true, acceptedAt: new Date().toISOString() },
      });
      const key = `load-${__VU}-${__ITER}-${Date.now()}`;
      const res = http.post(`${BASE}/v1/properties`, body, as("customer", "write", "create-property", { "content-type": "application/json", "idempotency-key": key }));
      check(res, { "property created": (r) => r.status === 201 });
    });
  }

  sleep(1);
}
