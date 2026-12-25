"""Documents context (SSOT 21, A.11). Same record as StoredDocument in packages/domain/src/documents.ts.
Statuses never include "title verified": document review is not a title guarantee."""
import uuid

from django.db import models


class Document(models.Model):
    id = models.CharField(max_length=60, primary_key=True)
    property_id = models.CharField(max_length=40, db_index=True)
    type = models.CharField(max_length=80)
    file_name = models.CharField(max_length=200)
    content_type = models.CharField(max_length=60)
    size_bytes = models.IntegerField()
    sha256 = models.CharField(max_length=64)
    object_key = models.CharField(max_length=300)
    stored = models.BooleanField(default=False)
    status = models.CharField(max_length=32, default="UPLOADED")
    document_date = models.DateField(null=True, blank=True)
    uploaded_by = models.CharField(max_length=120)
    uploaded_at = models.DateTimeField()
    reviewer = models.CharField(max_length=120, null=True, blank=True)
    notes = models.JSONField(default=list)
    # What the AI read in the document and what staff decided about it (AiDocumentReview in packages/domain).
    ai_review = models.JSONField(null=True, blank=True)
    # Never finished, so what had arrived was deleted (cleanup.py).
    cleared_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["uploaded_at"]

    def as_record(self) -> dict:
        """The StoredDocument shape the API returns."""
        return {
            "id": self.id, "propertyId": self.property_id, "type": self.type, "fileName": self.file_name, "contentType": self.content_type,
            "sizeBytes": self.size_bytes, "sha256": self.sha256, "objectKey": self.object_key, "stored": self.stored, "status": self.status,
            "documentDate": self.document_date.isoformat() if self.document_date else None, "uploadedBy": self.uploaded_by,
            "uploadedAt": self.uploaded_at.isoformat(), "reviewer": self.reviewer, "notes": self.notes,
            **({"aiReview": self.ai_review} if self.ai_review else {}),
        }


class PropertyView(models.Model):
    """Who owns a property (bookings and documents are owner only), copied from PropertyCreated (SSOT 48)."""

    id = models.CharField(max_length=40, primary_key=True)
    title = models.CharField(max_length=200)
    location = models.CharField(max_length=200)
    created_by = models.CharField(max_length=120, db_index=True)
    type = models.CharField(max_length=60, default="")


class ReportFindings(models.Model):
    """What a quote request may name from the delivered report, copied from ReportPublished: each finding's id, its photos
    and our estimate. Nothing else of the report."""

    property_id = models.CharField(max_length=40, primary_key=True)
    findings = models.JSONField(default=list)


class OutboxEvent(models.Model):
    """Transactional outbox (SSOT 50). `python manage.py kafka` publishes rows when KAFKA_ENABLED=true."""

    event_id = models.UUIDField(default=uuid.uuid4, unique=True)
    event_type = models.CharField(max_length=80)
    aggregate_id = models.CharField(max_length=80)
    payload = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    published_at = models.DateTimeField(null=True, blank=True)


class SupportCase(models.Model):
    """A support case or dispute (SupportCase in packages/domain/src/support.ts), stored as the API returns it to staff."""

    id = models.CharField(max_length=20, primary_key=True)
    customer_id = models.CharField(max_length=120, db_index=True)
    kind = models.CharField(max_length=20)
    status = models.CharField(max_length=30)
    updated_at = models.CharField(max_length=40)
    body = models.JSONField()


class JobView(models.Model):
    """A job's owner, property and payment state, copied from inspection-service job events (cases link to jobs)."""

    job_id = models.CharField(max_length=40, primary_key=True)
    customer_id = models.CharField(max_length=120, null=True, blank=True)
    property_id = models.CharField(max_length=40)
    payment = models.CharField(max_length=20)
    status = models.CharField(max_length=20)


class ConsentRecord(models.Model):
    """Append-only consent per purpose with the policy versions accepted (ConsentRecord in privacy.ts): a change of
    mind is a new record, never an edit. After account deletion the record stays as proof, under a pseudonym."""

    id = models.CharField(max_length=60, primary_key=True)
    customer_id = models.CharField(max_length=120, db_index=True)
    recorded = models.DateTimeField(auto_now_add=True)  # microseconds: keeps two quick changes in order
    body = models.JSONField()


class DeletionRequest(models.Model):
    """A customer's account deletion request (DeletionRequest in privacy.ts)."""

    id = models.CharField(max_length=20, primary_key=True)
    customer_id = models.CharField(max_length=120, db_index=True)
    status = models.CharField(max_length=20)
    body = models.JSONField()


class PlatformSettingsRow(models.Model):
    """The platform settings (one row, id "platform"), versioned for If-Match (PlatformSettings in settings.ts)."""

    id = models.CharField(max_length=20, primary_key=True)
    version = models.IntegerField()
    body = models.JSONField()


class CostItem(models.Model):
    """One rate in the cost library (CostItem in packages/domain/src/cost-library.ts), versioned for If-Match."""

    id = models.CharField(max_length=20, primary_key=True)
    version = models.IntegerField()
    body = models.JSONField()
