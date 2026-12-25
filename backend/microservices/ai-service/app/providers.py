"""Model provider adapters over plain HTTPS (standard library only, no vendor SDKs)."""
import json
import os
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from urllib.parse import quote

from .breaker import CircuitBreaker, CircuitOpen, unwell
from .llm import Completion, LLMProvider, Message, NotConfiguredProvider

PROVIDERS = ("openai", "anthropic", "gemini", "openai-compatible")

# (url, headers, body, timeout) -> (status, parsed JSON)
Transport = Callable[[str, dict[str, str], dict, float], tuple[int, dict]]


class ProviderError(Exception):
    """Provider failed. The message never contains the API key or the provider's raw response."""

    def __init__(self, provider: str, status: int):
        reason = {401: "rejected the credentials (check LLM_API_KEY)", 403: "rejected the credentials (check LLM_API_KEY)", 429: "is rate limiting requests",
                  503: "is not answering; try again in a minute"}.get(status, f"returned an error ({status})")
        super().__init__(f"{provider} {reason}")
        self.status = status


def http_transport(url: str, headers: dict[str, str], body: dict, timeout: float) -> tuple[int, dict]:
    if not url.startswith(("https://", "http://")):
        raise ValueError("LLM provider URLs must use http or https")
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"content-type": "application/json", **headers}, method="POST")  # noqa: S310 — scheme checked above
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:  # noqa: S310 — scheme checked above
            return res.status, json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, {}
    except (urllib.error.URLError, TimeoutError):
        return 504, {}


# One per process: provider_from_env() builds the adapter anew for each request.
BREAKER = CircuitBreaker("AI model")


def guarded(transport: Transport, breaker: CircuitBreaker = BREAKER) -> Transport:
    """While the provider is paused nobody waits for it: the answer is 503 at once."""
    def call(url: str, headers: dict[str, str], body: dict, timeout: float) -> tuple[int, dict]:
        try:
            return breaker.run(lambda: transport(url, headers, body, timeout), failed=lambda r: unwell(r[0]))
        except CircuitOpen:
            return 503, {}

    return call


def _split(messages: list[Message]) -> tuple[str, list[Message]]:
    return "\n\n".join(m.content for m in messages if m.role == "system"), [m for m in messages if m.role != "system"]


# Files sent with a message, in each provider's own format. Plain text stays a plain string.

def _openai(m: Message) -> object:
    if not m.attachments:
        return m.content
    return [*({"type": "file", "file": {"filename": a.name, "file_data": f"data:{a.media_type};base64,{a.base64}"}} if a.media_type == "application/pdf"
              else {"type": "image_url", "image_url": {"url": f"data:{a.media_type};base64,{a.base64}"}} for a in m.attachments), {"type": "text", "text": m.content}]


def _anthropic(m: Message) -> object:
    if not m.attachments:
        return m.content
    return [*({"type": "document" if a.media_type == "application/pdf" else "image", "source": {"type": "base64", "media_type": a.media_type, "data": a.base64}}
              for a in m.attachments), {"type": "text", "text": m.content}]


def _gemini(m: Message) -> list[dict]:
    return [*({"inlineData": {"mimeType": a.media_type, "data": a.base64}} for a in m.attachments), {"text": m.content}]


class OpenAICompatibleProvider:
    def __init__(self, name: str, api_key: str | None, base_url: str | None, transport: Transport = http_transport, timeout: float = 60):
        base = base_url or ("https://api.openai.com/v1" if name == "openai" else None)
        if not base:
            raise RuntimeError("LLM_PROVIDER=openai-compatible needs LLM_BASE_URL (e.g. http://localhost:11434/v1 for Ollama)")
        self.name, self.api_key, self.base, self.transport, self.timeout = name, api_key, base.rstrip("/"), transport, timeout

    def complete(self, model: str, messages: list[Message], max_output_tokens: int) -> Completion:
        start = time.monotonic()
        limit = {"max_completion_tokens": max_output_tokens} if self.name == "openai" else {"max_tokens": max_output_tokens}
        headers = {"authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        status, data = self.transport(f"{self.base}/chat/completions", headers, {"model": model, "messages": [{"role": m.role, "content": _openai(m)} for m in messages], **limit}, self.timeout)
        if status >= 300:
            raise ProviderError(self.name, status)
        usage = data.get("usage") or {}
        return Completion(text=((data.get("choices") or [{}])[0].get("message") or {}).get("content") or "", provider=self.name, model=data.get("model") or model,
                          input_tokens=usage.get("prompt_tokens", 0), output_tokens=usage.get("completion_tokens", 0), latency_ms=int((time.monotonic() - start) * 1000))


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, api_key: str | None, base_url: str | None = None, transport: Transport = http_transport, timeout: float = 60):
        if not api_key:
            raise RuntimeError("LLM_PROVIDER=anthropic needs LLM_API_KEY")
        self.api_key, self.base, self.transport, self.timeout = api_key, (base_url or "https://api.anthropic.com").rstrip("/"), transport, timeout

    def complete(self, model: str, messages: list[Message], max_output_tokens: int) -> Completion:
        start = time.monotonic()
        system, rest = _split(messages)
        body = {"model": model, "max_tokens": max_output_tokens, "messages": [{"role": m.role, "content": _anthropic(m)} for m in rest], **({"system": system} if system else {})}
        status, data = self.transport(f"{self.base}/v1/messages", {"x-api-key": self.api_key, "anthropic-version": "2023-06-01"}, body, self.timeout)
        if status >= 300:
            raise ProviderError(self.name, status)
        usage = data.get("usage") or {}
        text = "".join(c.get("text", "") for c in data.get("content") or [] if c.get("type") == "text")
        return Completion(text=text, provider=self.name, model=data.get("model") or model, input_tokens=usage.get("input_tokens", 0),
                          output_tokens=usage.get("output_tokens", 0), latency_ms=int((time.monotonic() - start) * 1000))


class GeminiProvider:
    name = "gemini"

    def __init__(self, api_key: str | None, base_url: str | None = None, transport: Transport = http_transport, timeout: float = 60):
        if not api_key:
            raise RuntimeError("LLM_PROVIDER=gemini needs LLM_API_KEY")
        self.api_key, self.base, self.transport, self.timeout = api_key, (base_url or "https://generativelanguage.googleapis.com/v1beta").rstrip("/"), transport, timeout

    def complete(self, model: str, messages: list[Message], max_output_tokens: int) -> Completion:
        start = time.monotonic()
        system, rest = _split(messages)
        body = {"contents": [{"role": "model" if m.role == "assistant" else "user", "parts": _gemini(m)} for m in rest],
                "generationConfig": {"maxOutputTokens": max_output_tokens}, **({"systemInstruction": {"parts": [{"text": system}]}} if system else {})}
        status, data = self.transport(f"{self.base}/models/{quote(model, safe='')}:generateContent", {"x-goog-api-key": self.api_key}, body, self.timeout)
        if status >= 300:
            raise ProviderError(self.name, status)
        parts = (((data.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or []
        usage = data.get("usageMetadata") or {}
        return Completion(text="".join(p.get("text", "") for p in parts), provider=self.name, model=data.get("modelVersion") or model,
                          input_tokens=usage.get("promptTokenCount", 0), output_tokens=usage.get("candidatesTokenCount", 0), latency_ms=int((time.monotonic() - start) * 1000))


def provider_from_env(transport: Transport | None = None) -> LLMProvider:
    transport = transport or guarded(http_transport)
    name = os.environ.get("LLM_PROVIDER") or ""
    key, base = os.environ.get("LLM_API_KEY") or None, os.environ.get("LLM_BASE_URL") or None
    if not name:
        return NotConfiguredProvider()
    if name in ("openai", "openai-compatible"):
        return OpenAICompatibleProvider(name, key, base, transport)
    if name == "anthropic":
        return AnthropicProvider(key, base, transport)
    if name == "gemini":
        return GeminiProvider(key, base, transport)
    raise RuntimeError(f"LLM_PROVIDER must be one of {', '.join(PROVIDERS)}, got {name!r}")
