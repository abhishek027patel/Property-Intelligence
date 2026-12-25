import { ProblemError } from "../http/problem.ts";
import { CircuitOpenError } from "./circuit-breaker.ts";
import type { LlmAttachment, LlmMessage, LlmProvider, LlmRequest, LlmResponse } from "./integrations.ts";

/**
 * AI model adapters (SSOT 24–26, 5049: never hard-code one model provider). Plain HTTPS calls, no SDKs.
 * Pick one with LLM_PROVIDER; the rest of the platform only sees the LlmProvider port.
 *
 *   openai             OpenAI Chat Completions
 *   anthropic          Anthropic Messages API (Claude)
 *   gemini             Google Gemini generateContent
 *   openai-compatible  Any server with an OpenAI-style /chat/completions: Ollama or vLLM on our own
 *                      machines (data never leaves), Groq, Together, OpenRouter, Mistral, DeepSeek, Azure AI…
 *
 * Keys come only from environment variables. Errors never include the key or the provider's raw body.
 */

export type LlmProviderName = "openai" | "anthropic" | "gemini" | "openai-compatible";
export const LLM_PROVIDERS: LlmProviderName[] = ["openai", "anthropic", "gemini", "openai-compatible"];

type Fetch = typeof fetch;
type Options = { model: string; apiKey: string | null; baseUrl?: string | null; fetch?: Fetch; timeoutMs?: number };

function providerError(provider: string, status: number): ProblemError {
  const detail =
    status === 401 || status === 403
      ? "The AI provider rejected the credentials. Check LLM_API_KEY."
      : status === 429
        ? "The AI provider is rate limiting requests. Try again shortly."
        : `The AI provider returned an error (${status}).`;
  return new ProblemError(502, "ai-provider-error", "AI provider error", `${provider}: ${detail}`);
}

async function post(f: Fetch, provider: string, url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<unknown> {
  let res: Response;
  try {
    res = await f(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error instanceof CircuitOpenError) throw new ProblemError(503, "ai-provider-paused", "The AI service is not answering", "It keeps failing, so it is not asked for a moment. Everything else works; try again in a minute.");
    throw new ProblemError(504, "ai-provider-unreachable", "AI provider did not respond", `${provider}: no response within ${Math.round(timeoutMs / 1000)} s.`);
  }
  if (!res.ok) throw providerError(provider, res.status);
  return res.json();
}

function splitSystem(messages: LlmMessage[]): { system: string; rest: LlmMessage[] } {
  return { system: messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n"), rest: messages.filter((m) => m.role !== "system") };
}

/* Files sent with a message, in each provider's own format. Plain text stays a plain string. */

function openAiContent(m: LlmMessage): unknown {
  if (!m.attachments?.length) return m.content;
  return [
    ...m.attachments.map((a: LlmAttachment) =>
      a.mediaType === "application/pdf"
        ? { type: "file", file: { filename: a.name, file_data: `data:${a.mediaType};base64,${a.base64}` } }
        : { type: "image_url", image_url: { url: `data:${a.mediaType};base64,${a.base64}` } },
    ),
    { type: "text", text: m.content },
  ];
}

function anthropicContent(m: LlmMessage): unknown {
  if (!m.attachments?.length) return m.content;
  return [
    ...m.attachments.map((a: LlmAttachment) => ({ type: a.mediaType === "application/pdf" ? "document" : "image", source: { type: "base64", media_type: a.mediaType, data: a.base64 } })),
    { type: "text", text: m.content },
  ];
}

function geminiParts(m: LlmMessage): unknown[] {
  return [...(m.attachments ?? []).map((a: LlmAttachment) => ({ inlineData: { mimeType: a.mediaType, data: a.base64 } })), { text: m.content }];
}

/** OpenAI and every OpenAI-compatible server. */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name: string;
  private readonly o: Required<Omit<Options, "apiKey" | "baseUrl">> & { apiKey: string | null; baseUrl: string };

  constructor(name: "openai" | "openai-compatible", options: Options) {
    this.name = name;
    const baseUrl = options.baseUrl ?? (name === "openai" ? "https://api.openai.com/v1" : null);
    if (!baseUrl) throw new Error("LLM_PROVIDER=openai-compatible needs LLM_BASE_URL (for example http://localhost:11434/v1 for Ollama)");
    this.o = { model: options.model, apiKey: options.apiKey, baseUrl: baseUrl.replace(/\/$/, ""), fetch: options.fetch ?? fetch, timeoutMs: options.timeoutMs ?? 60_000 };
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const started = Date.now();
    // OpenAI's current models take max_completion_tokens; most compatible servers still read max_tokens.
    const limit = this.name === "openai" ? { max_completion_tokens: request.maxOutputTokens } : { max_tokens: request.maxOutputTokens };
    const data = (await post(this.o.fetch, this.name, `${this.o.baseUrl}/chat/completions`, this.o.apiKey ? { authorization: `Bearer ${this.o.apiKey}` } : {}, {
      model: this.o.model,
      messages: request.messages.map((m) => ({ role: m.role, content: openAiContent(m) })),
      ...limit,
    }, this.o.timeoutMs)) as { model?: string; choices?: { message?: { content?: string | null } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    return {
      text: data.choices?.[0]?.message?.content ?? "",
      provider: this.name,
      model: data.model ?? this.o.model,
      inputTokens: data.usage?.prompt_tokens ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
      latencyMs: Date.now() - started,
    };
  }
}

/** Anthropic Messages API. */
export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic";
  private readonly o: { model: string; apiKey: string; baseUrl: string; fetch: Fetch; timeoutMs: number };

  constructor(options: Options) {
    if (!options.apiKey) throw new Error("LLM_PROVIDER=anthropic needs LLM_API_KEY");
    this.o = { model: options.model, apiKey: options.apiKey, baseUrl: (options.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, ""), fetch: options.fetch ?? fetch, timeoutMs: options.timeoutMs ?? 60_000 };
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const started = Date.now();
    const { system, rest } = splitSystem(request.messages);
    const data = (await post(this.o.fetch, this.name, `${this.o.baseUrl}/v1/messages`, { "x-api-key": this.o.apiKey, "anthropic-version": "2023-06-01" }, {
      model: this.o.model,
      max_tokens: request.maxOutputTokens,
      ...(system ? { system } : {}),
      messages: rest.map((m) => ({ role: m.role, content: anthropicContent(m) })),
    }, this.o.timeoutMs)) as { model?: string; content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    return {
      text: (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join(""),
      provider: this.name,
      model: data.model ?? this.o.model,
      inputTokens: data.usage?.input_tokens ?? 0,
      outputTokens: data.usage?.output_tokens ?? 0,
      latencyMs: Date.now() - started,
    };
  }
}

/** Google Gemini generateContent. */
export class GeminiProvider implements LlmProvider {
  readonly name = "gemini";
  private readonly o: { model: string; apiKey: string; baseUrl: string; fetch: Fetch; timeoutMs: number };

  constructor(options: Options) {
    if (!options.apiKey) throw new Error("LLM_PROVIDER=gemini needs LLM_API_KEY");
    this.o = { model: options.model, apiKey: options.apiKey, baseUrl: (options.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, ""), fetch: options.fetch ?? fetch, timeoutMs: options.timeoutMs ?? 60_000 };
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const started = Date.now();
    const { system, rest } = splitSystem(request.messages);
    const data = (await post(this.o.fetch, this.name, `${this.o.baseUrl}/models/${encodeURIComponent(this.o.model)}:generateContent`, { "x-goog-api-key": this.o.apiKey }, {
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents: rest.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: geminiParts(m) })),
      generationConfig: { maxOutputTokens: request.maxOutputTokens },
    }, this.o.timeoutMs)) as { modelVersion?: string; candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } };
    return {
      text: (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join(""),
      provider: this.name,
      model: data.modelVersion ?? this.o.model,
      inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
      latencyMs: Date.now() - started,
    };
  }
}

export function createLlmProvider(name: LlmProviderName, options: Options): LlmProvider {
  switch (name) {
    case "openai":
    case "openai-compatible":
      return new OpenAiCompatibleProvider(name, options);
    case "anthropic":
      return new AnthropicProvider(options);
    case "gemini":
      return new GeminiProvider(options);
  }
}
