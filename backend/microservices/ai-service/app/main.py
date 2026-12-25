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
from sqlalchemy.orm import Session, sessionmaker

from . import kafka
from .actor import Actor, current_actor
from .db import AiPriceRow, AiRequest, PropertyOwner, WorkspaceView, feature_on, make_sessionmaker
from .grounding import PROMPT_VERSION, SYSTEM_PROMPT, build_context, valid_citations
from .internal import internal_only, pseudonym
from .llm import TIER_MODEL_ENV, LLMProvider, Message, ProviderNotConfigured, get_provider, route
from .problems import Problem, forbidden, not_found, problem, register
from .providers import ProviderError
from .usage import ai_usage

RELEASED_PROMPTS: frozenset[str] = frozenset()
__all__ = ["app", "make_sessionmaker"]
_sessions: sessionmaker[Session] | None = None


def sessions() -> sessionmaker[Session]:
    global _sessions
    if _sessions is None:
        _sessions = make_sessionmaker(os.environ.get("DATABASE_URL", "sqlite:///./ai.db"))
    return _sessions


@asynccontextmanager
async def lifespan(_app: FastAPI):
    stop = threading.Event()
    if kafka.enabled():
        kafka.start(sessions(), stop)
    yield
    stop.set()


app = FastAPI(title="ai-service", version="0.2.0", lifespan=lifespan)


def get_session():
    with sessions()() as session:
        yield session


register(app)


@app.exception_handler(ProviderError)
async def provider_failed(request: Request, exc: ProviderError):
    status = exc.status if exc.status in (503, 504) else 502
    return problem(request, status, "provider-error", "AI provider error", str(exc))


@app.exception_handler(ProviderNotConfigured)
async def not_configured(request: Request, _exc: ProviderNotConfigured):
    return problem(request, 503, "not-configured", "AI model provider is not configured",
                   "Set LLM_PROVIDER (openai, anthropic, gemini or openai-compatible), LLM_API_KEY and the LLM_MODEL_* tier models.")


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


def records_of(workspace: dict) -> list[dict]:
    """This property's citable records only (SSOT 27): findings (with their cost lines), documents and evidence."""
    report, records = workspace.get("report", {}), workspace.get("records", {})
    costs = {line.get("findingId"): line for line in records.get("costs", {}).get("lines", [])}
    out = []
    for f in report.get("findings", []):
        text = f"{f.get('summary', '')} [{f.get('severity')}, {f.get('verification')}, {f.get('issue')}]"
        if f.get("id") in costs:
            line = costs[f["id"]]
            text += f" Estimate ₹{line['range']['min']}–₹{line['range']['max']} ({line.get('source')})."
        out.append({"id": f["id"], "title": f.get("title", ""), "text": text})
    out += [{"id": d["id"], "title": d.get("type", ""), "text": f"Document status: {d.get('status')}"} for d in records.get("documents", [])]
    out += [{"id": e["id"], "title": e.get("caption", ""), "text": e.get("location", "")} for e in records.get("evidence", [])]
    return out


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
    rule = route("assistant")
    question = body.question.strip()

    prepared = next((a for a in workspace.get("records", {}).get("assistant", []) if a["question"].lower() == question.lower()), None)
    if prepared and stored.is_sample:
        session.add(AiRequest(feature="assistant", provider="sample", model=None, prompt_version=PROMPT_VERSION, latency_ms=0, status="sample",
                              property_id=property_id))
        session.commit()
        return {**prepared, "isSample": True}

    # An AI answer reaches customers only after its evaluation passed for exactly this prompt (SSOT 28). This service still
    # has the first prompt and answer checks; the monolith's newer ones (assistantRecords, parseAssistantAnswer) and their
    # evaluation come with it when the assistant is released.
    if PROMPT_VERSION not in RELEASED_PROMPTS and os.environ.get("AI_ALLOW_UNEVALUATED") != "true":
        raise Problem(503, "ai-not-released", "The assistant is not ready yet",
                      "The assistant cannot answer questions yet. Your report and its evidence have the details; our team can help from Help.")
    records = records_of(workspace)
    log = AiRequest(feature="assistant", provider=provider.name, model=rule["model"], prompt_version=PROMPT_VERSION, status="error", property_id=property_id)
    try:
        prop, confidence = workspace.get("property", {}), workspace.get("report", {}).get("confidence", {})
        header = f"Property {prop.get('id')}: {prop.get('title')}, {prop.get('location')}.\nReport confidence: {confidence.get('band')} ({confidence.get('basis')})."
        messages = [Message("system", SYSTEM_PROMPT),
                    Message("user", f"Records:\n{header}\n{build_context(records, question)}\n\nQuestion: {question}")]
        try:
            if provider.name != "not-configured" and not rule["model"]:
                raise ProviderNotConfigured(f"Set {TIER_MODEL_ENV[rule['tier']]} for the {rule['tier']} tier")
            completion = provider.complete(rule["model"] or "", messages, rule["max_output_tokens"])
        except ProviderNotConfigured:
            log.status = "not-configured"
            raise
        log.status, log.model = "ok", completion.model
        log.input_tokens, log.output_tokens, log.latency_ms = completion.input_tokens, completion.output_tokens, completion.latency_ms
        cited, invented = valid_citations(completion.text, records)
        titles = {r["id"]: r["title"] for r in records}
        return {
            "question": question,
            "state": "PARTIAL_EVIDENCE" if cited and not invented else "REVIEW_REQUIRED",
            "headline": completion.text.split("\n")[0][:160],
            "body": completion.text,
            "citations": [{"id": c, "label": titles.get(c, ""), **({"findingId": c} if c.startswith("F-") else {})} for c in cited],
            "unverifiedCitations": invented,
            # AI output is never marked as verified (SSOT 10): low confidence until a human reviews it.
            "confidence": {"band": "LOW", "basis": "AI-generated answer; citations not yet verified"},
            "needsProfessionalReview": True,
            "isSample": False,
        }
    finally:
        session.add(log)
        session.commit()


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
    models = ", ".join(m for m in (os.environ.get(v) for v in TIER_MODEL_ENV.values()) if m) or "?"
    base = os.environ.get("LLM_BASE_URL")
    host = f" at {urlparse(base).hostname}" if base else ""
    return [{"area": "AI model", "provider": name, "configured": True, "detail": f"Model {models}{host}"}]
