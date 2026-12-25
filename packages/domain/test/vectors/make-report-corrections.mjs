// Writes report-corrections.json (rules after a report is approved) and the corrected case in publish.json; inspection-service
// (Java) has to give the same.
//   node packages/domain/test/vectors/make-report-corrections.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { publishWorkspace } from "../../src/publish.ts";
import { correctedReportProblems, reportCorrectionDecisionProblem, reportCorrectionProblems } from "../../src/report-corrections.ts";

const findings = [{ id: "F-1", title: "Crack" }], good = { about: "F-1", wrong: "The crack is in the hall.", suggestion: "Say hall, not bedroom." };
const problems = [["fine", good, 0], ["about the costs", { ...good, about: "COSTS" }, 9], ["an unknown part", { ...good, about: "F-9" }, 0], ["too short", { ...good, wrong: "  no       ", suggestion: "" }, 0],
  ["too long", { ...good, wrong: "x".repeat(1001) }, 0], ["ten waiting", good, 10]].map(([name, input, waiting]) => ({ name, input, waiting, expected: reportCorrectionProblems(input, findings, waiting) }));
const decision = ["OPEN", "ACCEPTED", "REJECTED", "PUBLISHED"].flatMap((status) => ["ACCEPTED", "REJECTED"].flatMap((to) => ["", "The photo shows it."].map((note) =>
  ({ name: `${status} to ${to}${note ? " with a reason" : ""}`, status, decision: to, note, expected: reportCorrectionDecisionProblem({ status }, to, note) }))));
const publish = [["nothing changed, no note", 1, " "], ["changed, no note", 2, "short"], ["ready", 2, "The room was wrong."]].map(([name, version, note]) => ({ name, version, note, expected: correctedReportProblems({ version: 1 }, { version }, note) }));
writeFileSync(new URL("./report-corrections.json", import.meta.url), `${JSON.stringify({ problems, decision, publish }, null, 1)}\n`);

const file = new URL("./publish.json", import.meta.url), all = JSON.parse(readFileSync(file, "utf8")), name = "corrected twice after delivery";
const input = { ...all.publishWorkspace[0].input, corrections: [{ at: "2026-12-26T09:00:00.000Z", version: 4, text: "The room was wrong." }, { at: "2026-12-27T09:00:00.000Z", version: 6, text: "The amount was wrong." }] };
all.publishWorkspace = [...all.publishWorkspace.filter((c) => c.name !== name), { name, input, expected: publishWorkspace(input) }];
writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
