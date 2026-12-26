"""Property documents (SSOT 21, 140.4): the same API and rules as the monolith's documents module. Customers upload
through signed links (the same storage as evidence) and see only their own properties' documents; staff with
documents.review see all and move documents through the statuses. Review is not a title guarantee."""
import logging
import re
import uuid

from django.db import transaction
from django.http import StreamingHttpResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import peers
from .actor import Actor, actor_from
from .audit import describe
from .domain_data import DOCUMENT_TYPES
from .events import document_changed
from .internal_client import Refused
from .models import Document, PropertyView
from .problems import field_errors, problem
from .rules import STATUSES, missing_documents, status_change_problem, to_property_document
from .storage import InvalidUpload, StorageError, StorageNotConfigured, storage_from_env
from .uploads import UploadRefused, accept_upload, scanner_from_env

log = logging.getLogger("document-service")


class Problem(Exception):
    def __init__(self, status: int, code: str, title: str, detail: str | None = None, errors: list[dict] | None = None):
        super().__init__(detail or title)
        self.status, self.code, self.title, self.detail, self.errors = status, code, title, detail, errors or []


def not_found(what: str) -> Problem:
    return Problem(404, "not-found", "Not found", f"{what} was not found.")


def get_storage():
    """Tests replace this."""
    return storage_from_env()


def get_scanner():
    """Tests replace this."""
    return scanner_from_env()


def handled(view):
    """Turns Problems, sign-in and storage failures into RFC 9457 responses."""

    def wrapper(request, *args, **kwargs):
        actor = actor_from(request)
        if actor is None:
            return problem(401, "unauthenticated", "Sign in required", request=request)
        try:
            return view(request, actor, *args, **kwargs)
        except Problem as e:
            return problem(e.status, e.code, e.title, e.detail, e.errors, request)
        except Refused as e:
            return problem(e.status, e.code, e.title, e.detail, e.errors, request)
        except StorageNotConfigured:
            return problem(503, "storage-not-configured", "Object storage is not configured", request=request)
        except StorageError as e:
            log.warning("File storage: %s", e)
            return problem(502, "storage-error", "File storage error", "File storage did not answer. Try again in a moment.", request=request)
        except InvalidUpload as e:
            return problem(e.status, e.code, e.title, request=request)
        except UploadRefused as e:
            return problem(e.status, e.code, e.title, e.detail, request=request)

    wrapper.__name__ = view.__name__
    return wrapper


class UploadBody(serializers.Serializer):
    type = serializers.ChoiceField(choices=DOCUMENT_TYPES)
    fileName = serializers.CharField(min_length=1, max_length=200)
    contentType = serializers.ChoiceField(choices=["application/pdf", "image/jpeg", "image/png"])
    sizeBytes = serializers.IntegerField(min_value=1, max_value=25 * 1024 * 1024)
    sha256 = serializers.RegexField(r"^[a-f0-9]{64}$")
    documentDate = serializers.DateField(allow_null=True, required=False, default=None)


class StatusBody(serializers.Serializer):
    status = serializers.ChoiceField(choices=STATUSES)
    note = serializers.CharField(max_length=2000, allow_blank=True, required=False, default="")
    reviewer = serializers.CharField(max_length=120, allow_null=True, allow_blank=True, required=False, default=None)


def parsed(serializer_class, data) -> dict:
    body = serializer_class(data=data)
    if not body.is_valid():
        raise Problem(400, "validation", "Request is not valid", "One or more fields are invalid.", field_errors(body.errors))
    return body.validated_data


def just_added(property_id: str) -> PropertyView | None:
    """People upload right after they add their home, sometimes before its event is here. Not saved: the event does that."""
    p = peers.new_property(property_id)
    return PropertyView(id=p["propertyId"], title=p["title"], location=p["location"], created_by=p["createdBy"], type=p["type"]) if p else None


def property_for(actor: Actor, property_id: str) -> PropertyView:
    """The owner, or staff who review documents; anyone else gets 404 (ids are not confirmed)."""
    prop = PropertyView.objects.filter(id=property_id).first() or just_added(property_id)
    if prop is None or (prop.created_by != actor.id and not actor.can("documents.review")):
        raise not_found(f"Property {property_id}")
    return prop


def paged(request, rows) -> tuple[list, dict[str, str]]:
    """Keyset paging as in the monolith (http/paging.ts): ?limit=1..1000 (default 100) and ?cursor=<last id>. The header
    X-Next-Cursor says that more may follow."""
    asked = re.match(r"-?\d+", request.query_params.get("limit", ""))
    limit = 100 if "limit" not in request.query_params else min(int(asked[0]), 1000) if asked and int(asked[0]) > 0 else 1000
    cursor = request.query_params.get("cursor", "")
    rows = rows.order_by("id")
    if re.fullmatch(r"[A-Za-z0-9_.:-]{1,100}", cursor):
        rows = rows.filter(id__gt=cursor)
    found = list(rows[:limit])
    return found, {"X-Next-Cursor": found[-1].id} if len(found) == limit else {}


def document_for(actor: Actor, document_id: str) -> Document:
    doc = Document.objects.filter(id=document_id).first()
    if doc is None:
        raise not_found(f"Document {document_id}")
    property_for(actor, doc.property_id)
    return doc


@api_view(["POST"])
@handled
def upload(request, actor: Actor, property_id: str):
    # Admin · Site can pause customer uploads; staff can still add documents for a customer.
    if "customer" in actor.roles:
        from .settings_views import current

        if not current()[0]["features"]["documentUploads"]:
            raise Problem(503, "feature-off", "Document uploads is switched off", "Document uploads are paused for now. Please try again later.")
    prop = property_for(actor, property_id)
    body = parsed(UploadBody, request.data)
    doc_id = f"DOC-{uuid.uuid4()}"
    object_key = f"properties/{prop.id}/documents/{doc_id}"
    slot = get_storage().create_upload_slot(object_key, body["contentType"], body["sizeBytes"])
    Document.objects.create(id=doc_id, property_id=prop.id, type=body["type"], file_name=body["fileName"], content_type=body["contentType"],
                            size_bytes=body["sizeBytes"], sha256=body["sha256"], object_key=object_key, document_date=body["documentDate"],
                            uploaded_by=actor.id, uploaded_at=timezone.now())
    return Response({"documentId": doc_id, "uploadUrl": slot.upload_url, "expiresAt": slot.expires_at.isoformat()}, status=201)


@api_view(["POST"])
@handled
def complete(request, actor: Actor, document_id: str):
    """The file must be there as declared, really be a PDF or picture, and pass the virus check (uploads.py)."""
    doc = document_for(actor, document_id)
    if doc.stored:
        return Response(to_property_document(doc.as_record()))
    file = accept_upload(get_storage(), doc.object_key, doc.content_type, doc.size_bytes, doc.sha256, scanner=get_scanner())
    if file is None:
        raise Problem(409, "conflict", "Not allowed in the current state", "The file has not been uploaded yet.")
    with transaction.atomic():
        doc.stored, doc.object_key = True, file.object_key
        doc.save(update_fields=["stored", "object_key"])
        document_changed(doc)
    file.done()
    return describe(Response(to_property_document(doc.as_record())), f"Document uploaded: {doc.type}", "document", doc.id,
                    after={"propertyId": doc.property_id, "type": doc.type})


@api_view(["GET"])
@handled
def property_documents(request, actor: Actor, property_id: str):
    prop = property_for(actor, property_id)
    docs = [d.as_record() for d in Document.objects.filter(property_id=prop.id, stored=True)]
    return Response({"documents": [to_property_document(d) for d in docs], "missing": missing_documents(docs)})


@api_view(["GET"])
@handled
def content(request, actor: Actor, document_id: str):
    doc = document_for(actor, document_id)
    if not doc.stored:
        raise not_found(f"Document {doc.id}")
    chunks = get_storage().read(doc.object_key)
    if chunks is None:
        raise not_found("Document file")
    response = StreamingHttpResponse(chunks, content_type=doc.content_type)
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Disposition"] = f'inline; filename="{doc.id}"'
    # Staff opening a customer's paper: the gateway writes it down before anything is shown.
    return response if "customer" in actor.roles else describe(response, f"Document opened: {doc.type}", "document", doc.id)


@api_view(["GET"])
@handled
def queue(request, actor: Actor):
    """Staff documents queue, oldest first, optionally by status."""
    if not actor.can("documents.review"):
        raise Problem(403, "forbidden", "Not allowed for this role", "Needs documents.review.")
    status = request.query_params.get("status")
    rows = Document.objects.filter(stored=True)
    docs, more = paged(request, rows.filter(status=status) if status else rows)
    docs.sort(key=lambda d: d.uploaded_at)
    titles = {p.id: f"{p.title} · {p.location}" for p in PropertyView.objects.filter(id__in={d.property_id for d in docs})}
    return Response([{**d.as_record(), "propertyTitle": titles.get(d.property_id, d.property_id)} for d in docs], headers=more)


@api_view(["PUT"])
@handled
def change_status(request, actor: Actor, document_id: str):
    if not actor.can("documents.review"):
        raise Problem(403, "forbidden", "Not allowed for this role", "Needs documents.review.")
    doc = document_for(actor, document_id)
    body = parsed(StatusBody, request.data)
    note, reviewer = body["note"] or "", (body["reviewer"] or "").strip() or None
    reason = status_change_problem(doc.as_record(), body["status"], note, reviewer)
    if reason:
        raise Problem(422, "invalid-status-change", "Cannot change the status", reason)
    before = {"status": doc.status, "reviewer": doc.reviewer}
    with transaction.atomic():
        doc.status = body["status"]
        doc.reviewer = reviewer or doc.reviewer
        doc.notes = [*doc.notes, {"at": timezone.now().isoformat(), "author": actor.name, "text": note.strip() or f"Status set to {doc.status}",
                                  "status": doc.status}]
        doc.save()
        document_changed(doc)
    return describe(Response(doc.as_record()), f"Document status: {doc.status}", "document", doc.id, before,
                    {"status": doc.status, "reviewer": doc.reviewer})
