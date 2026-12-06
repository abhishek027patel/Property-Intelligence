"""AI service (FastAPI): property assistant with grounding, routing and an AI request log (SSOT 24–28)."""
import os
from datetime import datetime, timezone

from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, Integer, String, create_engine, func, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from .grounding import PROMPT_VERSION, SYSTEM_PROMPT, build_context, valid_citations
from .llm import TIER_MODEL_ENV, LLMProvider, Message, ProviderNotConfigured, get_provider, route
from .providers import ProviderError

app = FastAPI(title="ai-service", version="0.1.0")


class Base(DeclarativeBase):
    pass


class AiRequest(Base):
    """One row per AI call (SSOT 26): never stores prompts or answers, which may contain personal data."""

    __tablename__ = "ai_requests"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    feature: Mapped[str] = mapped_column(String(60))
    provider: Mapped[str] = mapped_column(String(60))
    model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    prompt_version: Mapped[str] = mapped_column(String(40))
    input_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    output_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(20))
    property_id: Mapped[str] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


_sessions: sessionmaker[Session] | None = None


def make_sessionmaker(url: str) -> sessionmaker[Session]:
    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    engine = create_engine(url, pool_pre_ping=True, connect_args=connect_args)
    Base.metadata.create_all(engine)
    return sessionmaker(engine, expire_on_commit=False)


def get_session():
    global _sessions
    if _sessions is None:
        _sessions = make_sessionmaker(os.environ.get("DATABASE_URL", "sqlite:///./ai.db"))
    with _sessions() as session:
        yield session


@app.exception_handler(ProviderError)
async def provider_failed(_request: Request, exc: ProviderError):
    return JSONResponse(
        {"type": "about:blank", "title": "AI provider error", "status": 502 if exc.status != 504 else 504, "detail": str(exc)},
        status_code=502 if exc.status != 504 else 504,
        media_type="application/problem+json",
    )


@app.exception_handler(ProviderNotConfigured)
async def not_configured(_request: Request, _exc: ProviderNotConfigured):
    return JSONResponse(
        {"type": "about:blank", "title": "AI model provider is not configured", "status": 503, "detail": "Set LLM_PROVIDER (openai, anthropic, gemini or openai-compatible), LLM_API_KEY and the LLM_MODEL_* tier models. See backend/microservices/README.md."},
        status_code=503,
        media_type="application/problem+json",
    )


class PropertyRecord(BaseModel):
    id: str = Field(min_length=2, max_length=60)
    title: str = Field(default="", max_length=300)
    text: str = Field(default="", max_length=4000)


class AssistantRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)
    records: list[PropertyRecord] = Field(max_length=500, description="Records of this property only, assembled by the caller")


@app.get("/healthz")
def health():
    return {"status": "ok"}


@app.get("/v1/ai/routing")
def routing():
    return {feature: route(feature) for feature in ["document-classification", "evidence-summary", "assistant", "report-draft"]}


@app.get("/v1/ai/usage")
def usage(session: Session = Depends(get_session)):
    rows = session.execute(
        select(AiRequest.feature, AiRequest.status, func.count(), func.coalesce(func.sum(AiRequest.input_tokens), 0), func.coalesce(func.sum(AiRequest.output_tokens), 0))
        .group_by(AiRequest.feature, AiRequest.status)
    ).all()
    return [{"feature": f, "status": s, "requests": n, "inputTokens": i, "outputTokens": o} for f, s, n, i, o in rows]


@app.post("/v1/properties/{property_id}/assistant")
def assistant(property_id: str, body: AssistantRequest, session: Session = Depends(get_session), provider: LLMProvider = Depends(get_provider)):
    rule = route("assistant")
    records = [r.model_dump() for r in body.records]
    log = AiRequest(feature="assistant", provider=provider.name, model=rule["model"], prompt_version=PROMPT_VERSION, status="error", property_id=property_id)
    try:
        if not records:
            log.status = "insufficient"
            return {
                "question": body.question, "state": "INSUFFICIENT_DATA", "headline": "There are no records for this property yet.",
                "body": "Add documents or an inspection first.", "citations": [], "confidence": {"band": "LOW", "basis": "No records"},
                "needsProfessionalReview": False,
            }
        messages = [Message("system", SYSTEM_PROMPT), Message("user", f"Records:\n{build_context(records, body.question)}\n\nQuestion: {body.question}")]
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
            "question": body.question,
            "state": "PARTIAL_EVIDENCE" if cited and not invented else "REVIEW_REQUIRED",
            "headline": completion.text.split("\n")[0][:160],
            "body": completion.text,
            "citations": [{"id": c, "label": titles.get(c, "")} for c in cited],
            "unverifiedCitations": invented,
            # AI output is never marked as verified (SSOT 10): low confidence until a human reviews it.
            "confidence": {"band": "LOW", "basis": "AI-generated; awaiting human review"},
            "needsProfessionalReview": rule["human_review"],
        }
    finally:
        session.add(log)
        session.commit()
