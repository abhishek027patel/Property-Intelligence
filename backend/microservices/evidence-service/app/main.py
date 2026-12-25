"""Evidence service (FastAPI): inspection photos and files, signed upload links, integrity checks, storage (SSOT 52, 71, 72).

Same rules as the monolith's evidence module: inspectors work only on jobs assigned to them (404 otherwise, so job ids
are not confirmed), staff who can view jobs see everything, and the customer who booked a job may open its files once
the report is delivered.
"""
import base64
import io
import os
import re
import threading
import uuid
from collections.abc import Iterator
from contextlib import asynccontextmanager
from typing import Literal
from urllib.parse import quote

from fastapi import Depends, FastAPI, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.orm.exc import StaleDataError

from . import cleanup, internal_client, kafka
from .actor import Actor, current_actor
from .audit import describe
from .db import Evidence, InspectorView, JobView, OutboxEvent, make_sessionmaker, utcnow
from .internal import internal_only, pseudonym
from .parts import PART_BYTES, RESUMABLE_MAX_BYTES, THUMBNAIL_MAX_BYTES, missing_parts, part_count, part_size
from .problems import Problem, forbidden, not_found, problem, register
from .storage import (
    PART_CONTENT_TYPE,
    InvalidUpload,
    LocalDiskStorage,
    ObjectStorage,
    StorageError,
    StorageNotConfigured,
    storage_from_env,
)
from .uploads import Scanner, UploadRefused, accept_upload, check_stored, scanner_from_env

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
    storage = storage_from_env()
    if storage.provider != "none":
        cleanup.start(sessions(), storage, stop)
    yield
    stop.set()


app = FastAPI(title="evidence-service", version="0.2.0", lifespan=lifespan)


def get_session():
    with sessions()() as session:
        yield session


def get_storage() -> ObjectStorage:
    return storage_from_env()


def get_scanner() -> Scanner | None:
    return scanner_from_env()


register(app)


@app.exception_handler(StorageNotConfigured)
async def storage_not_configured(request: Request, _exc: StorageNotConfigured):
    return problem(request, 503, "storage-not-configured", "Object storage is not configured", "No storage provider is configured yet. See backend/microservices/README.md.")


@app.exception_handler(StorageError)
async def storage_error(request: Request, exc: StorageError):
    return problem(request, 502, "storage-error", "File storage error", str(exc))


@app.exception_handler(InvalidUpload)
async def invalid_upload(request: Request, exc: InvalidUpload):
    return problem(request, exc.status, exc.code, exc.title, exc.detail)


@app.exception_handler(internal_client.Refused)
async def another_service_refused(request: Request, exc: internal_client.Refused):
    return problem(request, exc.status, exc.code, exc.title, exc.detail)


@app.exception_handler(StaleDataError)
async def changed_meanwhile(request: Request, _exc: StaleDataError):
    return problem(request, 409, "conflict", "Not allowed in the current state", "This record changed in the meantime. Reload it and try again.")


@app.exception_handler(UploadRefused)
async def upload_refused(request: Request, exc: UploadRefused):
    return problem(request, exc.status, exc.code, exc.title, exc.detail)


SINGLE_MAX_BYTES = 25 * 1024 * 1024


class UploadRequest(BaseModel):
    jobId: str = Field(min_length=1, max_length=40)
    checklistItemId: str = Field(min_length=1, max_length=40)
    fileName: str = Field(min_length=1, max_length=200)
    contentType: Literal["image/jpeg", "image/png", "image/heic", "video/mp4", "video/quicktime", "application/pdf"]
    sizeBytes: int = Field(ge=1, le=RESUMABLE_MAX_BYTES)
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    # In 5 MiB parts that can be resumed (the phone app). Required above 25 MB.
    resumable: bool | None = Field(default=None, strict=True)


class ThumbnailRequest(BaseModel):
    sizeBytes: int = Field(ge=100, le=THUMBNAIL_MAX_BYTES)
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
    if item.refusal:
        body["refusal"] = item.refusal
    if item.upload_id:
        body["uploadId"] = item.upload_id
    if item.joined:
        body["joined"] = True
    if item.cleared_at:
        body["clearedAt"] = item.cleared_at.isoformat()
    if item.thumbnail:
        body["thumbnail"] = item.thumbnail
    if item.ai_note:
        body["aiNote"] = item.ai_note
    return body


def require_any(actor: Actor, *permissions: str) -> None:
    if not actor.can_any(*permissions):
        raise forbidden(*permissions)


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
    if not body.resumable and body.sizeBytes > SINGLE_MAX_BYTES:
        raise Problem(422, "too-large", "File is too large for a single upload", "Files over 25 MB must use a resumable upload.")
    if session.get(JobView, body.jobId) is None:
        raise not_found(f"Job {body.jobId}")
    assert_own_job(session, actor, body.jobId)
    evidence_id = f"EV-{uuid.uuid4()}"
    object_key = f"jobs/{body.jobId}/evidence/{evidence_id}"
    slot = None if body.resumable else storage.create_upload_slot(object_key, body.contentType, body.sizeBytes)
    upload_id = storage.start_multipart(object_key, body.contentType) if body.resumable else None
    session.add(Evidence(
        id=evidence_id, job_id=body.jobId, checklist_item_id=body.checklistItemId, file_name=body.fileName,
        content_type=body.contentType, size_bytes=body.sizeBytes, sha256=body.sha256, object_key=object_key, created_by=actor.id,
        upload_id=upload_id,
    ))
    session.add(OutboxEvent(event_type="EvidenceUploadRequested", aggregate_id=evidence_id, payload={"jobId": body.jobId, "contentType": body.contentType}))
    session.commit()
    return {"evidenceId": evidence_id, "uploadUrl": slot.upload_url if slot else None, "expiresAt": slot.expires_at.isoformat() if slot else None,
            "parts": {"partSize": PART_BYTES, "partCount": part_count(body.sizeBytes)} if upload_id else None}


def refused_before(item: Evidence) -> Problem:
    return Problem(422, "file-refused", "This file cannot be accepted", item.refusal or "It was refused by our checks.")


def conflict(detail: str) -> Problem:
    return Problem(409, "conflict", "Not allowed in the current state", detail)


def join_parts(session: Session, storage: ObjectStorage, item: Evidence) -> None:
    """Refused while any part is missing, so the app knows exactly what to send again."""
    try:
        parts = storage.list_parts(item.object_key, item.upload_id or "")
    except InvalidUpload as e:
        # The parts are gone because an earlier try joined them and then stopped before it was recorded.
        if e.code != "upload-gone" or storage.stat(item.object_key) is None:
            raise
    else:
        missing = missing_parts(item.size_bytes, {p.number: p.size_bytes for p in parts})
        if missing:
            raise Problem(409, "parts-missing", "Some parts have not been uploaded", f"Upload part(s) {', '.join(map(str, missing))} and complete again.")
        storage.complete_multipart(item.object_key, item.upload_id or "", parts)
    item.joined = True
    session.commit()


@app.post("/v1/evidence/{evidence_id}/complete")
def complete_upload(evidence_id: str, response: Response, actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
                    storage: ObjectStorage = Depends(get_storage), scanner: Scanner | None = Depends(get_scanner)):
    """After the client uploaded to the link: the file must be there with the declared size and SHA-256, really be a photo,
    video or PDF, and pass the virus check (SSOT 71). Evidence is kept exactly as it was taken."""
    require_any(actor, "inspector_app.use", "jobs.view")
    item = own_evidence(session, actor, evidence_id)
    if item.status == "REFUSED":
        raise refused_before(item)
    if item.status == "STORED":
        return evidence_json(item)
    if item.upload_id and not item.joined:
        join_parts(session, storage, item)
    done = None
    try:
        if item.joined:
            object_key = item.object_key
            kind = check_stored(storage, object_key, item.content_type, item.size_bytes, item.sha256, phone_media=True, scanner=scanner)
        else:
            file = accept_upload(storage, item.object_key, item.content_type, item.size_bytes, item.sha256, phone_media=True, scanner=scanner)
            object_key, kind, done = (file.object_key, file.kind, file.done) if file else ("", None, None)
    except UploadRefused as e:
        if e.code == "file-refused":  # the record says why, so nobody sends it again
            item.status, item.refusal = "REFUSED", e.detail
            session.commit()
        raise
    if kind is None:
        raise conflict("The file has not been uploaded yet.")
    before = {"status": item.status}
    item.status, item.stored_at, item.object_key, item.content_type = "STORED", utcnow(), object_key, kind
    # Contract: backend/contracts/events/README.md. inspection-service links stored photos to report findings.
    session.add(OutboxEvent(event_type="EvidenceStored", aggregate_id=evidence_id, payload={
        "evidenceId": evidence_id, "jobId": item.job_id, "checklistItemId": item.checklist_item_id, "fileName": item.file_name,
        "storedAt": item.stored_at.isoformat(), "createdBy": item.created_by, "sha256": item.sha256,
        "contentType": item.content_type,
    }))
    try:
        session.commit()
    except StaleDataError:
        # A phone that stopped waiting asks again while the first check still runs: whichever finishes first counts.
        session.rollback()
        now = session.get(Evidence, evidence_id, populate_existing=True)
        if now is None or now.status != "STORED":
            raise
        return evidence_json(now)
    if done:
        done()
    describe(response, "Evidence stored", "evidence", evidence_id, before, {"status": "STORED", "sha256": item.sha256, "jobId": item.job_id})
    return evidence_json(item)


@app.get("/v1/evidence/{evidence_id}/parts")
def list_parts(evidence_id: str, actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
               storage: ObjectStorage = Depends(get_storage)):
    """Which parts are in storage and which are still missing, to go on after a break."""
    require_any(actor, "inspector_app.use", "jobs.view")
    item = own_evidence(session, actor, evidence_id)
    if not item.upload_id:
        raise conflict("This upload is not resumable.")
    there = item.status != "UPLOAD_PENDING" or bool(item.joined)
    uploaded = [] if there else storage.list_parts(item.object_key, item.upload_id)
    return {
        "partSize": PART_BYTES, "partCount": part_count(item.size_bytes),
        "uploaded": [{"partNumber": p.number, "sizeBytes": p.size_bytes} for p in uploaded],
        "missing": [] if there else missing_parts(item.size_bytes, {p.number: p.size_bytes for p in uploaded}),
        "status": item.status, **({"refusal": item.refusal} if item.refusal else {}),
    }


@app.post("/v1/evidence/{evidence_id}/parts/{part_number}", status_code=201)
def part_link(evidence_id: str, part_number: str, actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
              storage: ObjectStorage = Depends(get_storage)):
    """A fresh signed link for one part; ask again whenever a link expires."""
    require_any(actor, "inspector_app.use", "jobs.view")
    item = own_evidence(session, actor, evidence_id)
    if not item.upload_id:
        raise conflict("This upload is not resumable.")
    if item.status == "REFUSED":
        raise refused_before(item)
    if item.status == "STORED" or item.joined:
        raise conflict("This file is already stored.")
    number = int(part_number) if re.fullmatch(r"[0-9]{1,6}", part_number) else 0
    size = part_size(item.size_bytes, number)
    if size is None:
        raise Problem(422, "invalid-part", "No such part", f"Parts are numbered 1 to {part_count(item.size_bytes)}.")
    slot = storage.create_part_slot(item.object_key, item.upload_id, number, size)
    return {"partNumber": number, "sizeBytes": size, "uploadUrl": slot.upload_url, "expiresAt": slot.expires_at.isoformat(), "contentType": PART_CONTENT_TYPE}


@app.post("/v1/evidence/{evidence_id}/thumbnail", status_code=201)
def thumbnail_link(evidence_id: str, body: ThumbnailRequest, actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
                   storage: ObjectStorage = Depends(get_storage)):
    """The capturing phone makes a small JPEG, so lists on phones load a few kilobytes (SSOT 141.5). Optional."""
    require_any(actor, "inspector_app.use")
    item = own_evidence(session, actor, evidence_id)
    if not item.content_type.startswith("image/"):
        raise Problem(422, "not-an-image", "No thumbnail for this file", "Thumbnails are for photos.")
    if item.thumbnail and item.thumbnail["status"] == "STORED":
        raise conflict("This photo already has a thumbnail.")
    object_key = f"{item.object_key}.thumb.jpg"
    slot = storage.create_upload_slot(object_key, "image/jpeg", body.sizeBytes)
    item.thumbnail = {"objectKey": object_key, "sizeBytes": body.sizeBytes, "sha256": body.sha256, "status": "UPLOAD_PENDING"}
    session.commit()
    return {"uploadUrl": slot.upload_url, "expiresAt": slot.expires_at.isoformat(), "contentType": "image/jpeg"}


@app.post("/v1/evidence/{evidence_id}/thumbnail/complete")
def thumbnail_complete(evidence_id: str, actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
                       storage: ObjectStorage = Depends(get_storage), scanner: Scanner | None = Depends(get_scanner)):
    require_any(actor, "inspector_app.use")
    item = own_evidence(session, actor, evidence_id)
    small = item.thumbnail
    if not small:
        raise conflict("Ask for a thumbnail upload first.")
    if small["status"] == "STORED":
        return evidence_json(item)
    try:
        file = accept_upload(storage, small["objectKey"], "image/jpeg", small["sizeBytes"], small["sha256"], scanner=scanner)
    except UploadRefused as e:
        if e.status != 422:
            raise
        storage.delete(small["objectKey"])
        item.thumbnail = None
        session.commit()
        raise Problem(422, "invalid-thumbnail", "The thumbnail was not accepted",
                      "It must be the JPEG declared (size and SHA-256). The photo itself is not affected.") from e
    if file is None:
        raise conflict("The file has not been uploaded yet.")
    item.thumbnail = {**small, "objectKey": file.object_key, "status": "STORED"}
    session.commit()
    file.done()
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


MAX_CHECKED_BYTES = 15 * 1024 * 1024


@app.post("/v1/admin/evidence/{evidence_id}/ai-check")
def ai_check(evidence_id: str, response: Response, actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
             storage: ObjectStorage = Depends(get_storage)):
    """AI photo check (SSOT 84): a note for staff on what a photo shows. ai-service asks the model; the note is kept here,
    labelled as AI, and never upgrades the evidence."""
    require_any(actor, "qa.review")
    internal_client.call("ai", "GET", "/internal/ai/photo-check", timeout=10)  # refused while it is not released
    item = session.get(Evidence, evidence_id)
    if item is None or item.status != "STORED":
        raise not_found(f"Evidence {evidence_id}")
    if item.content_type not in ("image/jpeg", "image/png"):
        raise Problem(422, "unsupported-photo", "Only JPEG and PNG photos can be checked", f"{item.id} is {item.content_type}.")
    session.commit()  # gives the database connection back: the model may take a minute
    try:
        shows = internal_client.call("inspection", "GET", f"/internal/jobs/{quote(item.job_id, safe='')}/checklist-items/{quote(item.checklist_item_id, safe='')}", timeout=10)
    except internal_client.Refused as e:
        if e.status != 404:
            raise
        shows = {"label": item.checklist_item_id, "category": "Unknown", "observation": ""}
    chunks = storage.read(item.object_key)
    if chunks is None:
        raise not_found("Evidence file")
    photo = bytearray()
    for chunk in chunks:
        photo += chunk
        if len(photo) > MAX_CHECKED_BYTES:
            raise Problem(413, "photo-too-large", "Photo too large", "Photos over 15 MB cannot be checked.")
    note = internal_client.call("ai", "POST", "/internal/ai/photo-check", {
        "jobId": item.job_id, "item": shows, "file": {"mediaType": item.content_type, "base64": base64.b64encode(photo).decode(), "name": item.file_name}})
    item.ai_note = {**note, "createdAt": utcnow().isoformat()}
    session.commit()
    describe(response, "AI photo note prepared", "evidence", item.id, None, {k: note[k] for k in ("matchesItem", "quality", "model")})
    return evidence_json(item)


@app.get("/v1/evidence/{evidence_id}/content")
def evidence_content(evidence_id: str, variant: str = "", actor: Actor = Depends(current_actor), session: Session = Depends(get_session),
                     storage: ObjectStorage = Depends(get_storage)):
    """The file: staff and the job's inspector; the customer who booked the job once the report is delivered.
    ?variant=thumb: the small JPEG when there is one, otherwise the file itself."""
    item = session.get(Evidence, evidence_id)
    if item is None:
        raise not_found(f"Evidence {evidence_id}")
    job = session.get(JobView, item.job_id)
    customer_may_view = "customer" in actor.roles and job is not None and job.customer_id == actor.id and job.status == "DELIVERED"
    if not customer_may_view:
        assert_own_job(session, actor, item.job_id)
        if not actor.can_any("jobs.view", "inspector_app.use"):
            raise not_found(f"Evidence {evidence_id}")
    if item.status != "STORED":
        raise not_found(f"Evidence {evidence_id}")
    small = item.thumbnail if variant == "thumb" and item.thumbnail and item.thumbnail["status"] == "STORED" else None
    chunks: Iterator[bytes] | None = storage.read(small["objectKey"] if small else item.object_key)
    if chunks is None:
        raise not_found("Evidence file")
    response = StreamingResponse(chunks, media_type="image/jpeg" if small else item.content_type, headers={
        "cache-control": "private, no-store", "x-content-type-options": "nosniff", "x-evidence-variant": "thumb" if small else "full",
        "content-disposition": f'inline; filename="{item.id}"',
    })
    # Office staff opening a full file: the gateway writes it down before anything is shown. Not the small previews.
    if not customer_may_view and not small and actor.can("jobs.view"):
        describe(response, f"Evidence opened: {item.job_id}", "evidence", item.id)
    return response


@app.put("/v1/storage/objects/{key}", status_code=201)
async def local_upload(key: str, request: Request, storage: ObjectStorage = Depends(get_storage)):
    """The "bucket" for local-disk upload links. No sign-in: the signature is the permission, like an S3 pre-signed URL."""
    if not isinstance(storage, LocalDiskStorage):
        raise not_found("Storage endpoint")
    declared = request.query_params.get("size", "")
    # Whatever the link or the sender says, no more than one file or part is held here.
    most = min(int(declared), SINGLE_MAX_BYTES) if declared.isdigit() else SINGLE_MAX_BYTES
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > most:
            raise InvalidUpload(413, "File is larger than the upload slot allows", "too-large")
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


@app.get("/internal/evidence/{evidence_id}/file", dependencies=[Depends(internal_only)])
def stored_file(evidence_id: str, session: Session = Depends(get_session)):
    """Where a finished photo is kept, for document-service: it shows a vendor the photos a customer chose to share."""
    item = session.get(Evidence, evidence_id)
    if item is None or item.status != "STORED":
        raise not_found("Photo")
    return {"objectKey": item.object_key, "contentType": item.content_type}


@app.get("/internal/integrations", dependencies=[Depends(internal_only)])
def integrations(storage: ObjectStorage = Depends(get_storage)):
    """What this service has connected, without any secret (document-service shows it to admins)."""
    detail = {"local": "This server's disk — back it up",
              "s3": f"S3-compatible bucket {os.environ.get('OBJECT_STORAGE_BUCKET', '')}".strip()}.get(storage.provider, "Uploads disabled")
    return [{"area": "File storage", "provider": storage.provider, "configured": storage.provider != "none", "detail": detail}]
