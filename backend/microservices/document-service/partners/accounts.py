"""Vendors' own accounts: not in use, and deleted (packages/domain/src/vendors.ts). The rest of a deletion is in
documents/privacy_views.py; `user_id` is the person's id in the partners' sign-in."""
from django.db import transaction

from . import rules
from .models import PartnerFile, Project, Quote, Vendor
from .router import PARTNERS


def vendor_of(user_id: str) -> Vendor | None:
    return Vendor.objects.filter(user_id=user_id).first()


def _credentials(vendor_id: str) -> list[PartnerFile]:
    return [f for f in PartnerFile.objects.filter(vendor_id=vendor_id, cleared_at=None) if f.body["purpose"] == "credential"]


def _work(vendor_id: str) -> tuple[list[dict], list[dict]]:
    return [p.body for p in Project.objects.filter(vendor_id=vendor_id)], [q.body for q in Quote.objects.filter(vendor_id=vendor_id)]


def holds(user_id: str, today: str, deleting: bool) -> list[str]:
    v = vendor_of(user_id)
    return rules.vendor_account_holds(*_work(v.id), today, deleting) if v else []


def plan(user_id: str, today: str) -> dict:
    v = vendor_of(user_id)
    projects, quotes = _work(v.id) if v else ([], [])
    return rules.vendor_deletion_plan(v.body if v else None, projects, quotes, len(_credentials(v.id)) if v else 0, today)


def material(user_id: str, request_id: str) -> dict | None:
    """What must be kept of the vendor for a while (ArchiveInput in accounts.ts)."""
    v = vendor_of(user_id)
    if v is None:
        return None
    b = v.body
    return {"requestId": request_id, "name": b["contactName"], "email": b["email"], "phone": b["phone"],
            "business": {"vendorId": v.id, "name": b["businessName"], "gstin": b["gstin"], "cities": b["cities"]}, "bookings": [], "properties": [], "payments": []}


def erase(user_id: str, storage, at: str) -> None:
    """Safe to run again. Invoices and completion photos belong to the customer's project and stay."""
    v = vendor_of(user_id)
    if v is None:
        return
    for f in _credentials(v.id):
        storage.delete(f.body["objectKey"])
        f.put({**f.body, "fileName": "Deleted file", "stored": False, "clearedAt": at})
    with transaction.atomic(using=PARTNERS):
        row = Vendor.objects.select_for_update().get(id=v.id)
        row.put(rules.erased_vendor(row.body, at))


def people() -> list[dict]:
    return [{"id": v.user_id, "name": v.body["contactName"], "email": v.body["email"], "off": bool(v.body.get("dormantSince"))} for v in Vendor.objects.all() if not v.body.get("deletedAt")]


def set_dormant(user_id: str, since: str | None) -> None:
    with transaction.atomic(using=PARTNERS):
        row = Vendor.objects.select_for_update().filter(user_id=user_id).first()
        if row and row.body.get("dormantSince") != since:
            row.put({**row.body, "dormantSince": since})


def export(user_id: str) -> dict:
    """What is held of the vendor. A customer's name and contact details in a project are not the vendor's own data and stay out."""
    v = vendor_of(user_id)
    projects, quotes = _work(v.id) if v else ([], [])
    files = [f.body for f in PartnerFile.objects.filter(vendor_id=v.id, stored=True)] if v else []
    return {
        "business": v.body if v else None,
        "quotes": quotes,
        "projects": [{k: x for k, x in p.items() if k not in ("customerId", "customerContact")} for p in projects],
        "files": [{k: f[k] for k in ("id", "purpose", "fileName", "uploadedAt")} for f in files],
    }
