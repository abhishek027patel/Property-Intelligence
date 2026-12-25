import pytest
from app.breaker import CircuitBreaker
from app.llm import Message, NotConfiguredProvider
from app.providers import (
    AnthropicProvider,
    GeminiProvider,
    OpenAICompatibleProvider,
    ProviderError,
    guarded,
    provider_from_env,
)

MESSAGES = [Message("system", "Use only the records."), Message("user", "Is there damp?")]


def recorder(reply, status=200):
    calls = []

    def transport(url, headers, body, timeout):
        calls.append({"url": url, "headers": headers, "body": body})
        return status, reply

    return transport, calls


def test_openai():
    t, calls = recorder({"model": "m-1", "choices": [{"message": {"content": "F-014."}}], "usage": {"prompt_tokens": 3, "completion_tokens": 2}})
    out = OpenAICompatibleProvider("openai", "k", None, t).complete("m-1", MESSAGES, 100)
    assert calls[0]["url"] == "https://api.openai.com/v1/chat/completions"
    assert calls[0]["headers"]["authorization"] == "Bearer k" and calls[0]["body"]["max_completion_tokens"] == 100
    assert (out.text, out.provider, out.input_tokens) == ("F-014.", "openai", 3)


def test_openai_compatible_local_model_without_key():
    t, calls = recorder({"choices": [{"message": {"content": "ok"}}]})
    out = OpenAICompatibleProvider("openai-compatible", None, "http://localhost:11434/v1/", t).complete("llama3.1", MESSAGES, 50)
    assert calls[0]["url"] == "http://localhost:11434/v1/chat/completions" and "authorization" not in calls[0]["headers"]
    assert out.model == "llama3.1"
    with pytest.raises(RuntimeError, match="LLM_BASE_URL"):
        OpenAICompatibleProvider("openai-compatible", None, None)


def test_anthropic():
    t, calls = recorder({"content": [{"type": "text", "text": "See F-014."}], "usage": {"input_tokens": 9, "output_tokens": 3}})
    out = AnthropicProvider("k", transport=t).complete("c-1", MESSAGES, 100)
    assert calls[0]["url"] == "https://api.anthropic.com/v1/messages" and calls[0]["headers"]["x-api-key"] == "k"
    assert calls[0]["body"]["system"] == "Use only the records."
    assert calls[0]["body"]["messages"] == [{"role": "user", "content": "Is there damp?"}]
    assert out.text == "See F-014."


def test_gemini():
    t, calls = recorder({"candidates": [{"content": {"parts": [{"text": "F-014."}]}}], "usageMetadata": {"promptTokenCount": 4, "candidatesTokenCount": 1}})
    out = GeminiProvider("k", transport=t).complete("g-1", MESSAGES, 100)
    assert calls[0]["url"].endswith("/models/g-1:generateContent") and calls[0]["headers"]["x-goog-api-key"] == "k"
    assert calls[0]["body"]["systemInstruction"] == {"parts": [{"text": "Use only the records."}]}
    assert out.output_tokens == 1


def test_errors_do_not_leak_keys():
    t, _ = recorder({"error": "bad key sk-secret"}, 401)
    with pytest.raises(ProviderError) as err:
        OpenAICompatibleProvider("openai", "sk-secret", None, t).complete("m", MESSAGES, 10)
    assert "sk-secret" not in str(err.value) and "credentials" in str(err.value)


def test_provider_from_env(monkeypatch):
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    assert isinstance(provider_from_env(), NotConfiguredProvider)
    monkeypatch.setenv("LLM_PROVIDER", "anthropic")
    monkeypatch.setenv("LLM_API_KEY", "k")
    assert isinstance(provider_from_env(), AnthropicProvider)
    monkeypatch.setenv("LLM_PROVIDER", "something-else")
    with pytest.raises(RuntimeError, match="must be one of"):
        provider_from_env()


def test_a_provider_that_keeps_failing_is_not_asked_for_a_while():
    t, calls = recorder({}, 500)
    provider = OpenAICompatibleProvider("openai", "k", None, guarded(t, CircuitBreaker("AI model")))
    for _ in range(7):
        with pytest.raises(ProviderError) as err:
            provider.complete("m", MESSAGES, 10)
    assert len(calls) == 5 and err.value.status == 503 and "try again" in str(err.value)
    t, calls = recorder({}, 401)
    wrong_key = OpenAICompatibleProvider("openai", "k", None, guarded(t, CircuitBreaker("AI model")))
    for _ in range(7):
        with pytest.raises(ProviderError):
            wrong_key.complete("m", MESSAGES, 10)
    assert len(calls) == 7  # a refusal is an answer
