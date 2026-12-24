import { test } from "node:test";
import assert from "node:assert/strict";
import { amountDue, amountProblem, balance, matchesRecords } from "../src/payments.ts";

const job = (payment: "PENDING" | "PAID" | "REFUND_PENDING" | "REFUNDED", review = 0) => ({ priceInr: 8999, payment, paymentReview: review ? { at: "", reason: "", amountInr: review } : null });
const paid = (n: number) => ({ kind: "PAYMENT" as const, amountInr: n });
const back = (n: number) => ({ kind: "REFUND" as const, amountInr: n });

test("a booking is paid in full or not at all", () => {
  const none = balance([]);
  assert.equal(amountProblem("PAYMENT", 8999, "", job("PENDING"), none), null);
  assert.match(amountProblem("PAYMENT", 1, "", job("PENDING"), none) ?? "", /full amount, ₹8,999\./);
  assert.match(amountProblem("PAYMENT", 9000, "", job("PENDING"), none) ?? "", /full amount/);
  assert.equal(amountDue("PAYMENT", job("PENDING"), balance([paid(1000)])), 7999, "a short online payment leaves the rest");
});

test("a refund is what was received; less needs a reason, more is refused", () => {
  const b = balance([paid(8999)]);
  assert.equal(amountProblem("REFUND", 8999, "", job("REFUND_PENDING"), b), null);
  assert.match(amountProblem("REFUND", 9000, "x", job("REFUND_PENDING"), b) ?? "", /At most/);
  assert.match(amountProblem("REFUND", 5000, " ", job("REFUND_PENDING"), b) ?? "", /why less/);
  assert.equal(amountProblem("REFUND", 5000, "Agreed with the customer", job("REFUND_PENDING"), b), null);
  assert.equal(amountDue("REFUND", job("REFUND_PENDING"), balance([])), 8999, "paid before records were kept");
  assert.equal(amountDue("REFUND", job("PAID", 8999), balance([paid(8999), paid(8999)])), 8999, "paid twice: one goes back");
  assert.equal(amountDue("REFUND", job("PAID"), b), 0);
});

test("records and status are compared in every state", () => {
  assert.equal(matchesRecords(job("PENDING"), balance([])), true);
  assert.equal(matchesRecords(job("PENDING"), balance([paid(8999)])), false);
  assert.equal(matchesRecords(job("PAID"), balance([])), false);
  assert.equal(matchesRecords(job("PAID"), balance([paid(8999)])), true);
  assert.equal(matchesRecords(job("PAID"), balance([paid(8999), paid(8999)])), false);
  assert.equal(matchesRecords(job("REFUND_PENDING"), balance([paid(8999)])), true);
  assert.equal(matchesRecords(job("REFUNDED"), balance([paid(8999), back(8999)])), true);
  assert.equal(matchesRecords(job("REFUNDED"), balance([paid(8999)])), false);
});
