"""Vendors, quote requests, quotes and projects (packages/domain/src/vendors.ts). `body` is the record as the API returns
it to staff; the columns beside it are what is searched. Change the body with put(), which keeps the columns right."""
import uuid

from django.db import models


class Record(models.Model):
    id = models.CharField(max_length=20, primary_key=True)
    body = models.JSONField()

    class Meta:
        abstract = True
        ordering = ["id"]

    def follow(self) -> None:
        """Sets the columns from the body."""

    def put(self, body: dict) -> dict:
        self.body = body
        self.follow()
        self.save()
        return body

    @classmethod
    def add(cls, body: dict) -> dict:
        row = cls(id=body["id"], body=body)
        row.follow()
        row.save(force_insert=True)
        return body


class Vendor(Record):
    # The sign-in subject in the partners' own realm: one business per account.
    user_id = models.CharField(max_length=120, unique=True)
    # Checked, approved and not suspended. Whether a request fits is still decided by the rules.
    approved = models.BooleanField(default=False, db_index=True)
    version = models.IntegerField(default=0)

    def follow(self) -> None:
        b = self.body
        self.user_id = b["userId"]
        self.approved = bool(b["businessVerified"] and b["platformApproved"] and not b["suspended"])
        self.version += 1


class PartnerFile(Record):
    """A file a vendor sent: a paper for the checks, an invoice, or a photo of finished work."""

    vendor_id = models.CharField(max_length=20, db_index=True)
    stored = models.BooleanField(default=False)
    uploaded_at = models.CharField(max_length=30)
    # Never finished, so what had arrived was deleted (documents/cleanup.py).
    cleared_at = models.CharField(max_length=30, null=True, blank=True)

    def follow(self) -> None:
        b = self.body
        self.vendor_id, self.stored, self.uploaded_at, self.cleared_at = b["vendorId"], b["stored"], b["uploadedAt"], b.get("clearedAt")


class QuoteRequest(Record):
    customer_id = models.CharField(max_length=120, db_index=True)
    property_id = models.CharField(max_length=40, null=True, blank=True, db_index=True)
    # A request for parts of a design (Design Studio), which has its own copy of those parts.
    design_id = models.CharField(max_length=60, null=True, blank=True, db_index=True)

    def follow(self) -> None:
        b = self.body
        self.customer_id, self.property_id, self.design_id = b["customerId"], b["propertyId"], b.get("designId")


class Invitation(models.Model):
    """Which vendors a request went to."""

    request = models.ForeignKey(QuoteRequest, on_delete=models.CASCADE, related_name="invitations")
    vendor_id = models.CharField(max_length=20, db_index=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["request", "vendor_id"], name="one_invitation_each")]


class Quote(Record):
    request = models.ForeignKey(QuoteRequest, on_delete=models.CASCADE, related_name="quotes")
    vendor_id = models.CharField(max_length=20, db_index=True)
    status = models.CharField(max_length=20)

    def follow(self) -> None:
        self.request_id, self.vendor_id, self.status = self.body["requestId"], self.body["vendorId"], self.body["status"]


class Project(Record):
    # One request ends in one project at most, whatever happens at the same moment.
    request = models.OneToOneField(QuoteRequest, on_delete=models.CASCADE, related_name="project")
    vendor_id = models.CharField(max_length=20, db_index=True)
    customer_id = models.CharField(max_length=120, db_index=True)
    property_id = models.CharField(max_length=40, null=True, blank=True, db_index=True)
    status = models.CharField(max_length=30, db_index=True)

    def follow(self) -> None:
        b = self.body
        self.request_id, self.vendor_id, self.customer_id, self.property_id, self.status = b["requestId"], b["vendorId"], b["customerId"], b["propertyId"], b["status"]


class OutboxEvent(models.Model):
    """Written with the change, in this database; `python manage.py kafka` publishes it (SSOT 50)."""

    event_id = models.UUIDField(default=uuid.uuid4, unique=True)
    event_type = models.CharField(max_length=80)
    aggregate_id = models.CharField(max_length=80)
    payload = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    published_at = models.DateTimeField(null=True, blank=True)
