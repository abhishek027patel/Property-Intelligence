"""Evidence service (FastAPI): inspection photos and files, signed upload links, integrity checks, storage (SSOT 52, 71, 72).

Same rules as the monolith's evidence module: inspectors work only on jobs assigned to them (404 otherwise, so job ids
are not confirmed), staff who can view jobs see everything, and the customer who booked a job may open its files once
the report is delivered.
"""
import io
import os
import threading
import uuid
from collections.abc import Iterator
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, sessionmaker

from . import kafka
from .actor import Actor, current_actor
from .audit import describe
from .db import Evidence, InspectorView, JobView, OutboxEvent, make_sessionmaker, utcnow
from .internal import internal_only, pseudonym
from .storage import (
    InvalidUpload,
    LocalDiskStorage,
    ObjectStorage,
    StorageError,
    StorageNotConfigured,
    storage_from_env,
)

_sessions: sessionmaker[Session] | None = None


def sessions() -> sessionmaker[Session]:
    global _sessions
    if _sessions is None:
        _sessions = make_sessionmaker()
    return _sessions


@asynccontextmanager
async def lifespan(_app: FastAPI):
    stop = threading.Event()
    if kafka.enabled():
        kafka.start(sessions(), stop)
    yield
    stop.set()


app = FastAPI(title="evidence-service", version="0.2.0", lifespan=lifespan)


def get_session():
    with sessions()() as session:
        yield session


def get_storage() -> ObjectStorage:
    return storage_from_env()


class Problem(Exception):
    def __init__(self, status: int, code: str, title: str, detail: str | None = None):
        super().__init__(detail or title)
        self.status, self.code, self.title, self.detail = status, code, title, detail


def problem(status: int, code: str, title: str, detail: str | None = None) -> JSONResponse:
    body = {"type": f"https://docs.property-intelligence.local/problems/{code}", "title": title, "status": status}
    if detail:
        body["detail"] = detail
    return JSONResponse(body, status_code=status, media_type="application/problem+json")


def not_found(what: str) -> Problem:
    return Problem(404, "not-found", "Not found", f"{what} was not found.")


@app.exception_handler(Problem)
async def on_problem(_request: Request, exc: Problem):
    return problem(exc.status, exc.code, exc.title, exc.detail)


@app.exception_handler(HTTPException)
async def on_http(_request: Request, exc: HTTPException):
    code = {401: "unauthenticated", 403: "forbidden", 404: "not-found"}.get(exc.status_code, "error")
    return problem(exc.status_code, code, str(exc.detail))


@app.exception_handler(StorageNotConfigured)
async def storage_not_configured(_request: Request, _exc: StorageNotConfigured):
    return problem(503, "storage-not-configured", "Object storage is not configured", "No storage provider is configured yet. See backend/microservices/README.md.")


@app.exception_handler(StorageError)
async def storage_error(_request: Request, exc: StorageError):
    return problem(502, "storage-error", "File storage error", str(exc))


@app.exception_handler(InvalidUpload)
async def invalid_upload(_request: Request, exc: InvalidUpload):
    return problem(exc.status, "invalid-upload", exc.title)


class UploadRequest(BaseModel):
    jobId: str = Field(min_length=1, max_length=40)
    checklistItemId: str = Field(min_length=1, max_length=40)
    fileName: str = Field(min_length=1, max_length=200)
    contentType: Literal["image/jpeg", "image/png", "image/heic", "video/mp4", "application/pdf"]
    sizeBytes: int = Field(ge=1, le=25 * 1024 * 1024)
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


def evidence_json(item: Evidence) -> dict:
    """Same shape as EvidenceRecord in the monolith."""
    body = {
        "id": item.id, "jobId": item.job_id, "checklistItemId": item.checklist_item_id, "fileName": item.file_name,
        "contentType": item.content_type, "sizeBytes": item.size_bytes, "sha256": item.sha256, "objectKey": item.object_key,
        "status": item.status, "verification": item.verification, "createdBy": item.created_by, "createdAt": item.created_at.isoformat(),
    }
    if item.stored_at:
        body["storedAt"] = item.stored_at.isoformat()
    return body


def require_any(actor: Actor, *permissions: str) -> None:
    if not actor.can_any(*permissions):
        raise Problem(403, "forbidden", "Not allowed for this role", f"Needs {permissions[0]}.")


def assert_own_job(session: Session, actor: Actor, job_id: str) -> None:
    """SSOT 140.3: staff who can view jobs see all; an inspector only jobs assigned to their profile (or its linked user)."""
    if actor.can("jobs.view"):
        return
    job = session.get(JobView, job_id)
    mine = session.scalars(select(InspectorView.inspector_id).where(
        or_(InspectorView.inspector_id == actor.id, InspectorView.user_id == actor.id))).all()
    profiles = set(mine) | {actor.id}
    if job is None or job.inspector_id is None or job.inspector_id not in profiles:
        raise not_found(f"Job {job_id}")


def own_evidence(session: Session, actor: Actor, evidence_id: str) -> Evidence:
    item = session.get(Evidence, evidence_id)
    if item is None:
        raise not_found(f"Evidence {evidence_id}")
    assert_own_job(session, actor, item.job_id)
    return item


@app.get("/healthz")
def health():
    return {"status": "ok"}


@app.post("/v1/evidence/uploads", status_code=201)
def create_upload(body: UploadRequest, actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
                  storage: ObjectStorage = Depends(get_storage)):
    require_any(actor, "inspector_app.use", "jobs.view")
    if session.get(JobView, body.jobId) is None:
        raise not_found(f"Job {body.jobId}")
    assert_own_job(session, actor, body.jobId)
    evidence_id = f"EV-{uuid.uuid4()}"
    object_key = f"jobs/{body.jobId}/evidence/{evidence_id}"
    slot = storage.create_upload_slot(object_key, body.contentType, body.sizeBytes)
    session.add(Evidence(
        id=evidence_id, job_id=body.jobId, checklist_item_id=body.checklistItemId, file_name=body.fileName,
        content_type=body.contentType, size_bytes=body.sizeBytes, sha256=body.sha256, object_key=object_key, created_by=actor.id,
    ))
    session.add(OutboxEvent(event_type="EvidenceUploadRequested", aggregate_id=evidence_id, payload={"jobId": body.jobId, "contentType": body.contentType}))
    session.commit()
    return {"evidenceId": evidence_id, "uploadUrl": slot.upload_url, "expiresAt": slot.expires_at.isoformat()}


@app.post("/v1/evidence/{evidence_id}/complete")
def complete_upload(evidence_id: str, response: Response, actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
                    storage: ObjectStorage = Depends(get_storage)):
    """After the client uploaded to the link: the stored file must have the declared size and SHA-256 (SSOT 71)."""
    require_any(actor, "inspector_app.use", "jobs.view")
    item = own_evidence(session, actor, evidence_id)
    if item.status == "STORED":
        return evidence_json(item)
    stored = storage.stat(item.object_key)
    if stored is None:
        raise Problem(409, "conflict", "Conflict", "The file has not been uploaded yet.")
    if stored.size_bytes != item.size_bytes or stored.sha256 != item.sha256:
        raise Problem(422, "integrity-check-failed", "Uploaded file does not match", "Size or SHA-256 differs from what was declared. Upload it again.")
    before = {"status": item.status}
    item.status, item.stored_at = "STORED", utcnow()
    # Contract: backend/contracts/events/README.md. inspection-service links stored photos to report findings.
    session.add(OutboxEvent(event_type="EvidenceStored", aggregate_id=evidence_id, payload={
        "evidenceId": evidence_id, "jobId": item.job_id, "checklistItemId": item.checklist_item_id, "fileName": item.file_name,
        "storedAt": item.stored_at.isoformat(), "createdBy": item.created_by, "sha256": item.sha256,
    }))
    session.commit()
    describe(response, "Evidence stored", "evidence", evidence_id, before, {"status": "STORED", "sha256": item.sha256, "jobId": item.job_id})
    return evidence_json(item)


@app.get("/v1/evidence/{evidence_id}")
def get_evidence(evidence_id: str, actor: Actor = Depends(current_actor), session: Session = Depends(get_session)):
    require_any(actor, "inspector_app.use", "jobs.view")
    return evidence_json(own_evidence(session, actor, evidence_id))


@app.get("/v1/admin/jobs/{job_id}/evidence")
def job_evidence(job_id: str, actor: Actor = Depends(current_actor), session: Session = Depends(get_session)):
    """Evidence for one job, for QA ("findings beside their evidence", SSOT 140.4)."""
    require_any(actor, "jobs.view")
    items = session.scalars(select(Evidence).where(Evidence.job_id == job_id).order_by(Evidence.created_at)).all()
    return [evidence_json(i) for i in items]


@app.get("/v1/evidence/{evidence_id}/content")
def evidence_content(evidence_id: str, actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
                     storage: ObjectStorage = Depends(get_storage)):
    """The file: staff and the job's inspector; the customer who booked the job once the report is delivered."""
    item = session.get(Evidence, evidence_id)
    if item is None:
        raise not_found(f"Evidence {evidence_id}")
    job = session.get(JobView, item.job_id)
    customer_may_view = "customer" in actor.roles and job is not None and job.customer_id == actor.id and job.status == "DELIVERED"
    if not customer_may_view:
        if not actor.can_any("jobs.view", "inspector_app.use"):
            raise not_found(f"Evidence {evidence_id}")
        assert_own_job(session, actor, item.job_id)
    if item.status != "STORED":
        raise not_found(f"Evidence {evidence_id}")
    chunks: Iterator[bytes] | None = storage.read(item.object_key)
    if chunks is None:
        raise not_found("Evidence file")
    return StreamingResponse(chunks, media_type=item.content_type, headers={
        "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-disposition": f'inline; filename="{item.id}"',
    })


@app.put("/v1/storage/objects/{key}", status_code=201)
async def local_upload(key: str, request: Request, storage: ObjectStorage = Depends(get_storage)):
    """The "bucket" for local-disk upload links. No sign-in: the signature is the permission, like an S3 pre-signed URL."""
    if not isinstance(storage, LocalDiskStorage):
        raise not_found("Storage endpoint")
    declared = request.query_params.get("size", "")
    length = request.headers.get("content-length", "")
    if declared.isdigit() and length.isdigit() and int(length) > int(declared):
        raise InvalidUpload(413, "File is larger than the upload slot allows")
    body = await request.body()
    object_key, written = storage.accept_upload(key, dict(request.query_params), request.headers.get("content-type", ""), io.BytesIO(body))
    return {"objectKey": object_key, "sizeBytes": written}


class EraseRequest(BaseModel):
    requestId: str = Field(pattern=r"^DEL-[A-Z0-9]{8}$")


@app.get("/internal/privacy/customers/{customer_id}", dependencies=[Depends(internal_only)])
def privacy_export(customer_id: str):
    """Nothing here is the customer's own data (only a copy linking records to them), so the export part is empty."""
    return {}


@app.post("/internal/privacy/customers/{customer_id}/erase", dependencies=[Depends(internal_only)])
def privacy_erase(customer_id: str, body: EraseRequest, session: Session = Depends(get_session)):
    """Account deletion: the copy that links records to the customer is unlinked. Idempotent."""
    rows = session.scalars(select(JobView).where(JobView.customer_id == customer_id)).all()
    for row in rows:
        row.customer_id = pseudonym(body.requestId)
    session.commit()
    return {"unlinked": len(rows)}


@app.get("/internal/integrations", dependencies=[Depends(internal_only)])
def integrations(storage: ObjectStorage = Depends(get_storage)):
    """What this service has connected, without any secret (document-service shows it to admins)."""
    detail = {"local": "This server's disk — back it up",
              "s3": f"S3-compatible bucket {os.environ.get('OBJECT_STORAGE_BUCKET', '')}".strip()}.get(storage.provider, "Uploads disabled")
    return [{"area": "File storage", "provider": storage.provider, "configured": storage.provider != "none", "detail": detail}]
