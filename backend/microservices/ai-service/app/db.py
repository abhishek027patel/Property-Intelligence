"""ai-service data: the AI request log (SSOT 26) and local copies from other services' events (SSOT 48)."""
import json
import os
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import JSON, Boolean, DateTime, Float, Integer, String, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

SAMPLE = Path(__file__).with_name("sample-workspace.json")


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
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))


class WorkspaceView(Base):
    """The delivered report (ReportPublished) the assistant answers from, and the public sample."""

    __tablename__ = "workspace_view"
    property_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    body: Mapped[dict] = mapped_column(JSON)
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False)


class PropertyOwner(Base):
    """Who created each property (PropertyCreated): customers ask only about their own."""

    __tablename__ = "property_owner"
    property_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    created_by: Mapped[str] = mapped_column(String(120), index=True)


class AiPriceRow(Base):
    """Prices for the usage estimate (SettingsChanged.aiPrices). What the provider bills is the real cost."""

    __tablename__ = "ai_price"
    provider: Mapped[str] = mapped_column(String(60), primary_key=True)
    model: Mapped[str] = mapped_column(String(120), primary_key=True)
    input_per_million_inr: Mapped[float] = mapped_column(Float)
    output_per_million_inr: Mapped[float] = mapped_column(Float)


def seed_sample(session: Session) -> None:
    sample = json.loads(SAMPLE.read_text(encoding="utf-8"))
    if not sample.get("isSample"):
        raise RuntimeError("sample-workspace.json must be a sample")
    if session.get(WorkspaceView, sample["property"]["id"]) is None:
        session.add(WorkspaceView(property_id=sample["property"]["id"], body=sample, is_sample=True))
        session.commit()


def make_sessionmaker(url: str) -> sessionmaker[Session]:
    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    engine = create_engine(url, pool_pre_ping=True, connect_args=connect_args)
    Base.metadata.create_all(engine)
    sessions = sessionmaker(engine, expire_on_commit=False)
    with sessions() as session:
        if os.environ.get("SEED_SAMPLE_DATA", "true") == "true":  # not in production, as in the monolith
            seed_sample(session)
    return sessions


class FeatureRow(Base):
    """A feature switch from the platform settings (SettingsChanged); a switch with no row is on."""

    __tablename__ = "feature_switch"
    name: Mapped[str] = mapped_column(String(40), primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean)


_sessions: sessionmaker[Session] | None = None


def sessions() -> sessionmaker[Session]:
    global _sessions
    if _sessions is None:
        _sessions = make_sessionmaker(os.environ.get("DATABASE_URL", "sqlite:///./ai.db"))
    return _sessions


def get_session():
    with sessions()() as session:
        yield session


def feature_on(session: Session, name: str) -> bool:
    row = session.get(FeatureRow, name)
    return True if row is None else row.enabled
