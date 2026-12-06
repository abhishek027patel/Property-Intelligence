"""LLM provider port and model routing (SSOT 24–26). Not tied to any one model vendor.

Choose a provider with LLM_PROVIDER (adapters in providers.py):
  openai | anthropic | gemini | openai-compatible (Ollama/vLLM on our own servers, Groq, Together, OpenRouter,
  Mistral, DeepSeek, Azure AI…, needs LLM_BASE_URL). Unset = `NotConfiguredProvider` (the API answers 503).
Model names per cost tier come from LLM_MODEL_SMALL / LLM_MODEL_MID / LLM_MODEL_ADVANCED.
Keys only from environment variables or a secrets manager.
"""
import os
from dataclasses import dataclass
from typing import Literal, Protocol

Tier = Literal["small", "mid", "advanced"]


@dataclass(frozen=True)
class Message:
    role: Literal["system", "user", "assistant"]
    content: str


@dataclass(frozen=True)
class Completion:
    text: str
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    latency_ms: int


class LLMProvider(Protocol):
    name: str

    def complete(self, model: str, messages: list[Message], max_output_tokens: int) -> Completion: ...


class ProviderNotConfigured(Exception):
    pass


class NotConfiguredProvider:
    name = "not-configured"

    def complete(self, model: str, messages: list[Message], max_output_tokens: int) -> Completion:
        raise ProviderNotConfigured("AI model provider is not configured")


# SSOT 26: use the least expensive model that meets the quality requirement for each task.
ROUTING: dict[str, dict] = {
    "document-classification": {"tier": "small", "human_review": False, "max_output_tokens": 200},
    "evidence-summary": {"tier": "mid", "human_review": True, "max_output_tokens": 400},
    "assistant": {"tier": "mid", "human_review": True, "max_output_tokens": 600},
    "report-draft": {"tier": "advanced", "human_review": True, "max_output_tokens": 2000},
}

# Model names per tier come from configuration, not code.
TIER_MODEL_ENV = {"small": "LLM_MODEL_SMALL", "mid": "LLM_MODEL_MID", "advanced": "LLM_MODEL_ADVANCED"}


def route(feature: str) -> dict:
    if feature not in ROUTING:
        raise KeyError(f"Unknown AI feature: {feature}")
    rule = ROUTING[feature]
    return {**rule, "model": os.environ.get(TIER_MODEL_ENV[rule["tier"]])}


def get_provider() -> LLMProvider:
    from .providers import provider_from_env

    return provider_from_env()
