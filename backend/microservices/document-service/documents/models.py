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

    class Meta:
        ordering = ["uploaded_at"]

    def as_record(self) -> dict:
        """The StoredDocument shape the API returns."""
        return {
            "id": self.id, "propertyId": self.property_id, "type": self.type, "fileName": self.file_name, "contentType": self.content_type,
            "sizeBytes": self.size_bytes, "sha256": self.sha256, "objectKey": self.object_key, "stored": self.stored, "status": self.status,
            "documentDate": self.document_date.isoformat() if self.document_date else None, "uploadedBy": self.uploaded_by,
            "uploadedAt": self.uploaded_at.isoformat(), "reviewer": self.reviewer, "notes": self.notes,
        }


class PropertyView(models.Model):
    """Who owns a property (bookings and documents are owner only), copied from PropertyCreated (SSOT 48)."""

    id = models.CharField(max_length=40, primary_key=True)
    title = models.CharField(max_length=200)
    location = models.CharField(max_length=200)
    created_by = models.CharField(max_length=120, db_index=True)


class OutboxEvent(models.Model):
    """Transactional outbox (SSOT 50). `python manage.py kafka` publishes rows when KAFKA_ENABLED=true."""

    event_id = models.UUIDField(default=uuid.uuid4, unique=True)
    event_type = models.CharField(max_length=80)
    aggregate_id = models.CharField(max_length=80)
    payload = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    published_at = models.DateTimeField(null=True, blank=True)
