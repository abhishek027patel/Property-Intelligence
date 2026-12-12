"""Evidence service (FastAPI). Implements /v1/evidence/uploads from the OpenAPI contract."""
import uuid
from typing import Literal

from fastapi import Depends, FastAPI, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, sessionmaker

from .db import Evidence, OutboxEvent, make_sessionmaker, utcnow
from .storage import ObjectStorage, StorageNotConfigured, storage_from_env

app = FastAPI(title="evidence-service", version="0.1.0")
_sessions: sessionmaker[Session] | None = None


def get_session():
    global _sessions
    if _sessions is None:
        _sessions = make_sessionmaker()
    with _sessions() as session:
        yield session


def get_storage() -> ObjectStorage:
    return storage_from_env()


def problem(status: int, title: str, detail: str) -> JSONResponse:
    return JSONResponse({"type": "about:blank", "title": title, "status": status, "detail": detail}, status_code=status, media_type="application/problem+json")


@app.exception_handler(StorageNotConfigured)
async def storage_not_configured(_request: Request, exc: StorageNotConfigured):
    return problem(503, "Object storage is not configured", "No storage provider is configured yet. See backend/microservices/README.md.")


class UploadRequest(BaseModel):
    jobId: str = Field(min_length=1, max_length=40)
    checklistItemId: str = Field(min_length=1, max_length=40)
    fileName: str = Field(min_length=1, max_length=200)
    contentType: Literal["image/jpeg", "image/png", "image/heic", "video/mp4", "application/pdf"]
    sizeBytes: int = Field(ge=1, le=25 * 1024 * 1024)
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


class CompleteRequest(BaseModel):
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


@app.get("/healthz")
def health():
    return {"status": "ok"}


@app.post("/v1/evidence/uploads", status_code=201)
def create_upload(
    body: UploadRequest,
    session: Session = Depends(get_session),
    storage: ObjectStorage = Depends(get_storage),
    actor: str = Header(default="anonymous", alias="X-Actor-Id"),
):
    evidence_id = f"EV-{uuid.uuid4()}"
    object_key = f"jobs/{body.jobId}/evidence/{evidence_id}"
    slot = storage.create_upload_slot(object_key, body.contentType, body.sizeBytes)
    session.add(Evidence(
        id=evidence_id, job_id=body.jobId, checklist_item_id=body.checklistItemId, file_name=body.fileName,
        content_type=body.contentType, size_bytes=body.sizeBytes, sha256=body.sha256, object_key=object_key, created_by=actor,
    ))
    session.add(OutboxEvent(event_type="EvidenceUploadRequested", aggregate_id=evidence_id, payload={"jobId": body.jobId, "contentType": body.contentType}))
    session.commit()
    return {"evidenceId": evidence_id, "uploadUrl": slot.upload_url, "expiresAt": slot.expires_at.isoformat()}


@app.post("/v1/evidence/{evidence_id}/complete")
def complete_upload(evidence_id: str, body: CompleteRequest, session: Session = Depends(get_session)):
    """Marks the upload stored. The hash must match what was declared (evidence integrity, SSOT 71)."""
    item = session.get(Evidence, evidence_id)
    if item is None:
        return problem(404, "Not found", f"Evidence {evidence_id} was not found.")
    if item.sha256 != body.sha256:
        return problem(409, "Integrity check failed", "The uploaded file does not match the declared SHA-256.")
    if item.status != "STORED":
        item.status = "STORED"
        # Contract: backend/contracts/events/README.md. inspection-service links stored photos to report findings.
        session.add(OutboxEvent(event_type="EvidenceStored", aggregate_id=evidence_id, payload={
            "evidenceId": evidence_id, "jobId": item.job_id, "checklistItemId": item.checklist_item_id, "fileName": item.file_name,
            "storedAt": utcnow().isoformat(), "createdBy": item.created_by,
        }))
        session.commit()
    return evidence_json(item)


@app.get("/v1/evidence/{evidence_id}")
def get_evidence(evidence_id: str, session: Session = Depends(get_session)):
    item = session.get(Evidence, evidence_id)
    if item is None:
        return problem(404, "Not found", f"Evidence {evidence_id} was not found.")
    return evidence_json(item)


def evidence_json(item: Evidence) -> dict:
    return {
        "id": item.id, "jobId": item.job_id, "checklistItemId": item.checklist_item_id, "fileName": item.file_name,
        "contentType": item.content_type, "sizeBytes": item.size_bytes, "status": item.status, "verification": item.verification,
        "capturedBy": item.created_by, "capturedAt": item.created_at.isoformat(),
    }
