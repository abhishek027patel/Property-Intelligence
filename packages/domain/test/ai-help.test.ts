import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { eraseDocument } from "../src/privacy.ts";
import type { StoredDocument } from "../src/documents.ts";
import { aiHelp } from "./ai-help-cases.ts";

test("the shared AI cases are what the rules say now (run vectors/make-ai-help.mjs after a change)", () => {
  const run = (fn: () => unknown) => { try { return { expected: fn() }; } catch (error) { return { error: (error as Error).message }; } };
  const stored: unknown = JSON.parse(readFileSync(new URL("./vectors/ai-help.json", import.meta.url), "utf8"));
  assert.deepEqual(JSON.parse(JSON.stringify(aiHelp(run))), stored);
});

test("deleting a customer's documents also deletes what the AI read in them", () => {
  const erased = eraseDocument({ id: "DOC-1", fileName: "deed.pdf", notes: [], aiReview: { summary: "Sold by A. Shah" } } as unknown as StoredDocument);
  assert.doesNotMatch(JSON.stringify(erased), /Shah|aiReview/);
});
