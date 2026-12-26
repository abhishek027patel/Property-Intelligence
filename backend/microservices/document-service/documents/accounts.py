"""The accounts behind deletion requests: what account-service (TypeScript, packages/domain/src/accounts.ts) keeps, does and
asks. It has the locked archive, the messages and the way to Keycloak; the requests stay here.

A request's customer_id is the person's id in their sign-in service, with the prefix "vendor:" for a vendor.
"""
import logging
import os
import uuid

from django.db import transaction
from partners import accounts as vendor_accounts
from partners import rules as partner_rules

from . import internal_client
from .internal_client import Refused
from .models import DeletionRequest, OutboxEvent, PropertyView
from .support_views import now

log = logging.getLogger("document-service")
VENDOR = "vendor:"


def key_of(audience: str, user_id: str) -> str:
    return f"{VENDOR}{user_id}" if audience == "vendor" else user_id


def bare(key: str) -> str:
    return key.removeprefix(VENDOR)


def audience_of(row: DeletionRequest) -> str:
    return row.body.get("audience", "customer")


def today() -> str:
    return partner_rules.day_in_india(now())


def periods() -> dict | None:
    """The same settings as account-service. None while unused accounts and the archive are switched off."""
    if os.environ.get("ACCOUNT_LIFECYCLE_ENABLED") != "true":
        return None
    return {"archiveDays": int(os.environ.get("ACCOUNT_ARCHIVE_DAYS") or 365), "billingYears": int(os.environ.get("ACCOUNT_BILLING_YEARS") or 8)}


def kept() -> dict:
    p = periods()
    return {"kept": p} if p else {}


def with_archive(plan: dict, audience: str) -> dict:
    p = periods()
    if p is None or (audience == "vendor" and not plan["erase"]):
        return plan
    line = {"what": "Name, contact details, business name and GSTIN", "why": f"Moved to the locked archive for {p['archiveDays']} days. Then erased by itself."} if audience == "vendor" else {
        "what": "Name, contact details and address",
        "why": f"Moved to the locked archive for {p['archiveDays']} days; with a payment, name and contact details for {p['billingYears']} financial years. Then erased by itself."}
    return {**plan, "retain": [line, *plan["retain"]]}


def new_request(key: str, audience: str, name: str, reason: str, **more: str) -> dict:
    body = {"id": f"DEL-{uuid.uuid4().hex[:8].upper()}", "customerId": key, "customerName": name, "reason": reason, "status": "RECEIVED", "requestedAt": now(),
            "closedAt": None, "closedBy": None, "outcome": None, **({"audience": audience} if audience == "vendor" else {}), **more}
    with transaction.atomic():
        DeletionRequest.objects.create(id=body["id"], customer_id=key, status="RECEIVED", body=body)
        OutboxEvent.objects.create(event_type="DeletionRequested", aggregate_id=body["id"], payload={"requestId": body["id"]})
    return body


def material(row: DeletionRequest, parts: dict) -> dict | None:
    """What must be kept of the person for a while (ArchiveInput in accounts.ts)."""
    if audience_of(row) == "vendor":
        return vendor_accounts.material(bare(row.customer_id), row.id)
    held = parts.get("inspection", {})
    return {
        "requestId": row.id, "name": row.body["customerName"], "email": None,
        "bookings": [{"jobId": b["id"], "name": b["name"], "email": b.get("email"), "phone": b.get("phone"), "accessContact": b.get("accessContact") or ""} for b in held.get("bookings", [])],
        "payments": [{k: p[k] for k in ("jobId", "kind", "amountInr", "recordedAt")} for p in held.get("payments", [])],
        "properties": [{"id": p["id"], "address": p.get("source") or ""} for p in parts.get("property", {}).get("properties", [])],
    }


def archive(row: DeletionRequest, parts: dict) -> None:
    """Before anything is erased. Fails when account-service is away: then nothing is erased."""
    kept_material = material(row, parts) if periods() else None
    if kept_material:
        internal_client.call("accounts", "POST", "/internal/archive", {"id": row.customer_id, "material": kept_material}, timeout=15)


def tell_asked(req: dict, email: str | None) -> None:
    """The request counts, not the message about it."""
    if periods() is None:
        return
    try:
        internal_client.call("accounts", "POST", "/internal/accounts/asked",
                             {"id": req["customerId"], "audience": req.get("audience", "customer"), "name": req["customerName"], "email": email}, timeout=10)
    except Refused as e:
        log.warning("The message about a deletion request was not queued: %s", e.code)


def finished(row: DeletionRequest) -> None:
    """The deletion is done either way; account-service asks for what is left (sign_ins_left) every few hours."""
    try:
        answer = internal_client.call("accounts", "POST", "/internal/deletions/finished", {"id": row.customer_id, "audience": audience_of(row), "again": used_again(row)}, timeout=15)
    except Refused as e:
        log.warning("account-service was not told of a deletion: %s", e.code)
        return
    if answer["removed"]:
        mark_removed(row, "Automatic")


def mark_removed(row: DeletionRequest, by: str) -> None:
    row.body = {**row.body, "signInRemovedAt": now(), "signInRemovedBy": by}
    row.save()


def used_again(row: DeletionRequest) -> bool:
    """A sign-in that is used again after the deletion belongs to a new account: a person has to look at it."""
    if audience_of(row) == "vendor":
        return vendor_accounts.vendor_of(bare(row.customer_id)) is not None
    return PropertyView.objects.filter(created_by=row.customer_id).exists()


def next_step(row: DeletionRequest) -> str:
    if row.body.get("signInRemovedAt"):
        return "Nothing. The sign-in account is removed too."
    realm = "pi-partners" if audience_of(row) == "vendor" else "pi-customers"
    return f"Delete the sign-in account in Keycloak (realm {realm}, user id {bare(row.customer_id)})."
