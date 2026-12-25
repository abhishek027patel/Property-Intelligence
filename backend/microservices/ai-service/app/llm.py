"""LLM provider port and model routing (SSOT 24–26). Not tied to any one model vendor.

Choose a provider with LLM_PROVIDER (adapters in providers.py):
  openai | anthropic | gemini | openai-compatible (Ollama/vLLM on our own servers, Groq, Together, OpenRouter,
  Mistral, DeepSeek, Azure AI…, needs LLM_BASE_URL). Unset = `NotConfiguredProvider` (the API answers 503).
Model names per cost tier come from LLM_MODEL_SMALL / LLM_MODEL_MID / LLM_MODEL_ADVANCED; LLM_MODEL serves every tier
without one of its own, as in the monolith.
Keys only from environment variables or a secrets manager.
"""
import os
from dataclasses import dataclass
from typing import Literal, Protocol

Tier = Literal["small", "mid", "advanced"]


@dataclass(frozen=True)
class Attachment:
    """A file sent with a message: a PDF, JPEG or PNG."""

    media_type: str
    base64: str
    name: str


@dataclass(frozen=True)
class Message:
    role: Literal["system", "user", "assistant"]
    content: str
    attachments: tuple[Attachment, ...] = ()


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


# SSOT 26: the least expensive model that meets the quality requirement. Each feature's tier is in ai_data.py, the names here.
TIER_MODEL_ENV = {"small": "LLM_MODEL_SMALL", "mid": "LLM_MODEL_MID", "advanced": "LLM_MODEL_ADVANCED"}


def model_for(provider: LLMProvider, tier: Tier) -> str:
    model = os.environ.get(TIER_MODEL_ENV[tier]) or os.environ.get("LLM_MODEL") or ""
    if not model and provider.name != "not-configured":
        raise ProviderNotConfigured(f"Set {TIER_MODEL_ENV[tier]} or LLM_MODEL")
    return model


def get_provider() -> LLMProvider:
    from .providers import provider_from_env

    return provider_from_env()
