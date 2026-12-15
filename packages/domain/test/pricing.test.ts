import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogueProblems, discountFor, listPrice, offerProblem, quote, type Offer, type Product } from "../src/pricing.ts";
import { cityServed, siteProblems, visibleAnnouncement } from "../src/site.ts";
import { defaultSettings, settingsProblems, withDefaults } from "../src/settings.ts";

const inspection: Product = {
  name: "Inspection + Report", description: "On-site inspection and report.", siteVisit: true, priceInr: 14_900,
  cityPrices: [{ city: "Pune", priceInr: 16_900 }], available: true,
};
const review: Product = { name: "Digital Review", description: "Review of your documents.", siteVisit: false, priceInr: 4_900, cityPrices: [], available: true };
const offer = (o: Partial<Offer>): Offer => ({
  id: "O1", label: "Launch offer", code: null, kind: "PERCENT", value: 10, products: [], cities: [], validFrom: null, validTo: null, maxUses: null, active: true, ...o,
});
const AT = "2026-12-15T10:00:00.000Z";
const base = { products: [inspection, review], uses: {}, at: AT, coupon: null };

test("the city price applies where set, the base price elsewhere, whatever the case of the city", () => {
  assert.equal(listPrice(inspection, " pune "), 16_900);
  assert.equal(listPrice(inspection, "Indore"), 14_900);
});

test("an offer applies by itself; a coupon needs its code; the better one wins and they never stack", () => {
  const offers = [offer({}), offer({ id: "C1", label: "Friends", code: "FRIEND500", kind: "FLAT", value: 500 }), offer({ id: "C2", label: "Big", code: "BIG20", value: 20 })];
  const plain = quote({ ...base, offers, product: "Inspection + Report", city: "Indore" });
  assert.deepEqual(plain, { product: "Inspection + Report", city: "Indore", listPriceInr: 14_900, discountInr: 1_490, priceInr: 13_410,
    offer: { id: "O1", label: "Launch offer", code: null }, couponProblem: null });
  const smaller = quote({ ...base, offers, product: "Inspection + Report", city: "Indore", coupon: "friend500" });
  assert.ok(!("problem" in smaller));
  assert.equal(smaller.priceInr, 13_410);
  assert.equal(smaller.couponProblem, "A better offer already applies.");
  const bigger = quote({ ...base, offers, product: "Inspection + Report", city: "Indore", coupon: " big20 " });
  assert.ok(!("problem" in bigger));
  assert.deepEqual([bigger.priceInr, bigger.offer?.code, bigger.couponProblem], [11_920, "BIG20", null]);
});

test("a coupon that cannot be used says why, and the quote stands without it", () => {
  const offers = [offer({ id: "C1", code: "PUNE10", cities: ["Pune"] }), offer({ id: "C2", code: "ONCE", maxUses: 1 }), offer({ id: "C3", code: "LATER", validFrom: "2027-01-01T00:00:00.000Z" }),
    offer({ id: "C4", code: "OLD", validTo: "2026-01-01T00:00:00.000Z" }), offer({ id: "C5", code: "OFF", active: false }), offer({ id: "C6", code: "REVIEW", products: ["Digital Review"] })];
  const q = (coupon: string) => quote({ ...base, offers, uses: { C2: 1 }, product: "Inspection + Report", city: "Indore", coupon });
  const reasons = ["PUNE10", "ONCE", "LATER", "OLD", "OFF", "REVIEW", "NOPE"].map((c) => {
    const r = q(c);
    return "problem" in r ? r.problem : [r.priceInr, r.couponProblem];
  });
  assert.deepEqual(reasons, [
    [14_900, "This code does not apply in Indore."],
    [14_900, "This code has been used up."],
    [14_900, "This code is not valid yet."],
    [14_900, "This code has expired."],
    [14_900, "This code is not active."],
    [14_900, "This code does not apply to Inspection + Report."],
    [14_900, "This code is not valid."],
  ]);
});

test("a discount never takes the price below ₹100", () => {
  assert.equal(discountFor(offer({ kind: "FLAT", value: 50_000 }), 4_900), 4_800);
  assert.equal(discountFor(offer({ kind: "PERCENT", value: 90 }), 150), 50);
  const atFloor = quote({ ...base, products: [{ ...review, priceInr: 100 }], offers: [offer({ code: "ZERO" })], product: "Digital Review", city: "Indore", coupon: "ZERO" });
  assert.ok(!("problem" in atFloor));
  assert.deepEqual([atFloor.priceInr, atFloor.offer, atFloor.couponProblem], [100, null, "This code gives no discount on this price."]);
});

test("an unknown or unavailable product cannot be quoted", () => {
  assert.deepEqual(quote({ ...base, offers: [], product: "Valuation", city: "Indore" }), { problem: "This product is not available right now." });
  assert.deepEqual(quote({ ...base, products: [{ ...review, available: false }], offers: [], product: "Digital Review", city: "Indore" }), { problem: "This product is not available right now." });
});

test("offer checks", () => {
  assert.equal(offerProblem(offer({ validTo: AT }), "Digital Review", "Indore", AT, 0), null);
  assert.equal(offerProblem(offer({ maxUses: 2 }), "Digital Review", "Indore", AT, 1), null);
});

test("the catalogue is checked before saving", () => {
  assert.deepEqual(catalogueProblems([inspection, review], [offer({})]), []);
  assert.deepEqual(catalogueProblems([], []), ["Add at least one product."]);
  assert.deepEqual(catalogueProblems([{ ...review, name: "digital review " }, review], []), ["Digital Review: listed twice."]);
  assert.deepEqual(catalogueProblems([{ ...inspection, cityPrices: [{ city: "Pune", priceInr: 50 }, { city: "pune", priceInr: 200 }] }], []), [
    "Inspection + Report in Pune: price must be a whole number of rupees between ₹100 and ₹10,00,000.",
    "Inspection + Report: pune has two prices.",
  ]);
  assert.deepEqual(catalogueProblems([review], [
    offer({ id: "A", code: "bad code" }), offer({ id: "B", code: "SAME" }), offer({ id: "C", code: "SAME", kind: "PERCENT", value: 95 }),
    offer({ id: "D", kind: "FLAT", value: 0, validFrom: "2027-01-02T00:00:00.000Z", validTo: "2027-01-01T00:00:00.000Z", maxUses: 0, products: ["Valuation"] }),
  ]), [
    "Launch offer: a code is 4–20 capital letters or digits.",
    "Launch offer: the code SAME is used twice.",
    "Launch offer: percent off must be a whole number from 1 to 90.",
    "Launch offer: rupees off must be a whole number of at least ₹1.",
    "Launch offer: the end must be after the start.",
    "Launch offer: the number of uses must be at least 1.",
    "Launch offer: there is no product called Valuation.",
  ]);
});

test("site controls: cities served, the banner window and its checks", () => {
  assert.equal(cityServed([], "Anywhere"), true);
  assert.equal(cityServed(["Indore"], " indore"), true);
  assert.equal(cityServed(["Indore"], "Pune"), false);
  const a = { text: " Inspections resume on Monday. ", tone: "info" as const, active: true, startsAt: "2026-12-14T00:00:00.000Z", endsAt: "2026-12-20T00:00:00.000Z" };
  assert.deepEqual(visibleAnnouncement(a, AT), { text: "Inspections resume on Monday.", tone: "info" });
  assert.equal(visibleAnnouncement({ ...a, active: false }, AT), null);
  assert.equal(visibleAnnouncement(a, "2026-12-21T00:00:00.000Z"), null);
  assert.deepEqual(siteProblems({ announcement: { ...a, text: "Hi" }, cities: ["Indore", "indore", "X"] }), [
    "Announcement: write at least 5 characters, or turn it off.",
    "indore: listed twice.",
    '"X": a city needs 2–60 characters.',
  ]);
});

test("settings saved before dynamic pricing load with the new fields", () => {
  const old = withDefaults({ products: [{ name: "Digital Review", priceInr: 3_900, description: "Old description here.", available: true }], aiPrices: [] });
  assert.deepEqual(old.products, [{ name: "Digital Review", description: "Old description here.", siteVisit: false, priceInr: 3_900, cityPrices: [], available: true }]);
  assert.deepEqual(old.offers, []);
  assert.equal(old.features.bookings, true);
  assert.deepEqual(settingsProblems(defaultSettings()), []);
});
