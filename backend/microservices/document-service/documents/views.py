from django.db import transaction
from rest_framework import status as http
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import CORE_DOCUMENTS, TRANSITIONS, Document, DocumentStatus, OutboxEvent
from .serializers import DocumentSerializer, StatusChangeSerializer


def _problem(status_code: int, title: str, detail: str) -> Response:
    return Response({"type": "about:blank", "title": title, "status": status_code, "detail": detail}, status=status_code, content_type="application/problem+json")


@api_view(["GET", "POST"])
def property_documents(request, property_id: str):
    if request.method == "GET":
        docs = Document.objects.filter(property_id=property_id)
        return Response(DocumentSerializer(docs, many=True).data)

    serializer = DocumentSerializer(data={**request.data, "propertyId": property_id})
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        doc = serializer.save()
        OutboxEvent.objects.create(event_type="DocumentUploaded", aggregate_id=str(doc.id), payload={"documentId": str(doc.id), "propertyId": property_id, "type": doc.type})
    return Response(DocumentSerializer(doc).data, status=http.HTTP_201_CREATED)


@api_view(["POST"])
def change_status(request, document_id):
    try:
        doc = Document.objects.get(id=document_id)
    except (Document.DoesNotExist, ValueError):
        return _problem(404, "Not found", f"Document {document_id} was not found.")
    body = StatusChangeSerializer(data=request.data)
    body.is_valid(raise_exception=True)
    target = body.validated_data["status"]
    if target not in TRANSITIONS.get(doc.status, set()):
        return _problem(409, "Not allowed in the current state", f"Cannot move from {doc.status} to {target}.")
    if target == DocumentStatus.PROFESSIONALLY_REVIEWED and not body.validated_data.get("reviewer"):
        return _problem(400, "Reviewer required", "Professional review must name the reviewer.")
    with transaction.atomic():
        doc.status = target
        if body.validated_data.get("note"):
            doc.note = body.validated_data["note"]
        if body.validated_data.get("reviewer"):
            doc.reviewed_by = body.validated_data["reviewer"]
        if target == DocumentStatus.EXTRACTED:
            doc.extraction = "Complete"
        doc.save()
        OutboxEvent.objects.create(event_type="DocumentStatusChanged", aggregate_id=str(doc.id), payload={"documentId": str(doc.id), "propertyId": doc.property_id, "status": target})
    return Response(DocumentSerializer(doc).data)


@api_view(["GET"])
def missing_documents(request, property_id: str):
    """Core documents not yet received for this property. A gap list, not a legal opinion."""
    received = {d.type.lower() for d in Document.objects.filter(property_id=property_id)}
    missing = [{"type": t, "why": why} for t, why in CORE_DOCUMENTS if t.lower() not in received]
    return Response({"propertyId": property_id, "missing": missing, "note": "Document review is not a title guarantee. Title questions go to a qualified lawyer."})
