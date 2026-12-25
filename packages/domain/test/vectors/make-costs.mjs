// Writes costs.json: what costItemProblems() says. document-service (Python) has to say the same.
//   node packages/domain/test/vectors/make-costs.mjs
import { writeFileSync } from "node:fs";
import { costItemProblems } from "../../src/cost-library.ts";

const item = { title: "Socket replacement", system: "Electrical", unit: "point", minPerUnit: 350, maxPerUnit: 900, cities: [], assumptions: "standard modular fitting and testing", exclusions: "rewiring", confidence: "MEDIUM", source: "3 vendor quotes, Indore", active: true };
const problems = [["fine", {}], ["one figure", { minPerUnit: 900 }], ["low above high", { minPerUnit: 901 }], ["far too large", { maxPerUnit: 10_000_001 }], ["just within", { maxPerUnit: 10_000_000 }],
  ["nothing said", { title: "  a ", assumptions: "  short  ", exclusions: "", source: "me" }], ["flooring by the square foot", { design: "FLOOR", unit: "sq ft" }], ["flooring by the piece", { design: "FLOOR", unit: "piece" }],
  ["a sofa by the job", { design: "SOFA", unit: "job" }], ["a sofa by the piece", { design: "SOFA", unit: "piece" }], ["not for designs", { design: null }]]
  .map(([name, change]) => ({ name, item: { ...item, ...change }, expected: costItemProblems({ ...item, ...change }) }));
writeFileSync(new URL("./costs.json", import.meta.url), `${JSON.stringify({ problems }, null, 1)}\n`);
