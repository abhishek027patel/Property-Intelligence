"""AI document review (SSOT 21, 84): the same API as the monolith's document-review.ts. ai-service reads the file and
suggests details with their page and exact words; the suggestion is kept here and nothing of it reaches the customer until a
member of staff accepts it."""
import base64

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import internal_client, views
from .actor import Actor
from .audit import describe
from .events import document_changed
from .models import Document, OutboxEvent
from .rules import review_decision_problem
from .support_views import now, require
from .views import Problem, handled, not_found, parsed

MAX_BYTES = 25 * 1024 * 1024


class FieldBody(serializers.Serializer):
    key = serializers.CharField(max_length=60, allow_blank=True, trim_whitespace=False)
    label = serializers.CharField(max_length=80, allow_blank=True, trim_whitespace=False)
    value = serializers.CharField(max_length=300, allow_blank=True)
    page = serializers.IntegerField(min_value=1, allow_null=True)
    quote = serializers.CharField(max_length=300, allow_blank=True, trim_whitespace=False)


class DecisionBody(serializers.Serializer):
    decision = serializers.ChoiceField(choices=["accept", "reject"])
    summary = serializers.CharField(max_length=1200, allow_blank=True, required=False)
    fields = FieldBody(many=True, required=False)
    note = serializers.CharField(max_length=1000, allow_blank=True, required=False)


def suggest(actor: Actor, document_id: str) -> Response:
    internal_client.call("ai", "GET", "/internal/ai/document-review", timeout=10)  # refused while it is not released
    doc = Document.objects.filter(id=document_id, stored=True).first()
    if doc is None:
        raise not_found(f"Document {document_id}")
    chunks = views.get_storage().read(doc.object_key)
    if chunks is None:
        raise not_found("Document file")
    data = bytearray()
    for chunk in chunks:
        data += chunk
        if len(data) > MAX_BYTES:
            raise Problem(413, "document-too-large", "Document too large", "Documents over 25 MB cannot be reviewed.")
    read = internal_client.call("ai", "POST", "/internal/ai/document-review", {
        "propertyId": doc.property_id, "type": doc.type, "file": {"mediaType": doc.content_type, "base64": base64.b64encode(data).decode(), "name": doc.file_name}})
    review = {**read, "state": "AI_SUGGESTED", "createdAt": now(), "reviewedBy": None, "reviewedAt": None, "reviewNote": None}
    with transaction.atomic():
        # The customer may have asked for deletion while the model was reading: then there is nothing to keep it with.
        kept = Document.objects.select_for_update().filter(id=document_id, stored=True).first()
        if kept is None:
            raise not_found(f"Document {document_id}")
        accepted = (kept.ai_review or {}).get("state") == "REVIEWED"
        kept.ai_review = review
        kept.save(update_fields=["ai_review"])
        if accepted:  # what the customer saw is replaced by a suggestion they may not see
            document_changed(kept)
        OutboxEvent.objects.create(event_type="DocumentAiReviewSuggested", aggregate_id=doc.id, payload={"documentId": doc.id, "propertyId": doc.property_id, "fields": len(review["fields"])})
    return describe(Response(review, status=201), "AI document review prepared", "document", doc.id,
                    after={"fields": len(review["fields"]), "model": review["model"], "promptVersion": review["promptVersion"]})


def decide(actor: Actor, document_id: str, data) -> Response:
    with transaction.atomic():
        doc = Document.objects.select_for_update().filter(id=document_id).first()
        if doc is None:
            raise not_found(f"Document {document_id}")
        body = parsed(DecisionBody, data)
        current = doc.ai_review
        problem = review_decision_problem(current, body)
        if problem or not current:
            raise Problem(422, "invalid-review-decision", "Cannot record the decision", problem)
        accept, note = body["decision"] == "accept", (body.get("note") or "").strip()
        after = {**current, "state": "REVIEWED" if accept else "REJECTED", "reviewedBy": actor.name, "reviewedAt": now(), "reviewNote": note or None}
        if accept:
            after["summary"] = body.get("summary", current["summary"]).strip()
            after["fields"] = [dict(f) for f in body.get("fields", current["fields"])]
        edited = accept and (after["summary"], after["fields"]) != (current["summary"], current["fields"])
        doc.ai_review = after
        doc.save(update_fields=["ai_review"])
        document_changed(doc)
        OutboxEvent.objects.create(event_type="DocumentAiReviewDecided", aggregate_id=doc.id, payload={"documentId": doc.id, "decision": body["decision"], "edited": edited})
    words = ("accepted with edits" if edited else "accepted") if accept else "rejected"
    return describe(Response(after), f"AI document review {words}", "document", doc.id, {"state": current["state"]}, {"state": after["state"], "edited": edited})


@api_view(["POST", "PUT"])
@handled
def ai_review(request, actor: Actor, document_id: str):
    require(actor, "documents.review")
    return suggest(actor, document_id) if request.method == "POST" else decide(actor, document_id, request.data)
