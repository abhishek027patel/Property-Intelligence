"""Vendors, quotes and projects (SSOT 37, A.22): the same API as backend/monolith/src/modules/vendors/vendors-module.ts.
  /v1/partner/…        the vendor's own portal (partner realm, role vendor)
  /v1/properties/…, /v1/quote-requests/…, /v1/projects/…   the customer: ask for quotes, compare, accept, follow the work
  /v1/admin/…          staff: check and approve vendors, start requests for customers, settle disputes
Vendors never see whose home it is before a quote is accepted, nor the platform's estimate. The rules are in rules.py."""
import uuid
from datetime import UTC, datetime
from urllib.parse import quote as in_address

from django.db import IntegrityError, transaction
from django.http import StreamingHttpResponse
from documents import internal_client, views
from documents.actor import Actor
from documents.audit import describe
from documents.internal_client import Refused
from documents.models import CostItem, PropertyView, ReportFindings
from documents.support_views import now
from documents.uploads import accept_upload
from documents.views import Problem, handled, not_found, paged
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import bodies, rules
from .models import Invitation, OutboxEvent, PartnerFile, Project, Quote, QuoteRequest, Vendor
from .router import PARTNERS

Row = rules.Row


def today() -> str:
    return rules.day_in_india(rules.iso(datetime.now(UTC)))


def short_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8].upper()}"


def conflict(detail: str) -> Problem:
    return Problem(409, "conflict", "Not allowed in the current state", detail)


def invalid(code: str, title: str, problems: list[str]) -> Problem:
    return Problem(422, code, title, " ".join(problems), [{"field": "body", "code": "invalid", "message": m} for m in problems])


def need_role(actor: Actor, role: str) -> None:
    if role not in actor.roles:
        raise Problem(403, "forbidden", "Not allowed for this role")


def need(actor: Actor, *permissions: str) -> None:
    if not any(actor.can(p) for p in permissions):
        raise Problem(403, "forbidden", "Not allowed for this role", f"Needs {' or '.join(permissions)}.")


def tell(event_type: str, aggregate_id: str, payload: Row) -> None:
    OutboxEvent.objects.create(event_type=event_type, aggregate_id=aggregate_id, payload=payload)


def my_vendor(actor: Actor, lock: bool = False) -> Vendor:
    rows = Vendor.objects.select_for_update() if lock else Vendor.objects
    row = rows.filter(user_id=actor.id).first()
    if row is None:
        raise Problem(404, "vendor-not-registered", "Register your business first")
    return row


def with_states(vendor: Row) -> Row:
    done = Project.objects.filter(vendor_id=vendor["id"], status="COMPLETION_CONFIRMED").count()
    return {**vendor, "states": rules.vendor_states(vendor, done, today())}


def newest(rows) -> list[Row]:
    return sorted((r.body for r in rows), key=lambda b: b["createdAt"], reverse=True)


def stream(object_key: str, content_type: str, name: str) -> StreamingHttpResponse:
    chunks = views.get_storage().read(object_key)
    if chunks is None:
        raise not_found("File")
    response = StreamingHttpResponse(chunks, content_type=content_type)
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Disposition"] = f'inline; filename="{name}"'
    return response


# ---------- the vendor's portal: the business ----------


@api_view(["GET", "POST", "PUT"])
@handled
def partner_me(request, actor: Actor):
    need_role(actor, "vendor")
    if request.method == "GET":
        return Response(with_states(my_vendor(actor).body))
    return register(request, actor) if request.method == "POST" else change_profile(request, actor)


def profile_of(data) -> Row:
    body = bodies.read(bodies.PROFILE, data)
    problems = rules.vendor_profile_problems(body)
    if problems:
        raise invalid("invalid-vendor-profile", "The profile is not complete", problems)
    return body


def register(request, actor: Actor) -> Response:
    taken = "Your business is already registered."
    if Vendor.objects.filter(user_id=actor.id).exists():
        raise conflict(taken)
    body, at = profile_of(request.data), now()
    vendor = {**body, "id": short_id("V"), "userId": actor.id, "email": request.headers.get("X-Actor-Email") or None, "createdAt": at, "updatedAt": at,
              "documents": [], "businessVerified": None, "licences": [], "platformApproved": None, "suspended": None}
    try:
        with transaction.atomic(using=PARTNERS):
            Vendor.add(vendor)
            tell("VendorRegistered", vendor["id"], {"vendorId": vendor["id"], "categories": len(vendor["categories"])})
    except IntegrityError as e:  # sent twice at the same moment
        raise conflict(taken) from e
    return describe(Response(with_states(vendor), status=201), "Vendor registered", "vendor", vendor["id"])


def change_profile(request, actor: Actor) -> Response:
    with transaction.atomic(using=PARTNERS):
        row = my_vendor(actor, lock=True)
        body, before = profile_of(request.data), row.body
        # A new business name or GSTIN must be checked again before leads continue.
        other = body["businessName"] != before["businessName"] or body["gstin"] != before["gstin"]
        after = row.put({**before, **body, "updatedAt": now(), "businessVerified": None if other else before["businessVerified"]})
    return describe(Response(with_states(after)), "Vendor profile changed (business identity, check again)" if other else "Vendor profile changed", "vendor", row.id)


# ---------- the vendor's portal: files ----------


@api_view(["POST"])
@handled
def partner_upload(request, actor: Actor):
    need_role(actor, "vendor")
    vendor = my_vendor(actor)
    body = bodies.read(bodies.UPLOAD, request.data)
    file_id = short_id("PF")
    object_key = f"partners/{vendor.id}/{file_id}"
    slot = views.get_storage().create_upload_slot(object_key, body["contentType"], body["sizeBytes"])
    PartnerFile.add({"id": file_id, "vendorId": vendor.id, **body, "objectKey": object_key, "stored": False, "uploadedAt": now()})
    return Response({"fileId": file_id, "uploadUrl": slot.upload_url, "expiresAt": slot.expires_at.isoformat()}, status=201)


@api_view(["POST"])
@handled
def partner_upload_complete(request, actor: Actor, file_id: str):
    """The file must be there as declared, really be what its name says, and pass the virus check (documents/uploads.py)."""
    need_role(actor, "vendor")
    row = PartnerFile.objects.filter(id=file_id, vendor_id=my_vendor(actor).id).first()
    if row is None:
        raise not_found("File")
    f = row.body
    if not row.stored:
        file = accept_upload(views.get_storage(), f["objectKey"], f["contentType"], f["sizeBytes"], f["sha256"], scanner=views.get_scanner())
        if file is None:
            raise conflict("The file has not been uploaded yet.")
        with transaction.atomic(using=PARTNERS):
            row = PartnerFile.objects.select_for_update().get(id=file_id)
            if not row.stored:
                row.put({**row.body, "objectKey": file.object_key, "stored": True})
        file.done()
    return Response({"fileId": f["id"], "fileName": f["fileName"], "purpose": f["purpose"]})


@api_view(["POST"])
@handled
def partner_papers(request, actor: Actor):
    need_role(actor, "vendor")
    with transaction.atomic(using=PARTNERS):
        row = my_vendor(actor, lock=True)
        body = bodies.read(bodies.PAPER, request.data)
        file = PartnerFile.objects.filter(id=body["fileId"], vendor_id=row.id, stored=True).first()
        if file is None or file.body["purpose"] != "credential":
            raise Problem(422, "unknown-file", "Upload the document first")
        papers = row.body["documents"]
        if len(papers) >= 20:
            raise conflict("At most 20 documents.")
        paper = {"fileId": file.id, "kind": body["kind"], "fileName": file.body["fileName"], "uploadedAt": file.body["uploadedAt"]}
        after = row.put({**row.body, "documents": [*(d for d in papers if d["fileId"] != file.id), paper], "updatedAt": now()})
    return describe(Response(with_states(after)), f"Vendor document added: {body['kind']}", "vendor", row.id)


@api_view(["GET"])
@handled
def partner_file_content(request, actor: Actor, file_id: str):
    """A vendor's own file, a file on a project the customer can see, or any vendor file for staff."""
    row = PartnerFile.objects.filter(id=file_id, stored=True).first()
    if row is None:
        raise not_found("File")
    staff = actor.can("vendors.view")
    allowed = staff or ("vendor" in actor.roles and my_vendor(actor).id == row.vendor_id)
    if not allowed and "customer" in actor.roles:
        projects = [p.body for p in Project.objects.filter(customer_id=actor.id, vendor_id=row.vendor_id)]
        allowed = any(x["fileId"] == file_id for p in projects for x in [*p["completion"], *p["invoices"]])
    if not allowed:
        raise not_found("File")
    response = stream(row.body["objectKey"], row.body["contentType"], row.id)
    # Staff opening a vendor's paper: the gateway writes it down before anything is shown.
    return describe(response, f"Vendor file opened: {row.body['purpose']}", "vendor-file", row.id) if staff else response


# ---------- the vendor's portal: leads and quotes ----------


def lead_for(actor: Actor, request_id: str, what: str = "Lead", lock: bool = False) -> tuple[Vendor, QuoteRequest]:
    vendor = my_vendor(actor)
    rows = QuoteRequest.objects.select_for_update() if lock else QuoteRequest.objects
    row = rows.filter(id=request_id).first()
    if row is None or vendor.id not in row.body["invitedVendorIds"]:
        raise not_found(what)
    return vendor, row


@api_view(["GET"])
@handled
def partner_leads(request, actor: Actor):
    need_role(actor, "vendor")
    vendor, at = my_vendor(actor), now()
    latest: dict[str, Row] = {}
    for q in Quote.objects.filter(vendor_id=vendor.id):
        if q.request_id not in latest or latest[q.request_id]["version"] < q.body["version"]:
            latest[q.request_id] = q.body
    asked = newest(QuoteRequest.objects.filter(invitations__vendor_id=vendor.id))
    return Response([{**rules.lead_view(r), "status": rules.request_status(r, at), "myQuote": latest.get(r["id"])} for r in asked])


@api_view(["GET"])
@handled
def partner_lead(request, actor: Actor, request_id: str):
    need_role(actor, "vendor")
    vendor, row = lead_for(actor, request_id)
    mine = sorted((q.body for q in row.quotes.filter(vendor_id=vendor.id)), key=lambda q: q["version"], reverse=True)
    return Response({**rules.lead_view(row.body), "status": rules.request_status(row.body, now()), "myQuotes": mine})


@api_view(["GET"])
@handled
def partner_lead_photo(request, actor: Actor, request_id: str, evidence_id: str):
    need_role(actor, "vendor")
    vendor, row = lead_for(actor, request_id, "Photo")
    # From here on the id we stored, never the one in the address: it becomes part of a request to another service.
    photo_id = next((e["id"] for e in row.body["sharedEvidence"] if e["id"] == evidence_id), None)
    if photo_id is None:
        raise not_found("Photo")
    standing = rules.standing_problem(vendor.body, row.body["category"], today())
    if standing:
        raise Problem(403, "not-approved", "Photos are not available", standing)
    try:  # evidence-service says where the photo is; the file storage is the same one
        photo = internal_client.call("evidence", "GET", f"/internal/evidence/{in_address(photo_id, safe='')}/file", timeout=10)
    except Refused as e:
        if e.status == 404:
            raise not_found("Photo") from e
        raise
    return stream(photo["objectKey"], photo["contentType"], photo_id)


@api_view(["POST"])
@handled
def partner_send_quote(request, actor: Actor, request_id: str):
    need_role(actor, "vendor")
    with transaction.atomic(using=PARTNERS):  # the request is held, so a quote cannot slip in while the customer accepts another
        vendor, row = lead_for(actor, request_id, lock=True)
        at = now()
        refused = rules.can_quote_problem(row.body, vendor.body, at, today())
        if refused:
            raise conflict(refused)
        body = bodies.read(bodies.QUOTE, request.data)
        problems = rules.quote_problems(body, today())
        if problems:
            raise invalid("invalid-quote", "The quote is not complete", problems)
        earlier = list(row.quotes.filter(vendor_id=vendor.id))
        for q in earlier:  # a revised quote replaces the current one
            if q.status == "SUBMITTED":
                q.put({**q.body, "status": "WITHDRAWN", "decidedAt": at})
        version = max((q.body["version"] for q in earlier), default=0) + 1
        lines = [{**x, "description": x["description"].strip()} for x in body["lines"]]
        sent = Quote.add({**body, "lines": lines, "id": short_id("Q"), "requestId": row.id, "vendorId": vendor.id, "vendorName": vendor.body["businessName"], "version": version,
                          "totalInr": rules.quote_total(lines), "status": "SUBMITTED", "submittedAt": at, "decidedAt": None})
        tell("VendorQuoteReceived", sent["id"], {"requestId": row.id, "vendorId": vendor.id, "version": version})
    return describe(Response(sent, status=201), f"Quote sent (version {version})", "quote", sent["id"], after={"requestId": row.id, "totalInr": sent["totalInr"]})


@api_view(["POST"])
@handled
def partner_withdraw_quote(request, actor: Actor, quote_id: str):
    need_role(actor, "vendor")
    vendor = my_vendor(actor)
    found = Quote.objects.filter(id=quote_id, vendor_id=vendor.id).first()
    if found is None:
        raise not_found("Quote")
    with transaction.atomic(using=PARTNERS):
        QuoteRequest.objects.select_for_update().get(id=found.request_id)
        q = Quote.objects.get(id=quote_id)
        if q.status != "SUBMITTED":
            raise conflict("Only a current quote can be withdrawn.")
        after = q.put({**q.body, "status": "WITHDRAWN", "decidedAt": now()})
    return describe(Response(after), "Quote withdrawn", "quote", q.id)


# ---------- the customer: quote requests ----------


def customer_view(r: Row) -> Row:
    """A request with its quotes, cheapest first: the vendor's five states beside each price. Who else was asked stays private."""
    quotes = sorted((q.body for q in Quote.objects.filter(request_id=r["id"]).exclude(status="WITHDRAWN")), key=lambda q: q["totalInr"])
    vendors = {v.id: with_states(v.body) for v in Vendor.objects.filter(id__in={q["vendorId"] for q in quotes})}
    return {
        **{k: x for k, x in r.items() if k != "invitedVendorIds"}, "status": rules.request_status(r, now()), "invitedCount": len(r["invitedVendorIds"]), "disclosure": rules.QUOTE_DISCLOSURE,
        "quotes": [{**q, "againstEstimate": rules.against_estimate(q["totalInr"], r["estimate"]), "vendorStates": vendors.get(q["vendorId"], {}).get("states"),
                    "vendorCategories": vendors.get(q["vendorId"], {}).get("categories", [])} for q in quotes],
    }


def ask_vendors(asked: Row) -> None:
    QuoteRequest.add(asked)
    Invitation.objects.bulk_create(Invitation(request_id=asked["id"], vendor_id=v) for v in asked["invitedVendorIds"])


def create_request(prop: PropertyView, data, started_by: str, email: str | None = None) -> Response:
    """Asks up to five vendors who can do the work, in an order that favours nobody."""
    body = bodies.read(bodies.REQUEST, data)
    finding = None
    if body["findingId"]:
        report = ReportFindings.objects.filter(property_id=prop.id).first()
        finding = next((f for f in report.findings if f["id"] == body["findingId"]), None) if report else None
        if finding is None:
            raise not_found(f"Finding {body['findingId']}")
    photos = finding["evidence"] if finding else []
    wanted = list(dict.fromkeys(body["sharedEvidenceIds"]))
    problems = rules.quote_request_problems({**body, "sharedEvidenceIds": wanted}, [e["id"] for e in photos])
    if problems:
        raise invalid("invalid-quote-request", "The request is not complete", problems)
    request_id, at, category = short_id("QR"), now(), body["category"]
    invited = rules.match_vendors([v.body for v in Vendor.objects.filter(approved=True)], request_id, category, prop.location, today())
    if not invited:
        raise Problem(422, "no-vendors", "No approved vendors yet",
                      f"No approved {category.lower()} vendors work in {prop.location} yet. Your platform estimate still applies; we will add vendors there.")
    asked = {
        "id": request_id, "propertyId": prop.id, "customerId": prop.created_by,
        "customerEmail": email, "startedBy": started_by, "findingId": body["findingId"], "category": category, "city": prop.location,
        "propertyType": prop.type, "title": body["title"].strip(), "scope": body["scope"].strip(), "sharedEvidence": [{"id": e["id"], "label": e["caption"]} for e in photos if e["id"] in wanted],
        "estimate": finding.get("estimate") if finding else None, "estimateBasis": finding.get("estimateBasis") if finding else None, "consentAt": at,
        "invitedVendorIds": [v["id"] for v in invited], "status": "OPEN", "createdAt": at, "expiresAt": rules.add_days(at, rules.LEAD_DAYS), "acceptedQuoteId": None, "closedReason": None,
    }
    with transaction.atomic(using=PARTNERS):
        ask_vendors(asked)
        tell("QuoteRequested", request_id, {"requestId": request_id, "propertyId": prop.id, "category": category, "invited": len(invited), "startedBy": started_by})
    return describe(Response(customer_view(asked), status=201), f"Quote request started ({started_by})", "quote-request", request_id,
                    after={"propertyId": prop.id, "category": category, "invited": len(invited)})


@api_view(["GET", "POST"])
@handled
def customer_quote_requests(request, actor: Actor, property_id: str):
    need_role(actor, "customer")
    prop = PropertyView.objects.filter(id=property_id, created_by=actor.id).first()
    if prop is None:
        raise not_found(f"Property {property_id}")
    if request.method == "POST":
        return create_request(prop, request.data, "customer", request.headers.get("X-Actor-Email") or None)
    return Response([customer_view(r) for r in newest(QuoteRequest.objects.filter(property_id=prop.id))])


def design_service(path: str, body: Row) -> Row:
    """Which design is asked about is in the body, never in the address."""
    return internal_client.call("design", "POST", path, body, timeout=20, theirs=True)


@api_view(["GET", "POST"])
@handled
def customer_design_requests(request, actor: Actor, design_id: str):
    """Quotes for parts of a design. design-service has the design and its rules, and answers with what makers may see."""
    need_role(actor, "customer")
    if request.method == "POST":
        # The rates and the properties go with the question, so design-service need not ask us back.
        rates = [c.body for c in CostItem.objects.all() if c.body["active"] and c.body.get("design")]
        homes = [{"id": p.id, "type": p.type, "location": p.location} for p in PropertyView.objects.filter(created_by=actor.id)]
        return create_design_request(actor, design_id, design_service("/internal/quote-ask", {
            "ownerId": actor.id, "designId": design_id, "request": request.data, "rates": rates, "properties": homes}), request.headers.get("X-Actor-Email") or None)
    design_service("/internal/design-owner", {"ownerId": actor.id, "designId": design_id})
    requests = newest(QuoteRequest.objects.filter(design_id=design_id, customer_id=actor.id))
    projects = Project.objects.filter(customer_id=actor.id, request_id__in=[r["id"] for r in requests]).order_by("id")
    response = Response({"requests": [customer_view(r) for r in requests], "projects": [p.body for p in projects]})
    response["Cache-Control"] = "private, no-store"
    return response


def create_design_request(actor: Actor, design_id: str, ask: Row, email: str | None) -> Response:
    category, city, at, request_id = ask["category"], ask["city"], now(), short_id("QR")
    mine = QuoteRequest.objects.filter(design_id=design_id, customer_id=actor.id)
    if any(r.body["category"] == category and rules.request_status(r.body, at) == "OPEN" for r in mine):
        raise conflict(f"You already have an open {category.lower()} request for this design. Close it to ask again.")
    invited = rules.match_vendors([v.body for v in Vendor.objects.filter(approved=True)], request_id, category, city, today())
    if not invited:
        raise Problem(422, "no-vendors", "No approved makers yet", f"No approved {category.lower()} makers work in {city} yet. You can download the parts list and share it yourself.")
    asked = {**ask, "id": request_id, "customerId": actor.id, "customerEmail": email, "startedBy": "customer", "findingId": None, "sharedEvidence": [], "consentAt": at, "invitedVendorIds": [v["id"] for v in invited],
             "status": "OPEN", "createdAt": at, "expiresAt": rules.add_days(at, rules.LEAD_DAYS), "acceptedQuoteId": None, "closedReason": None}
    version = ask["design"]["version"]
    with transaction.atomic(using=PARTNERS):
        ask_vendors(asked)
        tell("QuoteRequested", request_id, {"requestId": request_id, "propertyId": ask["propertyId"], "category": category, "invited": len(invited), "startedBy": "customer"})
        tell("DesignApprovedForQuote", design_id, {"designId": design_id, "version": version, "requestId": request_id})
    return describe(Response(customer_view(asked), status=201), "Quote request started from a design; the owner agreed to share the parts", "quote-request", request_id,
                    after={"designId": design_id, "version": version, "category": category, "parts": len(ask["design"]["parts"]), "invited": len(invited)})


def own_request(actor: Actor, request_id: str) -> QuoteRequest:
    row = QuoteRequest.objects.select_for_update().filter(id=request_id, customer_id=actor.id).first()
    if row is None:
        raise not_found("Quote request")
    return row


@api_view(["POST"])
@handled
def customer_accept_quote(request, actor: Actor, request_id: str):
    """The chosen vendor, and only that one, now gets the customer's name and the contact given when booking."""
    need_role(actor, "customer")
    seen = QuoteRequest.objects.filter(id=request_id, customer_id=actor.id).first()
    if seen is None:
        raise not_found("Quote request")
    body = bodies.read(bodies.ACCEPT, request.data)
    # Asked before anything is held: another service may take a moment.
    booking = {}
    if seen.property_id:
        booking = internal_client.call("inspection", "GET", f"/internal/customers/{in_address(seen.customer_id, safe='')}/properties/{in_address(seen.property_id, safe='')}/contact", timeout=10)
    with transaction.atomic(using=PARTNERS):
        row, at = own_request(actor, request_id), now()
        chosen = Quote.objects.filter(id=body["quoteId"]).first()
        if chosen is None:
            raise not_found("Quote")
        r, q = row.body, chosen.body
        vendor = Vendor.objects.filter(id=q["vendorId"]).first()
        problem = rules.accept_problem(r, q, vendor.body if vendor else None, at, today())
        if problem:
            raise conflict(problem)
        contact = {"name": actor.name or actor.id, "phone": body["phone"] or booking.get("phone"), "email": request.headers.get("X-Actor-Email") or booking.get("email"), "sharedAt": at}
        if r.get("designId") and not contact["phone"] and not contact["email"]:
            raise Problem(422, "contact-needed", "Add a phone number", "The maker needs a way to reach you. Add your mobile number.",
                          [{"field": "phone", "code": "required", "message": "Add your mobile number."}])
        project = Project.add({
            "id": short_id("PRJ"), "requestId": r["id"], "quoteId": q["id"], "vendorId": q["vendorId"], "vendorName": q["vendorName"], "customerId": actor.id, "propertyId": r["propertyId"],
            "title": r["title"], "category": r["category"], "contractInr": q["totalInr"], "gstIncluded": q["gstIncluded"], "warrantyMonths": q["warrantyMonths"], "warrantyTerms": q["warrantyTerms"], "status": "AGREED",
            "milestones": [], "invoices": [], "completion": [], "completionNote": "", "customerContact": contact, "warranty": None, "disputeReason": None, "passportEntryId": None, "createdAt": at,
            "history": [{"at": at, "by": "customer", "action": f"Quote version {q['version']} accepted; contact shared with the vendor"}],
        })
        row.put({**r, "status": "ACCEPTED", "acceptedQuoteId": q["id"]})
        for other in row.quotes.filter(status="SUBMITTED"):
            other.put({**other.body, "status": "ACCEPTED" if other.id == chosen.id else "DECLINED", "decidedAt": at})
        tell("VendorQuoteAccepted", project["id"], {"projectId": project["id"], "propertyId": project["propertyId"], "requestId": r["id"], "quoteId": q["id"], "vendorId": q["vendorId"]})
    return describe(Response(project, status=201), "Quote accepted; contact shared with the vendor", "quote-request", row.id, after={"quoteId": q["id"], "projectId": project["id"]})


@api_view(["POST"])
@handled
def customer_close_request(request, actor: Actor, request_id: str):
    need_role(actor, "customer")
    with transaction.atomic(using=PARTNERS):
        row, at = own_request(actor, request_id), now()
        if rules.request_status(row.body, at) != "OPEN":
            raise conflict("This request is no longer open.")
        reason = bodies.read(bodies.CLOSE, request.data)["reason"]
        closed = row.put({**row.body, "status": "CLOSED", "closedReason": reason or "Closed by the customer"})
        for q in row.quotes.filter(status="SUBMITTED"):
            q.put({**q.body, "status": "DECLINED", "decidedAt": at})
    return describe(Response(customer_view(closed)), "Quote request closed by the customer", "quote-request", row.id)


# ---------- projects ----------


def project_for(actor: Actor, project_id: str, lock: bool = False) -> tuple[Project, str]:
    """The project and who is asking: its vendor, its customer, or staff. Anyone else gets 404."""
    row = (Project.objects.select_for_update() if lock else Project.objects).filter(id=project_id).first()
    if row is not None:
        if "vendor" in actor.roles:
            if my_vendor(actor).id == row.vendor_id:
                return row, "vendor"
        elif "customer" in actor.roles:
            if row.customer_id == actor.id:
                return row, "customer"
        elif actor.can("vendors.view") or actor.can("vendor_projects.resolve"):
            return row, "staff"
    raise not_found(f"Project {project_id}")


def for_vendor(p: Row) -> Row:
    return {k: x for k, x in p.items() if k != "customerId"}


def act(request, actor: Actor, project_id: str) -> tuple[Row, Row, Row]:
    """One step of a project, by whoever may take it. Returns the action and the project before and after."""
    action = bodies.read(bodies.ACTION, request.data)
    with transaction.atomic(using=PARTNERS):
        row, who = project_for(actor, project_id, lock=True)
        before, at = row.body, now()
        if who == "staff":
            need(actor, "vendor_projects.resolve")
        file_id = action["fileId"] if action["type"] in ("ADD_COMPLETION_FILE", "ADD_INVOICE") else None
        if (file_id or action["type"] == "ADD_COMPLETION_FILE") and not PartnerFile.objects.filter(id=file_id, vendor_id=row.vendor_id, stored=True).exists():
            raise Problem(422, "unknown-file", "Upload the file first")
        problem = rules.project_action_problem(before, action, who, today())
        if problem:
            raise Problem(409, "project-action-refused", "That cannot be done now", problem)
        after = rules.apply_project_action(before, action, actor.name or actor.id if who == "staff" else who, at, lambda: short_id("PI"))
        if after["status"] == "COMPLETION_CONFIRMED" and before["status"] != "COMPLETION_CONFIRMED" and after["propertyId"]:
            # The work joins the property's Passport (property-service keeps it), as the owner's report with the vendor named.
            event, entry_id = rules.project_to_passport_event(after), f"PE-{row.id}"
            after = {**after, "passportEntryId": entry_id}
            tell("VendorWorkConfirmed", row.id, {"projectId": row.id, "propertyId": after["propertyId"], "ownerId": after["customerId"], "entryId": entry_id, "date": event["date"],
                                                 "kind": event["kind"], "title": after["title"], "provider": after["vendorName"], "actualCost": event["actualCost"], "warranty": event["warranty"], "createdAt": at})
        elif action["type"] == "MARK_INVOICE_PAID" and after["passportEntryId"]:
            # Paid after the work was confirmed: the Passport's cost grows with it.
            tell("VendorWorkPaid", row.id, {"projectId": row.id, "propertyId": after["propertyId"], "entryId": after["passportEntryId"], "actualCost": rules.project_to_passport_event(after)["actualCost"]})
        row.put(after)
        tell("VendorProjectUpdated", row.id, {"projectId": row.id, "action": action["type"], "status": after["status"]})
    return action, before, after


def acted(response_of, action: Row, before: Row, after: Row) -> Response:
    return describe(Response(response_of(after)), f"Vendor project: {action['type'].lower().replace('_', ' ')}", "vendor-project", after["id"], {"status": before["status"]}, {"status": after["status"]})


@api_view(["GET"])
@handled
def partner_projects(request, actor: Actor):
    need_role(actor, "vendor")
    return Response([for_vendor(p) for p in newest(Project.objects.filter(vendor_id=my_vendor(actor).id))])


@api_view(["GET"])
@handled
def partner_project(request, actor: Actor, project_id: str):
    need_role(actor, "vendor")
    return Response(for_vendor(project_for(actor, project_id)[0].body))


@api_view(["POST"])
@handled
def partner_project_action(request, actor: Actor, project_id: str):
    need_role(actor, "vendor")
    return acted(for_vendor, *act(request, actor, project_id))


@api_view(["GET"])
@handled
def customer_projects(request, actor: Actor):
    need_role(actor, "customer")
    return Response(newest(Project.objects.filter(customer_id=actor.id)))


@api_view(["GET"])
@handled
def customer_project(request, actor: Actor, project_id: str):
    need_role(actor, "customer")
    return Response(project_for(actor, project_id)[0].body)


@api_view(["POST"])
@handled
def customer_project_action(request, actor: Actor, project_id: str):
    need_role(actor, "customer")
    return acted(dict, *act(request, actor, project_id))


# ---------- staff ----------


@api_view(["GET"])
@handled
def staff_vendors(request, actor: Actor):
    need(actor, "vendors.view")
    rows, more = paged(request, Vendor.objects.all())
    return Response([with_states(v.body) for v in rows], headers=more)


def vendor_named(vendor_id: str, lock: bool = False) -> Vendor:
    row = (Vendor.objects.select_for_update() if lock else Vendor.objects).filter(id=vendor_id).first()
    if row is None:
        raise not_found("Vendor")
    return row


@api_view(["GET"])
@handled
def staff_vendor(request, actor: Actor, vendor_id: str):
    need(actor, "vendors.view")
    vendor = vendor_named(vendor_id)
    projects = [{k: p.body[k] for k in ("id", "title", "status", "contractInr", "createdAt")} for p in Project.objects.filter(vendor_id=vendor_id)]
    return Response({**with_states(vendor.body), "version": vendor.version, "projects": projects})


@api_view(["POST"])
@handled
def staff_vendor_decision(request, actor: Actor, vendor_id: str):
    need(actor, "vendors.verify")
    with transaction.atomic(using=PARTNERS):
        row = vendor_named(vendor_id, lock=True)
        decision = bodies.read(bodies.DECISION, request.data)
        problem = rules.vendor_decision_problem(row.body, decision, today())
        if problem:
            raise Problem(422, "vendor-decision-refused", "That cannot be recorded", problem)
        after = row.put(rules.apply_vendor_decision(row.body, decision, actor.name or actor.id, now()))
        tell("VendorChecked", row.id, {"vendorId": row.id, "decision": decision["type"]})
    return describe(Response(with_states(after)), f"Vendor {decision['type'].lower().replace('_', ' ')}", "vendor", row.id, after=decision)


@api_view(["GET"])
@handled
def staff_quote_requests(request, actor: Actor):
    need(actor, "quotes.manage")
    (rows, more), at = paged(request, QuoteRequest.objects.all()), now()
    return Response([{**r.body, "status": rules.request_status(r.body, at)} for r in rows], headers=more)


@api_view(["POST"])
@handled
def staff_start_request(request, actor: Actor, property_id: str):
    """For a customer who asked by phone or chat; staff record the customer's consent."""
    need(actor, "quotes.manage")
    prop = PropertyView.objects.filter(id=property_id).first()
    if prop is None:
        raise not_found("Property")
    return create_request(prop, request.data, "staff")


@api_view(["GET"])
@handled
def staff_projects(request, actor: Actor):
    need(actor, "vendors.view", "vendor_projects.resolve")
    status = request.query_params.get("status")
    rows, more = paged(request, Project.objects.filter(status=status) if status else Project.objects.all())
    return Response([p.body for p in rows], headers=more)


@api_view(["POST"])
@handled
def staff_project_action(request, actor: Actor, project_id: str):
    need(actor, "vendor_projects.resolve")
    return acted(dict, *act(request, actor, project_id))
