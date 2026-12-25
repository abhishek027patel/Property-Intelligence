"""The cost library: the same API as the monolith's costs module. Report editors read it to estimate findings; platform
admins keep it. Items are never deleted, only made inactive, so the basis of a published estimate still makes sense later."""
import math
import re
import uuid

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .actor import Actor
from .audit import describe
from .cost_rules import SYSTEMS, cost_item_problems
from .domain_data import COST_UNITS, DESIGN_PARTS
from .models import CostItem, OutboxEvent
from .settings_views import etag
from .support_views import now, require
from .views import Problem, handled, not_found, parsed


class Rupees(serializers.Field):
    """A positive amount, kept as it was sent (350 stays 350)."""

    def to_internal_value(self, data):
        if isinstance(data, bool) or not isinstance(data, int | float) or not math.isfinite(data) or data <= 0:
            raise serializers.ValidationError("Must be a number above zero.")
        return data


def words(most: int) -> serializers.CharField:
    return serializers.CharField(max_length=most, allow_blank=True, trim_whitespace=False)


class CostItemBody(serializers.Serializer):
    title = words(120)
    system = serializers.ChoiceField(choices=SYSTEMS)
    unit = serializers.ChoiceField(choices=COST_UNITS)
    minPerUnit = Rupees()
    maxPerUnit = Rupees()
    cities = serializers.ListField(child=serializers.CharField(min_length=2, max_length=60), max_length=40)
    assumptions = words(600)
    exclusions = words(600)
    confidence = serializers.ChoiceField(choices=["LOW", "MEDIUM", "HIGH"])
    source = words(300)
    active = serializers.BooleanField()
    design = serializers.ChoiceField(choices=list(DESIGN_PARTS), allow_null=True, required=False)


def checked(data, actor: Actor, item_id: str) -> dict:
    body = parsed(CostItemBody, data)
    problems = cost_item_problems(body)
    if problems:
        raise Problem(422, "invalid-cost-item", "The cost item is not complete", " ".join(problems), [{"field": "item", "code": "invalid", "message": m} for m in problems])
    return {**body, "id": item_id, "title": body["title"].strip(), "updatedAt": now(), "updatedBy": actor.name}


def shown(row: CostItem) -> dict:
    return {**row.body, "version": row.version}


@api_view(["GET", "POST"])
@handled
def items(request, actor: Actor):
    if request.method == "GET":
        if not actor.can("reports.edit") and not actor.can("settings.manage"):
            raise Problem(403, "forbidden", "Not allowed for this role", "Needs reports.edit or settings.manage.")
        return Response({"items": sorted((shown(r) for r in CostItem.objects.all()), key=lambda i: (i["system"], i["title"].casefold()))})
    require(actor, "settings.manage")
    item_id = f"COST-{uuid.uuid4().hex[:8].upper()}"
    body = checked(request.data, actor, item_id)
    with transaction.atomic():
        row = CostItem.objects.create(id=item_id, version=1, body=body)
        OutboxEvent.objects.create(event_type="CostItemCreated", aggregate_id=item_id, payload={"itemId": item_id, "system": body["system"], "unit": body["unit"]})
    return describe(etag(Response(shown(row), status=201), row.version), "Cost library item added", "cost-item", item_id,
                    after={"title": body["title"], "min": body["minPerUnit"], "max": body["maxPerUnit"], "unit": body["unit"]})


@api_view(["PUT"])
@handled
def item(request, actor: Actor, item_id: str):
    require(actor, "settings.manage")
    with transaction.atomic():
        # select_for_update: two admins saving at once cannot both pass the version check.
        row = CostItem.objects.select_for_update().filter(id=item_id).first()
        if row is None:
            raise not_found(f"Cost item {item_id}")
        match = re.fullmatch(r'"?([0-9]+)"?', request.headers.get("If-Match", ""))
        if not match:
            raise Problem(428, "if-match-required", "If-Match header is required")
        if int(match.group(1)) != row.version:
            raise Problem(412, "stale", "Someone else changed this item", "Reload and try again.")
        was, row.body = row.body, checked(request.data, actor, item_id)
        row.version += 1
        row.save()
        OutboxEvent.objects.create(event_type="CostItemUpdated", aggregate_id=item_id, payload={"itemId": item_id, "active": row.body["active"]})
    active = row.body["active"]
    action = "Cost library item changed" if active == was["active"] else "Cost library item reactivated" if active else "Cost library item retired"
    return describe(etag(Response(shown(row)), row.version), action, "cost-item", item_id,
                    {"min": was["minPerUnit"], "max": was["maxPerUnit"], "active": was["active"]},
                    {"min": row.body["minPerUnit"], "max": row.body["maxPerUnit"], "active": active})
