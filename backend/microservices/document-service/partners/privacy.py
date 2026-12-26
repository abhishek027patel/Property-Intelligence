"""The partners' part of a customer's data export and account deletion (documents/privacy_views.py)."""
from django.db import transaction

from .models import Project, QuoteRequest
from .router import PARTNERS


def export(customer_id: str) -> dict:
    """Which vendors were asked stays out: the customer never saw it."""
    return {
        "quoteRequests": [{k: v for k, v in r.body.items() if k != "invitedVendorIds"} for r in QuoteRequest.objects.filter(customer_id=customer_id)],
        "vendorProjects": [p.body for p in Project.objects.filter(customer_id=customer_id)],
    }


def erase(customer_id: str, pseudonym: str) -> None:
    """The vendors keep their quotes, invoices and completion record; the customer's name and contact go. Safe to run again."""
    with transaction.atomic(using=PARTNERS):
        for row in QuoteRequest.objects.select_for_update().filter(customer_id=customer_id):
            design = row.body.get("design")
            rooms = {"design": {**design, "parts": [{**p, "rooms": []} for p in design["parts"]]}} if design else {}
            row.put({**row.body, "customerId": pseudonym, "customerEmail": None, **rooms})
        for row in Project.objects.select_for_update().filter(customer_id=customer_id):
            contact = {"name": "Deleted customer", "phone": None, "email": None, "sharedAt": row.body["customerContact"]["sharedAt"]}
            row.put({**row.body, "customerId": pseudonym, "customerContact": contact})
