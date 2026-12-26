"""Privacy (SSOT 57, 59; DPDP Act 2023): the same API as the monolith's privacy module. Consent per purpose, the
customer's own data export, and account deletion carried out by staff (privacy.manage) once nothing is open.

The export and the deletion cover data held by other services: their parts come from /internal/privacy calls, one level
deep and in parallel (peers.py). The deletion is safe to run again after a partial failure: what was already erased
or anonymised no longer matches the customer, and the request stays RECEIVED until every step has succeeded.
"""
import logging
import uuid

from django.db import transaction
from django.http import JsonResponse
from partners import accounts as vendor_accounts
from partners import privacy as partners
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import accounts, internal_client, peers, views
from . import privacy_rules as rules
from .actor import Actor
from .audit import describe
from .models import ConsentRecord, DeletionRequest, Document, JobView, OutboxEvent, PropertyView, SupportCase
from .support_rules import customer_view
from .support_views import now, require, require_customer
from .views import Problem, handled, not_found, paged, parsed

log = logging.getLogger("document-service")

DESIGNS = ("designs", "designPhotos", "designImagesMade")


class ConsentBody(serializers.Serializer):
    purpose = serializers.ChoiceField(choices=list(rules.CONSENT_PURPOSES))
    granted = serializers.BooleanField()


class Text(serializers.CharField):
    """Only text: Django REST framework would also take a number."""

    def to_internal_value(self, data):
        if not isinstance(data, str):
            self.fail("invalid")
        return super().to_internal_value(data)


class DeletionBody(serializers.Serializer):
    reason = Text(max_length=1000, allow_blank=True, required=False, default="")


def policies() -> dict:
    """The current versions, from the platform settings (configuration lives in this service)."""
    from .settings_views import current_policies

    return current_policies()


def consents_of(customer_id: str) -> list[dict]:
    return [c.body for c in ConsentRecord.objects.filter(customer_id=customer_id).order_by("recorded")]


def record_consent(customer_id: str, purpose: str, granted: bool, source: str, at: str) -> dict:
    p = policies()
    record = {"id": str(uuid.uuid4()), "customerId": customer_id, "purpose": purpose, "granted": granted, "termsVersion": p["termsVersion"],
              "privacyNoticeVersion": p["privacyNoticeVersion"], "at": at, "source": source}
    ConsentRecord.objects.create(id=record["id"], customer_id=customer_id, body=record)
    # inspection-service keeps who has accepted the current terms (booking needs it).
    OutboxEvent.objects.create(event_type="ConsentRecorded", aggregate_id=record["id"], payload={
        "customerId": customer_id, "purpose": purpose, "granted": granted, "termsVersion": record["termsVersion"],
        "privacyNoticeVersion": record["privacyNoticeVersion"], "at": at})
    return record


def peer_error(e: Exception) -> Problem:
    log.warning("Privacy: %s", e)
    if isinstance(e, peers.NotConfigured):
        return Problem(503, "not-configured", "Privacy is not fully configured", "The addresses of the other services or their shared token are not set. See backend/microservices/README.md.")
    return Problem(502, "peer-error", "Another service did not answer", "One of the other services did not answer. Nothing was changed; try again.")


# ---------- customer ----------


@api_view(["GET"])
@handled
def my_privacy(request, actor: Actor):
    require_customer(actor)
    mine = consents_of(actor.id)
    requests = sorted((r.body for r in DeletionRequest.objects.filter(customer_id=actor.id)), key=lambda r: r["requestedAt"], reverse=True)
    p = policies()
    return Response({"policies": p, "purposes": rules.CONSENT_PURPOSES, "consents": rules.current_consents(mine, actor.id),
                     "needsAcceptance": rules.needs_acceptance(mine, actor.id, p), "deletionRequest": requests[0] if requests else None, **accounts.kept()})


@api_view(["POST"])
@handled
def my_consents(request, actor: Actor):
    require_customer(actor)
    body = parsed(ConsentBody, request.data)
    reason = rules.consent_change_problem(body["purpose"], body["granted"])
    if reason:
        raise Problem(422, "consent-required", "This consent cannot be withdrawn here", reason)
    with transaction.atomic():
        record = record_consent(actor.id, body["purpose"], body["granted"], "account", now())
    return describe(Response(record, status=201), f"Consent {'given' if body['granted'] else 'withdrawn'}: {body['purpose']}", "consent", record["id"],
                    after={k: record[k] for k in ("purpose", "granted", "termsVersion", "privacyNoticeVersion")})


@api_view(["POST"])
@handled
def my_data_export(request, actor: Actor):
    """Everything held about the signed-in customer, as JSON (DPDP right of access). Staff internal notes are left out."""
    require_customer(actor)
    try:
        parts = peers.gather("GET", actor.id)
    except (peers.NotConfigured, peers.PeerError) as e:
        raise peer_error(e) from e
    prop, insp = parts.get("property", {}), parts.get("inspection", {})
    property_ids = set(prop.get("propertyIds", []))
    stamp = now()
    body = {
        "exportedAt": stamp,
        "account": {"id": actor.id, "name": actor.name, "email": request.headers.get("X-Actor-Email") or None},
        "properties": prop.get("properties", []),
        **{part: prop.get(part, []) for part in ("passportEntries", "passportLinks", "passportCorrections", "purchaseFigures")},
        "bookings": insp.get("bookings", []),
        "payments": insp.get("payments", []),
        "reportCorrections": insp.get("reportCorrections", []),
        "devices": parts.get("notifications", {}).get("devices", []),
        "supportCases": [customer_view(c.body) for c in SupportCase.objects.filter(customer_id=actor.id)],
        "documents": [{"id": d.id, "propertyId": d.property_id, "type": d.type, "fileName": d.file_name, "status": d.status, "uploadedAt": d.uploaded_at.isoformat()}
                      for d in Document.objects.filter(property_id__in=property_ids).exclude(object_key="")],
        **partners.export(actor.id),
        "consents": consents_of(actor.id),
        "deletionRequests": [r.body for r in DeletionRequest.objects.filter(customer_id=actor.id)],
        **{part: parts.get("design", {}).get(part, []) for part in DESIGNS},
    }
    response = JsonResponse(body)
    response["Content-Disposition"] = f'attachment; filename="my-data-{stamp[:10]}.json"'
    return describe(response, "Personal data exported by the customer", "customer", actor.id)


def ask_for_deletion(request, actor: Actor, audience: str) -> Response:
    """The same for customers and vendors."""
    key = accounts.key_of(audience, actor.id)
    body = parsed(DeletionBody, request.data)
    reason = rules.deletion_request_problem([r.body for r in DeletionRequest.objects.filter(customer_id=key)], key)
    if reason:
        raise Problem(409, "conflict", "Not allowed in the current state", reason)
    req = accounts.new_request(key, audience, actor.name, body["reason"].strip())
    accounts.tell_asked(req, request.headers.get("X-Actor-Email") or None)
    return describe(Response(req, status=201), "Account deletion requested", "deletion-request", req["id"])


def take_back(actor: Actor, audience: str) -> Response:
    row = DeletionRequest.objects.filter(customer_id=accounts.key_of(audience, actor.id), status="RECEIVED").first()
    if row is None:
        raise not_found("Open deletion request")
    row.body = {**row.body, "status": "CANCELLED", "closedAt": now(), "closedBy": audience.title()}
    row.status = "CANCELLED"
    row.save()
    return describe(Response(row.body), f"Account deletion request cancelled by the {audience}", "deletion-request", row.id)


@api_view(["POST"])
@handled
def my_deletion_request(request, actor: Actor):
    require_customer(actor)
    return ask_for_deletion(request, actor, "customer")


@api_view(["POST"])
@handled
def my_deletion_cancel(request, actor: Actor):
    require_customer(actor)
    return take_back(actor, "customer")


# ---------- vendor ----------


def require_vendor(actor: Actor) -> None:
    if "vendor" not in actor.roles:
        raise Problem(403, "forbidden", "Not allowed for this role")


@api_view(["POST"])
@handled
def vendor_data_export(request, actor: Actor):
    """Everything held about the signed-in vendor, as JSON (DPDP right of access)."""
    require_vendor(actor)
    stamp = now()
    response = JsonResponse({
        "exportedAt": stamp,
        "account": {"id": actor.id, "name": actor.name, "email": request.headers.get("X-Actor-Email") or None},
        **vendor_accounts.export(actor.id),
        "deletionRequests": [r.body for r in DeletionRequest.objects.filter(customer_id=accounts.key_of("vendor", actor.id))],
    })
    response["Content-Disposition"] = f'attachment; filename="my-data-{stamp[:10]}.json"'
    return describe(response, "Personal data exported by the vendor", "vendor", actor.id)


@api_view(["GET"])
@handled
def vendor_privacy(request, actor: Actor):
    """What a deletion would do, and the vendor's latest request."""
    require_vendor(actor)
    key = accounts.key_of("vendor", actor.id)
    requests = sorted((r.body for r in DeletionRequest.objects.filter(customer_id=key)), key=lambda r: r["requestedAt"], reverse=True)
    plan = plan_of(key, "vendor")[0]
    return Response({"deletionRequest": requests[0] if requests else None, **{k: plan[k] for k in ("holds", "erase", "retain")}})


@api_view(["POST"])
@handled
def vendor_deletion_request(request, actor: Actor):
    require_vendor(actor)
    return ask_for_deletion(request, actor, "vendor")


@api_view(["POST"])
@handled
def vendor_deletion_cancel(request, actor: Actor):
    require_vendor(actor)
    return take_back(actor, "vendor")


# ---------- staff ----------


def plan_for(customer_id: str) -> tuple[dict, dict]:
    """The deletion plan (privacy.ts deletionPlan) from this service's data and the other services' parts."""
    try:
        parts = peers.gather("GET", customer_id)
    except (peers.NotConfigured, peers.PeerError) as e:
        raise peer_error(e) from e
    property_ids = set(parts.get("property", {}).get("propertyIds", []))
    plan = rules.deletion_plan({
        "customerId": customer_id,
        "jobs": parts.get("inspection", {}).get("jobs", []),
        "cases": [c.body for c in SupportCase.objects.filter(customer_id=customer_id)],
        "documents": [d.as_record() for d in Document.objects.filter(property_id__in=property_ids)],
        "propertyIds": sorted(property_ids),
        "consents": consents_of(customer_id),
        "passportEntries": len(parts.get("property", {}).get("passportEntries", [])),
        "devices": len(parts.get("notifications", {}).get("devices", [])),
        "purchaseFigures": len(parts.get("property", {}).get("purchaseFigures", [])),
        "passportLinks": len(parts.get("property", {}).get("passportLinks", [])),
        **partners.export(customer_id),
        "designs": parts.get("design", {}).get("deletion"),
    })
    return accounts.with_archive(plan, "customer"), parts


def plan_of(key: str, audience: str) -> tuple[dict, dict]:
    """The plan for a person's request, and what the other services hold (customers only)."""
    if audience == "vendor":
        return accounts.with_archive(vendor_accounts.plan(accounts.bare(key), accounts.today()), "vendor"), {}
    return plan_for(key)


@api_view(["GET"])
@handled
def requests_list(request, actor: Actor):
    require(actor, "privacy.manage")
    rows, more = paged(request, DeletionRequest.objects.all())
    return Response(sorted((r.body for r in rows), key=lambda r: r["requestedAt"], reverse=True), headers=more)


def load(request_id: str) -> DeletionRequest:
    row = DeletionRequest.objects.filter(id=request_id).first()
    if row is None:
        raise not_found(f"Deletion request {request_id}")
    return row


@api_view(["GET"])
@handled
def request_detail(request, actor: Actor, request_id: str):
    require(actor, "privacy.manage")
    row = load(request_id)
    return Response({"request": row.body, "plan": plan_of(row.customer_id, accounts.audience_of(row))[0] if row.status == "RECEIVED" else None})


def carry_out(row: DeletionRequest, by: str, archived: bool = False) -> dict:
    """Carries out the deletion across every service (see the module comment for retries). `archived`: account-service, which
    asks for this one, has put away what must be kept."""
    if row.status != "RECEIVED":
        raise Problem(409, "conflict", "Not allowed in the current state", f"This request is already {row.status.lower()}.")
    key, audience, request_id = row.customer_id, accounts.audience_of(row), row.id
    plan, parts = plan_of(key, audience)
    if plan["holds"]:
        raise Problem(409, "deletion-on-hold", "Deletion must wait", " ".join(plan["holds"]),
                      [{"field": "holds", "code": "open", "message": m} for m in plan["holds"]])
    if not archived:
        accounts.archive(row, parts)
    if audience == "vendor":
        vendor_accounts.erase(accounts.bare(key), views.get_storage(), now())
        with transaction.atomic():
            finish(row, "Deleted vendor", by, plan["counts"])
        return row.body
    customer_id, property_ids = key, set(parts.get("property", {}).get("propertyIds", []))
    pseudonym = rules.pseudonym(request_id)

    # 1. Documents first: they are found through the customer's properties, which the next step unlinks.
    storage = views.get_storage()
    for doc in Document.objects.filter(property_id__in=property_ids).exclude(object_key=""):
        storage.delete(doc.object_key)
        erased = rules.erase_document(doc.as_record())
        doc.file_name, doc.object_key, doc.stored, doc.sha256, doc.size_bytes = erased["fileName"], "", False, "", 0
        doc.uploaded_by, doc.notes, doc.ai_review = erased["uploadedBy"], [], None
        doc.save()
    # 2. The other services erase and unlink their own data and copies (idempotent).
    try:
        peers.gather("POST", customer_id, "/erase", {"requestId": request_id})
    except (peers.NotConfigured, peers.PeerError) as e:
        raise peer_error(e) from e
    # 3. What vendors keep: their quotes and invoices stay, without the customer (another database, safe to run again).
    partners.erase(customer_id, pseudonym)
    # 4. This service's records, then the request, in one transaction.
    with transaction.atomic():
        for case in SupportCase.objects.filter(customer_id=customer_id):
            case.body = rules.anonymise_case(case.body, request_id)
            case.customer_id = pseudonym
            case.save()
        for consent in ConsentRecord.objects.filter(customer_id=customer_id):
            consent.body = {**consent.body, "customerId": pseudonym}
            consent.customer_id = pseudonym
            consent.save()
        PropertyView.objects.filter(created_by=customer_id).update(created_by=pseudonym)
        JobView.objects.filter(customer_id=customer_id).update(customer_id=pseudonym)
        finish(row, rules.DELETED_NAME, by, plan["counts"])
    return row.body


def finish(row: DeletionRequest, name: str, by: str, counts: dict) -> None:
    row.body = {**row.body, "customerName": name, "status": "COMPLETED", "closedAt": now(), "closedBy": by, "outcome": counts}
    row.status = "COMPLETED"
    row.save()
    OutboxEvent.objects.create(event_type="CustomerDataDeleted", aggregate_id=row.id, payload={"requestId": row.id, **counts})


@api_view(["POST"])
@handled
def request_complete(request, actor: Actor, request_id: str):
    require(actor, "privacy.manage")
    row = load(request_id)
    carry_out(row, actor.name)
    accounts.finished(row)
    vendor = accounts.audience_of(row) == "vendor"
    response = Response({"request": row.body, "nextStep": accounts.next_step(row)})
    return describe(response, "Vendor data deleted" if vendor else "Customer data deleted", "deletion-request", request_id, after=row.body["outcome"])


@api_view(["POST"])
@handled
def sign_in_removed(request, actor: Actor, request_id: str):
    """Tries again to remove the sign-in; where Keycloak is not connected, records that a person removed it by hand."""
    require(actor, "privacy.manage")
    row = load(request_id)
    if row.status != "COMPLETED":
        raise Problem(409, "conflict", "Not allowed in the current state", "Carry out the deletion first.")
    if row.body.get("signInRemovedAt"):
        raise Problem(409, "conflict", "Not allowed in the current state", "The sign-in is already removed.")
    again = accounts.used_again(row)
    answer = internal_client.call("accounts", "POST", "/internal/sign-ins/remove", {"id": row.customer_id, "audience": accounts.audience_of(row), "again": again}, timeout=15)
    if answer["connected"] and again:
        raise Problem(409, "conflict", "Not allowed in the current state", "This sign-in was used for a new account after the deletion. Check it in Keycloak.")
    if answer["problem"]:
        raise Problem(502, "identity-provider", "The sign-in service did not remove it", answer["problem"])
    accounts.mark_removed(row, actor.name if answer["removed"] else f"{actor.name}, by hand")
    return describe(Response({"request": row.body, "nextStep": accounts.next_step(row)}), "Sign-in removed after a deletion", "deletion-request", request_id)
