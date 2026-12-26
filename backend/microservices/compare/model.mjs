// A stand-in for an AI model, for the comparison only: an OpenAI-style server that answers by fixed rules. Its answers carry a
// fingerprint of the whole question, so the comparison also shows that both backends ask exactly the same: the same prompt,
// the same records and the same file. Never a real model, and never used outside tests.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

/** Ids that differ on every run do not count. Letters only: the assistant may not write figures it was not given. */
const fingerprint = (body) => createHash("sha256").update(JSON.stringify({ messages: body.messages, max: body.max_tokens })
  .replace(/PI-IND-20\d\d-\d{6}/g, "PI").replace(/JOB-[0-9A-Z]+/g, "JOB").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "ID"))
  .digest("hex").slice(0, 24).replace(/[0-9a-f]/g, (c) => "abcdefghijklmnop"[parseInt(c, 16)]);

function answer(body) {
  const system = body.messages[0].content, last = body.messages.at(-1).content, text = typeof last === "string" ? last : last.at(-1).text, seen = `seen ${fingerprint(body)}`;
  if (/read one property document/.test(system)) {
    return JSON.stringify({ summary: `The document records a sale of the flat (${seen}).`, warnings: ["The second page is hard to read."], fields: [
      { key: "seller", value: "A. Shah", page: 1, quote: "sold by A. Shah" }, { key: "buyer", value: "", page: 1, quote: "" }, { key: "colour", value: "blue", page: 1, quote: "blue" }] });
  }
  if (/draft wording/.test(system)) {
    return `\`\`\`json\n${JSON.stringify({ decisionSignal: "Proceed with one check.", summary: `Small cracks were seen in a wall during the visit (${seen}).`, nextSteps: "Ask a structural engineer to look at the wall.",
      findings: [...text.matchAll(/^Finding (\S+) /gm)].map((m) => ({ id: m[1], summary: "A thin crack was seen.", recommendation: "Ask an engineer.", confidenceBasis: "One photo." })).concat({ id: "F-NOPE", summary: "x", recommendation: "x", confidenceBasis: "x" }), warnings: [] })}\n\`\`\``;
  }
  if (/check inspection photos/.test(system)) return JSON.stringify({ description: `A wall with a thin crack (${seen}).`, matchesItem: "yes", quality: "usable", visibleConcerns: ["Thin crack", "Damage caused by water"] });
  if (/interior design assistant/.test(system)) return JSON.stringify({ changes: [{ do: "add", type: "PLANT", room: /^Room (\S+)/m.exec(text)?.[1] ?? "living" }], reply: `Plants and darker wood suit that (${seen}).`, notDone: ["The sound of rain"] });
  if (/safe/i.test(text.split("Question: ").at(-1))) return "Yes, the building is safe and the title is clear.";
  return `The records do not say that. Ask our team (${seen}).`;
}

createServer(async (req, res) => {
  const parts = [];
  for await (const p of req) parts.push(p);
  if (req.method !== "POST") return void res.writeHead(200).end("ok");
  const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ model: "stand-in", choices: [{ message: { content: answer(body) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
}).listen(Number(process.env.PORT ?? 8099), () => console.log("stand-in model ready"));
