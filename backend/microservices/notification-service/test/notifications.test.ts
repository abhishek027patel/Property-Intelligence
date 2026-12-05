import { test } from "node:test";
import assert from "node:assert/strict";
import { SeenEvents, notificationsFor, parseEnvelope } from "../src/notifications.ts";

test("scheduling notifies the customer and the inspector", () => {
  const n = notificationsFor({ eventId: "e1", eventType: "InspectionScheduled", aggregateId: "JOB-1", payload: { status: "SCHEDULED" } });
  assert.deepEqual(n.map((x) => [x.audience, x.template]), [["customer", "inspection-scheduled"], ["inspector", "job-assigned"]]);
});

test("unknown events notify nobody", () => {
  assert.deepEqual(notificationsFor({ eventId: "e2", eventType: "FindingReviewed", aggregateId: "JOB-1", payload: {} }), []);
});

test("duplicate deliveries are ignored", () => {
  const seen = new SeenEvents(2);
  assert.equal(seen.firstTime("a"), true);
  assert.equal(seen.firstTime("a"), false);
  seen.firstTime("b");
  seen.firstTime("c");
  assert.equal(seen.firstTime("a"), true, "oldest entry evicted beyond the limit");
});

test("malformed messages are rejected", () => {
  assert.equal(parseEnvelope("not json"), null);
  assert.equal(parseEnvelope(JSON.stringify({ eventType: "X" })), null);
  assert.equal(parseEnvelope(JSON.stringify({ eventId: "1", eventType: "ReportDelivered", aggregateId: "JOB-1", payload: { a: 1 } }))?.payload.a, 1);
});
