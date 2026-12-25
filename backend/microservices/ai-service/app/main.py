"""AI service (FastAPI): the property assistant with grounding and routing, and the AI request log (SSOT 24–28).

Same rules as the monolith's intelligence module: a customer asks only about their own properties (others get 404),
staff who can view jobs ask about any, the sample is public and answers its prepared questions. Answers come from the
delivered report only (SSOT 27), cite record ids, and are never marked as verified (SSOT 10).
"""
import os
import threading
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import kafka
from .actor import Actor, current_actor
from .ai_data import FEATURES
from .ai_rules import Unusable, assistant_context, assistant_records, parse_answer
from .db import (
    AiPriceRow,
    AiRequest,
    PropertyOwner,
    WorkspaceView,
    feature_on,
    get_session,
    make_sessionmaker,
    sessions,
)
from .help import ask, require_released
from .help import router as help_router
from .internal import internal_only, pseudonym
from .llm import TIER_MODEL_ENV, Completion, LLMProvider, Message, ProviderNotConfigured, get_provider
from .problems import Problem, forbidden, not_found, problem, register
from .providers import ProviderError
from .usage import ai_usage

__all__ = ["app", "get_provider", "get_session", "make_sessionmaker"]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    stop = threading.Event()
    if kafka.enabled():
        kafka.start(sessions(), stop)
    yield
    stop.set()


app = FastAPI(title="ai-service", version="0.2.0", lifespan=lifespan)


register(app)
app.include_router(help_router)


@app.exception_handler(ProviderError)
async def provider_failed(request: Request, exc: ProviderError):
    """The same words as the monolith's adapters. Never the key or the provider's own answer."""
    if exc.status == 503:
        return problem(request, 503, "ai-provider-paused", "The AI service is not answering",
                       "It keeps failing, so it is not asked for a moment. Everything else works; try again in a minute.")
    if exc.status == 504:
        return problem(request, 504, "ai-provider-unreachable", "AI provider did not respond", str(exc))
    return problem(request, 502, "ai-provider-error", "AI provider error", str(exc))


@app.exception_handler(ProviderNotConfigured)
async def not_configured(request: Request, _exc: ProviderNotConfigured):
    return problem(request, 503, "not-configured", "AI model provider is not configured",
                   "Set LLM_PROVIDER (openai, anthropic, gemini or openai-compatible), LLM_API_KEY and LLM_MODEL. See backend/microservices/README.md.")


class AssistantRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)


@app.get("/healthz")
def health():
    return {"status": "ok"}


def can_see(session: Session, actor: Actor, workspace: WorkspaceView) -> bool:
    """canSeeProperty in the monolith: the sample is public, staff with jobs.view see all, customers their own."""
    if workspace.is_sample or actor.can("jobs.view"):
        return True
    owner = session.get(PropertyOwner, workspace.property_id)
    return owner is not None and owner.created_by == actor.id


@app.post("/v1/properties/{property_id}/assistant")
def assistant(property_id: str, body: AssistantRequest, actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
              provider: LLMProvider = Depends(get_provider)):
    if not feature_on(session, "assistant"):
        raise Problem(503, "feature-off", "AI assistant is switched off", "The assistant is not available right now.")
    stored = session.get(WorkspaceView, property_id)
    # Same rule as the report itself: other customers' properties are not found (SSOT 57).
    if stored is None or not can_see(session, actor, stored):
        raise not_found(f"Property {property_id}")
    workspace = stored.body
    question = body.question.strip()

    prepared = next((a for a in workspace.get("records", {}).get("assistant", []) if a["question"].lower() == question.lower()), None)
    if prepared and stored.is_sample:
        session.add(AiRequest(feature="assistant", provider="sample", model=None, prompt_version=FEATURES["assistant"]["prompt_version"], latency_ms=0, status="sample",
                              property_id=property_id))
        session.commit()
        return {**prepared, "isSample": True}

    # An AI answer reaches customers only after its evaluation passed for exactly this prompt (SSOT 28).
    require_released("assistant")
    records = assistant_records(workspace)

    def answer(completion: Completion) -> dict:
        shared = {"question": question, "needsProfessionalReview": True, "isSample": False}
        try:
            return {**shared, "state": "PARTIAL_EVIDENCE", **parse_answer(completion.text, records, question),
                    "confidence": {"band": "LOW", "basis": "Written by AI from this property's records; not checked by a person"}}
        except Unusable:  # what cannot be shown safely is not shown at all
            return {**shared, "state": "INSUFFICIENT_DATA", "headline": "I cannot answer that reliably.", "citations": [],
                    "body": "The records of this property do not give me a safe answer. Look at the report and its evidence, or ask our team.",
                    "confidence": {"band": "LOW", "basis": "No reliable answer"}}

    message = Message("user", f"Records:\n{assistant_context(records, question)}\n\nQuestion: {question}")
    return ask(session, provider, "assistant", property_id, message, answer)


def _iso(value: str | None) -> str | None:
    """`from`/`to` as the monolith reads them: a parseable date or nothing, as UTC ISO with milliseconds (toISOString)."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    utc = parsed.astimezone(UTC)
    return utc.strftime("%Y-%m-%dT%H:%M:%S.") + f"{utc.microsecond // 1000:03d}Z"


@app.get("/v1/admin/ai-usage")
def admin_ai_usage(start: str | None = Query(default=None, alias="from"), end: str | None = Query(default=None, alias="to"),
                   actor: Actor = Depends(current_actor), session: Session = Depends(get_session)):
    if not (actor.can("settings.manage") or actor.can("integrations.view")):
        raise forbidden("settings.manage", "integrations.view")
    calls = [{"feature": r.feature, "provider": r.provider, "model": r.model, "inputTokens": r.input_tokens, "outputTokens": r.output_tokens,
              "latencyMs": r.latency_ms, "status": r.status, "at": _iso(r.created_at.isoformat())} for r in session.scalars(select(AiRequest))]
    prices = [{"provider": p.provider, "model": p.model, "inputPerMillionInr": p.input_per_million_inr, "outputPerMillionInr": p.output_per_million_inr}
              for p in session.scalars(select(AiPriceRow))]
    frm, to = _iso(start), _iso(end)
    return {"from": frm, "to": to, **ai_usage(calls, prices, frm, to), "pricesSetFor": len(prices)}


class EraseRequest(BaseModel):
    requestId: str = Field(pattern=r"^DEL-[A-Z0-9]{8}$")


@app.get("/internal/privacy/customers/{customer_id}", dependencies=[Depends(internal_only)])
def privacy_export(customer_id: str):
    """Nothing here is the customer's own data (only a copy linking records to them), so the export part is empty."""
    return {}


@app.post("/internal/privacy/customers/{customer_id}/erase", dependencies=[Depends(internal_only)])
def privacy_erase(customer_id: str, body: EraseRequest, session: Session = Depends(get_session)):
    """Account deletion: the copy that links records to the customer is unlinked. Idempotent."""
    rows = session.scalars(select(PropertyOwner).where(PropertyOwner.created_by == customer_id)).all()
    for row in rows:
        row.created_by = pseudonym(body.requestId)
    session.commit()
    return {"unlinked": len(rows)}


@app.get("/internal/integrations", dependencies=[Depends(internal_only)])
def integrations():
    """What this service has connected, without any secret (document-service shows it to admins)."""
    name = os.environ.get("LLM_PROVIDER") or ""
    if not name:
        return [{"area": "AI model", "provider": "none", "configured": False, "detail": "Assistant answers prepared sample questions only"}]
    models = ", ".join(m for m in dict.fromkeys(os.environ.get(v) for v in ("LLM_MODEL", *TIER_MODEL_ENV.values())) if m) or "?"
    base = os.environ.get("LLM_BASE_URL")
    host = f" at {urlparse(base).hostname}" if base else ""
    return [{"area": "AI model", "provider": name, "configured": True, "detail": f"Model {models}{host}"}]
