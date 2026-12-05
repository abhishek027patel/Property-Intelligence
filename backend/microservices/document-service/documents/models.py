"""Documents context (SSOT 21, A.11). Statuses never include "title verified": review is not a title guarantee."""
import uuid

from django.db import models


class DocumentStatus(models.TextChoices):
    UPLOADED = "UPLOADED"
    EXTRACTED = "EXTRACTED"
    SOURCE_CHECKED = "SOURCE_CHECKED"
    MATCHED = "MATCHED"
    PROFESSIONALLY_REVIEWED = "PROFESSIONALLY_REVIEWED"
    ISSUE_IDENTIFIED = "ISSUE_IDENTIFIED"
    INCOMPLETE = "INCOMPLETE"
    EXPIRED = "EXPIRED"


# Allowed status changes. Professional review needs a reviewer; issue/incomplete/expired can be set from any
# processing state; nothing goes back to UPLOADED.
TRANSITIONS: dict[str, set[str]] = {
    DocumentStatus.UPLOADED: {DocumentStatus.EXTRACTED, DocumentStatus.INCOMPLETE},
    DocumentStatus.EXTRACTED: {DocumentStatus.SOURCE_CHECKED, DocumentStatus.MATCHED, DocumentStatus.ISSUE_IDENTIFIED, DocumentStatus.INCOMPLETE, DocumentStatus.EXPIRED},
    DocumentStatus.SOURCE_CHECKED: {DocumentStatus.MATCHED, DocumentStatus.PROFESSIONALLY_REVIEWED, DocumentStatus.ISSUE_IDENTIFIED, DocumentStatus.EXPIRED},
    DocumentStatus.MATCHED: {DocumentStatus.PROFESSIONALLY_REVIEWED, DocumentStatus.ISSUE_IDENTIFIED, DocumentStatus.EXPIRED},
    DocumentStatus.PROFESSIONALLY_REVIEWED: {DocumentStatus.ISSUE_IDENTIFIED, DocumentStatus.EXPIRED},
    DocumentStatus.ISSUE_IDENTIFIED: {DocumentStatus.PROFESSIONALLY_REVIEWED},
    DocumentStatus.INCOMPLETE: {DocumentStatus.EXTRACTED},
    DocumentStatus.EXPIRED: set(),
}

# Core documents for an Indian resale apartment purchase (sample list; legal team to confirm per state).
CORE_DOCUMENTS = [
    ("Registered sale deed", "Shows how the seller acquired the property."),
    ("Approved floor plan", "Checks the layout against what was approved."),
    ("Completion / occupancy certificate", "Confirms the building was completed as approved."),
    ("Society NOC for transfer", "Usually needed before registration in a housing society."),
    ("Property tax receipt (current year)", "Shows tax is paid up to date."),
    ("Encumbrance certificate", "Your lawyer uses it to check for registered charges."),
]


class Document(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    property_id = models.CharField(max_length=40, db_index=True)
    type = models.CharField(max_length=120)
    status = models.CharField(max_length=32, choices=DocumentStatus.choices, default=DocumentStatus.UPLOADED)
    source = models.CharField(max_length=80)
    document_date = models.DateField(null=True, blank=True)
    related_event = models.CharField(max_length=120, blank=True, default="")
    extraction = models.CharField(max_length=20, default="Not started")
    note = models.TextField(blank=True, default="")
    object_key = models.CharField(max_length=300, blank=True, default="")
    reviewed_by = models.CharField(max_length=120, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]


class OutboxEvent(models.Model):
    """Transactional outbox (SSOT 50). Publishing to Kafka is not configured yet; rows wait here."""

    event_id = models.UUIDField(default=uuid.uuid4, unique=True)
    event_type = models.CharField(max_length=80)
    aggregate_id = models.CharField(max_length=80)
    payload = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    published_at = models.DateTimeField(null=True, blank=True)
