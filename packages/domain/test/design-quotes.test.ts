import { test } from "node:test";
import assert from "node:assert/strict";
import type { CostItem } from "../src/cost-library.ts";
import { ITEM_TYPES, templateById, type DesignData, type DesignItem, type ItemType } from "../src/design.ts";
import { pricedParts } from "../src/design-parts.ts";
import { designQuoteProblems, estimateForParts, linesForTrade, partText, requestTitle, sharedPart, tradesFor, type DesignQuoteInput } from "../src/design-quotes.ts";
import { readDesignRequest } from "../src/design-requests.ts";
import { leadView, quoteProblems, type QuoteRequest } from "../src/vendors.ts";

const item = (id: string, type: ItemType, o: Partial<DesignItem> = {}): DesignItem => ({ id, roomId: "r", type, name: ITEM_TYPES[type].name, x: 0, y: 0, width: ITEM_TYPES[type].width, depth: ITEM_TYPES[type].depth, height: ITEM_TYPES[type].height, rotation: 0, status: "PROPOSED", finish: null, ...o });
const home: DesignData = { rooms: [{ id: "r", name: "Bedroom", type: "BEDROOM", x: 0, y: 0, width: 4000, depth: 3000, ceilingHeight: 3000, measurement: "INSPECTOR" }], openings: [], style: null, items: [item("w", "WARDROBE", { width: 1300, finish: "white matte" }), item("s", "SOFA"), item("f", "FRIDGE"), item("b", "BASIN"), item("t", "DESK", { status: "EXISTING" })] };
const { lines } = pricedParts(home, [], "Indore");
const input: DesignQuoteInput = { version: 1, category: "Carpentry", partIds: ["w"], city: "Indore", note: "", consent: true };

test("each trade is offered only what it does; owned things and shop goods to nobody", () => {
  const ids = (t: Parameters<typeof linesForTrade>[1]) => linesForTrade(lines, t).map((l) => l.id);
  assert.deepEqual(ids("Carpentry"), ["w"]);
  assert.deepEqual(ids("Plumbing"), ["b"]);
  assert.deepEqual(ids("Painting"), ["surface-wall_paint"]);
  assert.deepEqual(ids("Interior works"), ["w", "s", "b", "surface-floor", "surface-wall_paint"]);
  assert.deepEqual(ids("Pest control"), []);
  assert.deepEqual(tradesFor(lines), ["Plumbing", "Painting", "Carpentry", "Interior works"]);
});

test("a request needs consent, parts of that trade, a city and no contact details", () => {
  assert.deepEqual(designQuoteProblems(input, lines), []);
  const p = (o: Partial<DesignQuoteInput>) => designQuoteProblems({ ...input, ...o }, lines).join(" ");
  assert.match(p({ consent: false }), /Agree to share/);
  assert.match(p({ partIds: [] }), /at least one/);
  assert.match(p({ partIds: ["s"] }), /not carpentry work/);
  assert.match(p({ partIds: ["ghost"] }), /Choose them again/);
  assert.match(p({ city: " " }), /which city/);
  assert.match(p({ note: "Call 98765 43210" }), /phone numbers/);
  const named = pricedParts({ ...home, rooms: [{ ...home.rooms[0]!, name: "Ring 9876543210" }] }, [], null).lines;
  assert.match(designQuoteProblems(input, named).join(), /phone numbers/, "a room's name counts too");
});

test("parts read well, and make valid quote lines", () => {
  const w = sharedPart(lines.find((l) => l.id === "w")!);
  assert.equal(partText(w), `1 × Wardrobe, 1,300 × 600 × ${ITEM_TYPES.WARDROBE.height.toLocaleString("en-IN")} mm, white matte (Bedroom)`);
  assert.ok(!("estimate" in w), "vendors never get our estimate");
  assert.equal(requestTitle("Interior works", lines.map(sharedPart)), "Interior works: Wardrobe, Sofa and 5 more");
  const all = pricedParts(templateById("2bhk")!.data, [], null).lines.filter((l) => l.kind !== "OWNED").map(sharedPart);
  assert.deepEqual(quoteProblems({ lines: all.map((x) => ({ description: partText(x), amountInr: 100 })), gstIncluded: true, validUntil: "2026-12-30", startWithinDays: 1, durationDays: 1, warrantyMonths: 0, warrantyTerms: "", notes: "" }, "2026-12-23"), [], "sizes are not mistaken for phone numbers");
});

test("quotes are compared only when every chosen part has an estimate", () => {
  const rate = { id: "R", title: "Test", system: "Interior", unit: "piece", minPerUnit: 1000, maxPerUnit: 2000, cities: [], assumptions: "test only", exclusions: "delivery", confidence: "LOW", source: "Test data", active: true, updatedAt: "2026-12-01", updatedBy: "t", design: "WARDROBE" } satisfies CostItem;
  const some = pricedParts(home, [rate], null).lines;
  assert.deepEqual(estimateForParts(some.filter((l) => l.id === "w"))?.range, { min: 1000, max: 2000 });
  assert.equal(estimateForParts(some.filter((l) => ["w", "s"].includes(l.id))), null);
  assert.equal(estimateForParts([]), null);
});

test("a lead shows the parts, not the design, the customer or the estimate", () => {
  const request: QuoteRequest = { id: "Q", propertyId: null, customerId: "c-1", startedBy: "customer", findingId: null, designId: "DES-1", design: { designId: "DES-1", version: 2, approximate: false, parts: lines.map(sharedPart) }, category: "Carpentry", city: "Indore", propertyType: "Home", title: "T", scope: "S", sharedEvidence: [], estimate: { min: 1, max: 2 }, estimateBasis: "b", consentAt: "", invitedVendorIds: ["v"], status: "OPEN", createdAt: "", expiresAt: "", acceptedQuoteId: null, closedReason: null };
  const lead = leadView(request);
  assert.doesNotMatch(JSON.stringify(lead), /DES-1|c-1|estimate|invited/);
  assert.equal(lead.design!.parts.length, lines.length);
  assert.equal(leadView({ ...request, design: undefined, designId: undefined }).design, null, "requests from before designs still work");
});

test("asking for quotes in the chat points to the right place", () => {
  const r = readDesignRequest(home, "Can I get quotes for this?");
  assert.match(r.notes[0]!, /Quotes from makers/);
  assert.equal(r.rulesOnly, true);
});
