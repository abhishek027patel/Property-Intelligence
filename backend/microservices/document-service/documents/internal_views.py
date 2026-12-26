"""What other services may ask here, under /internal. No gateway passes these on; INTERNAL_TOKEN is the second lock."""
import hmac
import os

from partners import accounts as vendor_accounts
from partners.models import Project, Quote, QuoteRequest, Vendor
from partners.rules import request_status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import accounts, privacy_views
from .models import CostItem, DeletionRequest, PropertyView
from .problems import problem
from .support_views import now
from .views import Problem


def internal_only(view):
    def wrapper(request, *args, **kwargs):
        expected = os.environ.get("INTERNAL_TOKEN", "")
        if not expected:
            return problem(503, "not-configured", "INTERNAL_TOKEN is not configured", request=request)
        if not hmac.compare_digest(expected.encode(), request.headers.get("X-Internal-Token", "").encode()):
            return problem(403, "forbidden", "Internal calls only", request=request)
        return view(request, *args, **kwargs)

    wrapper.__name__ = view.__name__
    return wrapper


@api_view(["GET"])
@internal_only
def cost_items(request):
    """The whole cost library, for the Design Studio's estimates: its rules choose the rate."""
    return Response({"items": [row.body for row in CostItem.objects.order_by("id")]})


@api_view(["GET"])
@internal_only
def open_quotes(request, design_id: str):
    """Whether makers are still quoting on a design: it cannot be deleted meanwhile."""
    at = now()
    return Response({"open": any(request_status(r.body, at) == "OPEN" for r in QuoteRequest.objects.filter(design_id=design_id))})


# ---------- account-service: unused accounts and deletions (documents/accounts.py) ----------


def answers(view):
    """A problem of ours as an answer that the other service can read."""
    def wrapper(request, *args, **kwargs):
        try:
            return view(request, *args, **kwargs)
        except Problem as p:
            return problem(p.status, p.code, p.title, p.detail, request=request)

    wrapper.__name__ = view.__name__
    return wrapper


@api_view(["GET"])
@internal_only
def account_owners(request):
    """Every customer who added a property."""
    return Response({"ids": sorted(set(PropertyView.objects.exclude(created_by__startswith="deleted:").exclude(created_by="").values_list("created_by", flat=True)))})


@api_view(["GET"])
@internal_only
def vendor_people(request):
    return Response({"people": vendor_accounts.people()})


@api_view(["POST"])
@internal_only
def vendor_dormant(request):
    vendor_accounts.set_dormant(str(request.data["userId"]), request.data.get("since"))
    return Response({"done": True})


@api_view(["POST"])
@internal_only
@answers
def account_holds(request):
    key, vendor = str(request.data["id"]), request.data["audience"] == "vendor"
    asked = any(r.body.get("source") != "INACTIVITY" for r in DeletionRequest.objects.filter(customer_id=key, status="RECEIVED"))
    held = vendor_accounts.holds(accounts.bare(key), accounts.today(), bool(request.data["deleting"])) if vendor else privacy_views.plan_for(key)[0]["holds"]
    return Response({"holds": [*(["This person asked for deletion; staff carry it out."] if asked else []), *held]})


@api_view(["POST"])
@internal_only
@answers
def deletion_prepare(request):
    """Makes the request for an account that nobody uses, and says what must be kept. Nothing is erased yet."""
    key, audience, seen = str(request.data["id"]), str(request.data["audience"]), str(request.data["lastSeenAt"])
    rows = list(DeletionRequest.objects.filter(customer_id=key))
    # Stopped just before the end last time: everything is erased, only the account does not say so yet.
    if any(r.status == "COMPLETED" and (r.body["closedAt"] or "") >= seen for r in rows):
        return Response({"done": True})
    row = next((r for r in rows if r.status == "RECEIVED"), None)
    if row is None:
        body = accounts.new_request(key, audience, str(request.data["name"]), f"Nobody has signed in since {seen[:10]}.", source="INACTIVITY")
        row = DeletionRequest.objects.get(id=body["id"])
    plan, parts = privacy_views.plan_of(key, audience)
    return Response({"done": False, "requestId": row.id, "holds": plan["holds"], "material": accounts.material(row, parts)})


@api_view(["POST"])
@internal_only
@answers
def deletion_carry_out(request):
    row = privacy_views.load(str(request.data["requestId"]))
    try:
        privacy_views.carry_out(row, "Automatic", archived=True)
    except Problem as p:
        if p.code != "deletion-on-hold":
            raise
        return Response({"holds": [e["message"] for e in p.errors]})
    return Response({"holds": []})


@api_view(["GET"])
@internal_only
def sign_ins_left(request):
    left = [r for r in DeletionRequest.objects.filter(status="COMPLETED") if not r.body.get("signInRemovedAt")]
    return Response({"left": [{"requestId": r.id, "id": r.customer_id, "audience": accounts.audience_of(r), "again": accounts.used_again(r), "closedAt": r.body["closedAt"]} for r in left]})


@api_view(["POST"])
@internal_only
@answers
def deletion_sign_in_removed(request):
    row = privacy_views.load(str(request.data["requestId"]))
    if not row.body.get("signInRemovedAt"):
        accounts.mark_removed(row, "Automatic")
    return Response({"done": True})


# ---------- notification-service: what a message about a quote needs, as it is now (QuoteSource in the monolith) ----------


def _person(vendor: Vendor | None) -> dict:
    b = vendor.body if vendor else {}
    return {"name": b.get("contactName", ""), "email": None if b.get("deletedAt") else b.get("email")}


@api_view(["POST"])
@internal_only
def message_lead(request):
    """Who was asked to quote, in the order they were invited. Nothing about the customer. 404 once it is closed."""
    r = QuoteRequest.objects.filter(id=str(request.data["id"])).first()
    if r is None or request_status(r.body, now()) != "OPEN":
        return Response(status=404)
    vendors = Vendor.objects.in_bulk(r.body["invitedVendorIds"])
    return Response({"category": r.body["category"], "city": r.body["city"], "vendors": [_person(vendors.get(v)) for v in r.body["invitedVendorIds"]]})


@api_view(["POST"])
@internal_only
def message_quote(request):
    q = Quote.objects.select_related("request").filter(id=str(request.data["id"]), status="SUBMITTED").first()
    if q is None:
        return Response(status=404)
    r = q.request.body
    return Response({"title": r["title"], "vendorName": q.body["vendorName"], "fromDesign": bool(r.get("designId")), "customerId": r["customerId"], "customerEmail": r.get("customerEmail")})


@api_view(["POST"])
@internal_only
def message_project(request):
    p = Project.objects.filter(id=str(request.data["id"])).first()
    return Response({"title": p.body["title"], "vendor": _person(Vendor.objects.filter(id=p.vendor_id).first())}) if p else Response(status=404)
