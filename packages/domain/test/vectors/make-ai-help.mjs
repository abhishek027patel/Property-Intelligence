// Writes ai-help.json: what the AI rules accept, drop and refuse. ai-service (and document-service for the staff decision), in
// Python, have to do the same. Synthetic text only.
//   node packages/domain/test/vectors/make-ai-help.mjs
import { writeFileSync } from "node:fs";
import { aiHelp } from "../ai-help-cases.ts";

const run = (fn) => { try { return { expected: fn() }; } catch (error) { return { error: error.message }; } };
writeFileSync(new URL("./ai-help.json", import.meta.url), `${JSON.stringify(aiHelp(run), null, 1)}\n`);
