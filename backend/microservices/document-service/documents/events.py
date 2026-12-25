"""Publishing and local copies (backend/contracts/events/README.md). Copies carry current state, so replays are harmless."""
from typing import Any

from django.db import transaction

from .models import Document, JobView, OutboxEvent, PropertyView, ReportFindings, SupportCase
from .rules import to_property_document


def document_changed(doc: Document) -> None:
    """property-service shows staff the document, and the customer's workspace lists it (customerView)."""
    OutboxEvent.objects.create(event_type="DocumentChanged", aggregate_id=doc.id, payload={
        "documentId": doc.id, "propertyId": doc.property_id, "type": doc.type, "status": doc.status, "reviewer": doc.reviewer,
        "stored": doc.stored, "customerView": to_property_document(doc.as_record()),
    })


def case_changed(case: dict[str, Any]) -> None:
    """property-service shows a property's cases to staff (messages stay here)."""
    OutboxEvent.objects.create(event_type="SupportCaseChanged", aggregate_id=case["id"], payload={
        "caseId": case["id"], "propertyId": case["propertyId"], "subject": case["subject"], "kind": case["kind"], "status": case["status"],
        "stage": case["stage"]})


def partners_follow_merge(old: str, kept: str) -> None:
    """Quote requests and vendor projects go along too. They are in another database, and running this again changes nothing."""
    from partners.models import Project, QuoteRequest
    from partners.router import PARTNERS

    with transaction.atomic(using=PARTNERS):
        for row in [*QuoteRequest.objects.select_for_update().filter(property_id=old), *Project.objects.select_for_update().filter(property_id=old)]:
            row.put({**row.body, "propertyId": kept})


def apply(envelope: dict[str, Any]) -> None:
    payload = envelope.get("payload") or {}
    event_type = envelope.get("eventType")
    if event_type == "PropertyCreated" and payload.get("propertyId"):
        PropertyView.objects.update_or_create(id=payload["propertyId"], defaults={
            "title": payload.get("title", ""), "location": payload.get("location", ""), "created_by": payload.get("createdBy", ""),
            "type": payload.get("type", "")})
    elif event_type == "ReportPublished" and payload.get("propertyId"):
        found = payload["workspace"]["report"]["findings"]
        ReportFindings.objects.update_or_create(property_id=payload["propertyId"], defaults={"findings": [{
            "id": f["id"], "evidence": [{"id": e["id"], "caption": e["caption"]} for e in f["evidence"]], "estimate": f.get("estimate"), "estimateBasis": f.get("estimateBasis")} for f in found]})
    elif event_type == "PropertiesMerged" and payload.get("from") and payload.get("into"):
        # Documents and cases follow the record that is kept (property-service checked both belong to one customer).
        for doc in Document.objects.filter(property_id=payload["from"]):
            doc.property_id = payload["into"]
            doc.save(update_fields=["property_id"])
            document_changed(doc)
        for row in SupportCase.objects.all():
            if row.body.get("propertyId") == payload["from"]:
                row.body = {**row.body, "propertyId": payload["into"]}
                row.save(update_fields=["body"])
                case_changed(row.body)
        JobView.objects.filter(property_id=payload["from"]).update(property_id=payload["into"])
        partners_follow_merge(payload["from"], payload["into"])
    elif event_type == "PoliciesAccepted" and payload.get("customerId"):
        # Accepted while booking (inspection-service): recorded here as the consent of record.
        from .privacy_views import record_consent
        from .support_views import now

        record_consent(payload["customerId"], "service", True, payload.get("source", "account"), payload.get("at") or now())
    elif payload.get("jobId") and payload.get("status") and payload.get("propertyId") and "payment" in payload:
        # Every inspection-service job event carries the job's current state.
        JobView.objects.update_or_create(job_id=payload["jobId"], defaults={
            "customer_id": payload.get("customerId"), "property_id": payload["propertyId"], "payment": payload["payment"], "status": payload["status"]})
