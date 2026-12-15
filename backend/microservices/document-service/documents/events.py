"""Publishing and local copies (backend/contracts/events/README.md). Copies carry current state, so replays are harmless."""
from typing import Any

from .models import Document, OutboxEvent, PropertyView
from .rules import to_property_document


def document_changed(doc: Document) -> None:
    """property-service shows staff the document, and the customer's workspace lists it (customerView)."""
    OutboxEvent.objects.create(event_type="DocumentChanged", aggregate_id=doc.id, payload={
        "documentId": doc.id, "propertyId": doc.property_id, "type": doc.type, "status": doc.status, "reviewer": doc.reviewer,
        "stored": doc.stored, "customerView": to_property_document(doc.as_record()),
    })


def apply(envelope: dict[str, Any]) -> None:
    payload = envelope.get("payload") or {}
    event_type = envelope.get("eventType")
    if event_type == "PropertyCreated" and payload.get("propertyId"):
        PropertyView.objects.update_or_create(id=payload["propertyId"], defaults={
            "title": payload.get("title", ""), "location": payload.get("location", ""), "created_by": payload.get("createdBy", "")})
    elif event_type == "PropertiesMerged" and payload.get("from") and payload.get("into"):
        # Documents follow the record that is kept (property-service checked both belong to one customer).
        for doc in Document.objects.filter(property_id=payload["from"]):
            doc.property_id = payload["into"]
            doc.save(update_fields=["property_id"])
            document_changed(doc)
