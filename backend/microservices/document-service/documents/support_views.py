"""Support and disputes (SSOT 90, 140.4): the same API as the monolith's support module. Customers see only their own
cases, without internal notes; staff with support.handle see all; disputes.resolve moves disputes and decides them."""
import secrets
from datetime import UTC, datetime

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import support_rules as rules
from .actor import Actor
from .audit import describe
from .events import case_changed
from .models import JobView, OutboxEvent, SupportCase
from .views import Problem, handled, not_found, parsed


def now() -> str:
    """ISO time like JavaScript's toISOString (cases sort by it)."""
    t = datetime.now(UTC)
    return t.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t.microsecond // 1000:03d}Z"


class CreateBody(serializers.Serializer):
    kind = serializers.ChoiceField(choices=rules.KINDS)
    subject = serializers.CharField(max_length=140, allow_blank=True, trim_whitespace=False)
    text = serializers.CharField(max_length=4000, allow_blank=True, trim_whitespace=False)
    jobId = serializers.CharField(max_length=40, allow_null=True, required=False, default=None)


class MessageBody(serializers.Serializer):
    text = serializers.CharField(max_length=4000, allow_blank=True, trim_whitespace=False)
    internal = serializers.BooleanField(required=False, default=False)


class StatusBody(serializers.Serializer):
    status = serializers.ChoiceField(choices=rules.STATUSES)


class StageBody(serializers.Serializer):
    stage = serializers.ChoiceField(choices=rules.STAGE_ORDER[1:])


class OutcomeBody(serializers.Serializer):
    kind = serializers.ChoiceField(choices=rules.OUTCOMES)
    note = serializers.CharField(max_length=2000, allow_blank=True, trim_whitespace=False)


def unwrap(result: dict) -> dict:
    if not result["ok"]:
        raise Problem(409, "conflict", "Not allowed for this case", result["reason"])
    return result["value"]


def require(actor: Actor, permission: str) -> None:
    if not actor.can(permission):
        raise Problem(403, "forbidden", "Not allowed for this role", f"Needs {permission}.")


def require_customer(actor: Actor) -> None:
    if "customer" not in actor.roles:
        raise Problem(403, "forbidden", "Not allowed for this role", "Customers only.")


def load(case_id: str) -> SupportCase:
    row = SupportCase.objects.filter(id=case_id).first()
    if row is None:
        raise not_found(f"Case {case_id}")
    return row


def save(row: SupportCase, case: dict) -> dict:
    row.body, row.status, row.updated_at = case, case["status"], case["updatedAt"]
    row.save()
    case_changed(case)
    return case


def audited(response: Response, action: str, case: dict, before: dict) -> Response:
    """The audit detail for a case change, as the monolith's support module writes it."""
    outcome = case.get("outcome")
    return describe(response, action, "case", case["id"], before,
                    {"status": case["status"], "stage": case.get("stage"), "outcome": outcome["kind"] if outcome else None})


def by_updated(rows) -> list[dict]:
    return [r.body for r in sorted(rows, key=lambda r: r.updated_at, reverse=True)]


# ---------- customer ----------


@api_view(["GET", "POST"])
@handled
def my_cases(request, actor: Actor):
    require_customer(actor)
    if request.method == "GET":
        return Response([rules.customer_view(c) for c in by_updated(SupportCase.objects.filter(customer_id=actor.id))])
    body = parsed(CreateBody, request.data)
    property_id = None
    if body["jobId"]:
        job = JobView.objects.filter(job_id=body["jobId"]).first()
        if job is None or job.customer_id != actor.id:
            raise not_found(f"Job {body['jobId']}")
        property_id = job.property_id
    case_id = f"CASE-{secrets.randbelow(990_000) + 10_000}"
    while SupportCase.objects.filter(id=case_id).exists():
        case_id = f"CASE-{secrets.randbelow(990_000) + 10_000}"
    case = unwrap(rules.new_case({"id": case_id, "kind": body["kind"], "subject": body["subject"], "text": body["text"], "customerId": actor.id,
                                  "customerName": actor.name, "propertyId": property_id, "jobId": body["jobId"], "at": now()}))
    with transaction.atomic():
        SupportCase.objects.create(id=case_id, customer_id=actor.id, kind=case["kind"], status=case["status"], updated_at=case["updatedAt"], body=case)
        case_changed(case)
    return describe(Response(rules.customer_view(case), status=201), f"{case['kind'].lower()} opened", "case", case_id,
                    after={"kind": case["kind"], "jobId": case["jobId"]})


@api_view(["GET"])
@handled
def my_case(request, actor: Actor, case_id: str):
    require_customer(actor)
    row = load(case_id)
    if row.customer_id != actor.id:
        raise not_found(f"Case {case_id}")
    return Response(rules.customer_view(row.body))


@api_view(["POST"])
@handled
def my_message(request, actor: Actor, case_id: str):
    require_customer(actor)
    row = load(case_id)
    if row.customer_id != actor.id:
        raise not_found(f"Case {case_id}")
    body = parsed(MessageBody, request.data)
    case = unwrap(rules.add_message(row.body, {"at": now(), "from": "customer", "author": actor.name, "text": body["text"], "internal": False}))
    before = {"status": row.body["status"]}
    with transaction.atomic():
        return audited(Response(rules.customer_view(save(row, case))), "Customer replied", case, before)


# ---------- staff ----------


@api_view(["GET"])
@handled
def cases(request, actor: Actor):
    require(actor, "support.handle")
    rows = SupportCase.objects.all()
    if request.query_params.get("status"):
        rows = rows.filter(status=request.query_params["status"])
    if request.query_params.get("kind"):
        rows = rows.filter(kind=request.query_params["kind"])
    return Response(by_updated(rows))


@api_view(["GET"])
@handled
def case_detail(request, actor: Actor, case_id: str):
    require(actor, "support.handle")
    return Response(load(case_id).body)


@api_view(["POST"])
@handled
def staff_message(request, actor: Actor, case_id: str):
    require(actor, "support.handle")
    row = load(case_id)
    body = parsed(MessageBody, request.data)
    case = unwrap(rules.add_message(row.body, {"at": now(), "from": "staff", "author": actor.name, "text": body["text"], "internal": body["internal"]}))
    before = {"status": row.body["status"]}
    with transaction.atomic():
        return audited(Response(save(row, case)), "Internal note added" if body["internal"] else "Staff replied", case, before)


@api_view(["PUT"])
@handled
def case_status(request, actor: Actor, case_id: str):
    require(actor, "support.handle")
    row = load(case_id)
    body = parsed(StatusBody, request.data)
    before = {"status": row.body["status"]}
    case = unwrap(rules.set_status(row.body, body["status"], now()))
    with transaction.atomic():
        return audited(Response(save(row, case)), f"Status set to {body['status']}", case, before)


@api_view(["PUT"])
@handled
def case_stage(request, actor: Actor, case_id: str):
    require(actor, "disputes.resolve")
    row = load(case_id)
    body = parsed(StageBody, request.data)
    before = {"stage": row.body.get("stage")}
    case = unwrap(rules.advance_stage(row.body, body["stage"], now()))
    with transaction.atomic():
        return audited(Response(save(row, case)), f"Dispute moved to {body['stage']}", case, before)


@api_view(["POST"])
@handled
def case_outcome(request, actor: Actor, case_id: str):
    """A refund outcome also moves the job's payment to "refund pending" (inspection-service, from DisputeRefundDecided)."""
    require(actor, "disputes.resolve")
    row = load(case_id)
    body = parsed(OutcomeBody, request.data)
    case = unwrap(rules.record_outcome(row.body, {"kind": body["kind"], "note": body["note"], "decidedBy": actor.name}, now()))
    before = {"status": row.body["status"], "stage": row.body.get("stage")}
    with transaction.atomic():
        if body["kind"] == "REFUND":
            if not row.body.get("jobId"):
                raise Problem(409, "conflict", "Not allowed in the current state", "This case is not linked to a job.")
            job = JobView.objects.filter(job_id=row.body["jobId"]).first()
            # Same check as START_REFUND in the job workflow, on this service's copy of the job.
            if job is None or job.payment != "PAID":
                raise Problem(409, "conflict", "Not allowed in the current state", "Only paid jobs can be refunded.")
            OutboxEvent.objects.create(event_type="DisputeRefundDecided", aggregate_id=row.body["jobId"], payload={
                "caseId": case_id, "jobId": row.body["jobId"], "reason": f"Dispute {case_id}: {body['note'][:200]}", "decidedBy": actor.name or actor.id})
        return audited(Response(save(row, case)), f"Dispute outcome: {body['kind']}", case, before)
