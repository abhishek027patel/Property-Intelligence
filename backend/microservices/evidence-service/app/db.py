import os
from datetime import UTC, datetime

from sqlalchemy import JSON, BigInteger, DateTime, Integer, String, create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

DATABASE_URL = os.environ.get("DATABASE_URL", "sqlite:///./evidence.db")


class Base(DeclarativeBase):
    pass


def utcnow() -> datetime:
    return datetime.now(UTC)


class Evidence(Base):
    """Evidence metadata (SSOT A.10). The binary lives in object storage under object_key."""

    __tablename__ = "evidence"
    id: Mapped[str] = mapped_column(String(60), primary_key=True)
    job_id: Mapped[str] = mapped_column(String(40), index=True)
    checklist_item_id: Mapped[str] = mapped_column(String(40))
    file_name: Mapped[str] = mapped_column(String(200))
    content_type: Mapped[str] = mapped_column(String(60))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    object_key: Mapped[str] = mapped_column(String(300))
    status: Mapped[str] = mapped_column(String(20), default="UPLOAD_PENDING")
    verification: Mapped[str] = mapped_column(String(30), default="EVIDENCE_RECORDED")
    created_by: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    stored_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    """Why a file was refused (status REFUSED); the file itself is deleted."""
    refusal: Mapped[str | None] = mapped_column(String(300), nullable=True)


class JobView(Base):
    """Who may see a job's evidence, copied from inspection-service job events (no call to another service, SSOT 48)."""

    __tablename__ = "job_view"
    job_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    inspector_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    customer_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(20))


class InspectorView(Base):
    """An inspector profile's linked Keycloak user, copied from InspectorChanged."""

    __tablename__ = "inspector_view"
    inspector_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    user_id: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)


class OutboxEvent(Base):
    """Transactional outbox (SSOT 50). The relay in app/kafka.py publishes rows when KAFKA_ENABLED=true."""

    __tablename__ = "outbox"
    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True)
    event_type: Mapped[str] = mapped_column(String(80))
    aggregate_id: Mapped[str] = mapped_column(String(80))
    payload: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


def make_sessionmaker(url: str = DATABASE_URL) -> sessionmaker[Session]:
    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    engine = create_engine(url, pool_pre_ping=True, connect_args=connect_args)
    Base.metadata.create_all(engine)
    # create_all does not add columns to a table that is there already.
    if "refusal" not in {c["name"] for c in inspect(engine).get_columns("evidence")}:
        with engine.begin() as db:
            db.execute(text("alter table evidence add column refusal varchar(300)"))
    return sessionmaker(engine, expire_on_commit=False)
