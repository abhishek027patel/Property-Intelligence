import { test } from "node:test";
import assert from "node:assert/strict";
import { createLlmProvider } from "../src/platform/llm-providers.ts";
import type { LlmRequest } from "../src/platform/integrations.ts";

const request: LlmRequest = {
  feature: "assistant",
  promptVersion: "t",
  maxOutputTokens: 100,
  messages: [
    { role: "system", content: "Use only the records." },
    { role: "user", content: "Is there damp?" },
  ],
};

function recorder(reply: unknown, status = 200) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const f: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    return new Response(JSON.stringify(reply), { status, headers: { "content-type": "application/json" } });
  };
  return { f, calls };
}

test("OpenAI: chat completions with bearer key", async () => {
  const r = recorder({ model: "m-1", choices: [{ message: { content: "F-014 shows damp." } }], usage: { prompt_tokens: 12, completion_tokens: 5 } });
  const out = await createLlmProvider("openai", { model: "m-1", apiKey: "k", fetch: r.f }).complete(request);
  assert.equal(r.calls[0]?.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(r.calls[0]?.headers.authorization, "Bearer k");
  assert.equal(r.calls[0]?.body.max_completion_tokens, 100);
  assert.deepEqual([out.text, out.provider, out.inputTokens, out.outputTokens], ["F-014 shows damp.", "openai", 12, 5]);
});

test("OpenAI-compatible (e.g. Ollama on our own machine): base URL, key optional", async () => {
  const r = recorder({ choices: [{ message: { content: "ok" } }] });
  const out = await createLlmProvider("openai-compatible", { model: "llama3.1", apiKey: null, baseUrl: "http://localhost:11434/v1/", fetch: r.f }).complete(request);
  assert.equal(r.calls[0]?.url, "http://localhost:11434/v1/chat/completions");
  assert.equal(r.calls[0]?.headers.authorization, undefined);
  assert.equal(r.calls[0]?.body.max_tokens, 100);
  assert.equal(out.model, "llama3.1");
  assert.throws(() => createLlmProvider("openai-compatible", { model: "x", apiKey: null }), /LLM_BASE_URL/);
});

test("Anthropic: system prompt separate, x-api-key header", async () => {
  const r = recorder({ model: "c-1", content: [{ type: "text", text: "Yes, see F-014." }], usage: { input_tokens: 20, output_tokens: 6 } });
  const out = await createLlmProvider("anthropic", { model: "c-1", apiKey: "k", fetch: r.f }).complete(request);
  assert.equal(r.calls[0]?.url, "https://api.anthropic.com/v1/messages");
  assert.equal(r.calls[0]?.headers["x-api-key"], "k");
  assert.equal(r.calls[0]?.body.system, "Use only the records.");
  assert.deepEqual(r.calls[0]?.body.messages, [{ role: "user", content: "Is there damp?" }]);
  assert.deepEqual([out.text, out.inputTokens], ["Yes, see F-014.", 20]);
  assert.throws(() => createLlmProvider("anthropic", { model: "c-1", apiKey: null }), /LLM_API_KEY/);
});

test("Gemini: systemInstruction and contents", async () => {
  const r = recorder({ candidates: [{ content: { parts: [{ text: "Damp at F-014." }] } }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4 } });
  const out = await createLlmProvider("gemini", { model: "g-1", apiKey: "k", fetch: r.f }).complete(request);
  assert.match(r.calls[0]?.url ?? "", /\/models\/g-1:generateContent$/);
  assert.equal(r.calls[0]?.headers["x-goog-api-key"], "k");
  assert.deepEqual(r.calls[0]?.body.contents, [{ role: "user", parts: [{ text: "Is there damp?" }] }]);
  assert.deepEqual([out.text, out.outputTokens], ["Damp at F-014.", 4]);
});

test("provider errors are clear and never echo the key or raw body", async () => {
  const r = recorder({ error: { message: "invalid key sk-secret" } }, 401);
  await assert.rejects(createLlmProvider("openai", { model: "m", apiKey: "sk-secret", fetch: r.f }).complete(request), (e: Error & { status?: number }) => {
    assert.equal(e.status, 502);
    assert.ok(!e.message.includes("sk-secret") && !JSON.stringify(e).includes("sk-secret"));
    return /credentials/.test(e.message);
  });
});

test("files go to each provider in its own format (PDF as a document, photo as an image)", async () => {
  const withFiles: LlmRequest = {
    ...request,
    messages: [
      { role: "system", content: "Read the document." },
      { role: "user", content: "Extract the details.", attachments: [{ mediaType: "application/pdf", base64: "UERG", name: "deed.pdf" }, { mediaType: "image/jpeg", base64: "SlBH", name: "wall.jpg" }] },
    ],
  };
  const openai = recorder({ choices: [{ message: { content: "{}" } }] });
  await createLlmProvider("openai", { model: "m", apiKey: "k", fetch: openai.f }).complete(withFiles);
  assert.deepEqual((openai.calls[0]?.body.messages as unknown[])[1], {
    role: "user",
    content: [
      { type: "file", file: { filename: "deed.pdf", file_data: "data:application/pdf;base64,UERG" } },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,SlBH" } },
      { type: "text", text: "Extract the details." },
    ],
  });

  const anthropic = recorder({ content: [{ type: "text", text: "{}" }] });
  await createLlmProvider("anthropic", { model: "c", apiKey: "k", fetch: anthropic.f }).complete(withFiles);
  assert.deepEqual(anthropic.calls[0]?.body.messages, [{
    role: "user",
    content: [
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: "UERG" } },
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "SlBH" } },
      { type: "text", text: "Extract the details." },
    ],
  }]);

  const gemini = recorder({ candidates: [{ content: { parts: [{ text: "{}" }] } }] });
  await createLlmProvider("gemini", { model: "g", apiKey: "k", fetch: gemini.f }).complete(withFiles);
  assert.deepEqual(gemini.calls[0]?.body.contents, [{ role: "user", parts: [{ inlineData: { mimeType: "application/pdf", data: "UERG" } }, { inlineData: { mimeType: "image/jpeg", data: "SlBH" } }, { text: "Extract the details." }] }]);
});
