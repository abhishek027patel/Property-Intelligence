"""Configuration (SSOT 140.5 W3): products and prices for booking, platform settings for admins (versioned with
ETag / If-Match), and the integrations status. The same API as the monolith's management module.

A saved change is published as SettingsChanged: inspection-service takes prices, availability and the policy versions
from it, ai-service the AI prices for the usage estimate.
"""
import os
import re

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import peers
from . import settings_rules as rules
from .actor import Actor
from .audit import describe
from .models import OutboxEvent, PlatformSettingsRow
from .support_views import now, require
from .views import Problem, handled, parsed

SETTINGS_ID = "platform"


class ProductBody(serializers.Serializer):
    name = serializers.ChoiceField(choices=list(rules.PRODUCT_NAMES))
    priceInr = serializers.IntegerField()
    description = serializers.CharField(max_length=400, allow_blank=True, trim_whitespace=True)
    available = serializers.BooleanField()


class AiPriceBody(serializers.Serializer):
    provider = serializers.CharField(min_length=1, max_length=40)
    model = serializers.CharField(min_length=1, max_length=120)
    inputPerMillionInr = serializers.FloatField(min_value=0, max_value=1_000_000)
    outputPerMillionInr = serializers.FloatField(min_value=0, max_value=1_000_000)


class PoliciesBody(serializers.Serializer):
    termsVersion = serializers.CharField(allow_blank=True)
    privacyNoticeVersion = serializers.CharField(allow_blank=True)
    reviewedByCounsel = serializers.BooleanField()


class SettingsBody(serializers.Serializer):
    products = ProductBody(many=True)
    aiPrices = AiPriceBody(many=True)
    policies = PoliciesBody(required=False)

    def validate_products(self, value):
        if len(value) != len(rules.PRODUCT_NAMES):
            raise serializers.ValidationError(f"Exactly {len(rules.PRODUCT_NAMES)} products.")
        return value

    def validate_aiPrices(self, value):
        if len(value) > 50:
            raise serializers.ValidationError("At most 50 AI prices.")
        return value


def current() -> tuple[dict, int]:
    row = PlatformSettingsRow.objects.filter(id=SETTINGS_ID).first()
    return (rules.with_defaults(row.body), row.version) if row else (rules.default_settings(), 0)


def current_policies() -> dict:
    return current()[0]["policies"]


def etag(response: Response, version: int) -> Response:
    response["ETag"] = f'"{version}"'
    return response


@api_view(["GET"])
@handled
def products(request, actor: Actor):
    """Products and prices for booking (any signed-in user)."""
    return Response([p for p in current()[0]["products"] if p["available"]])


@api_view(["GET", "PUT"])
@handled
def admin_settings(request, actor: Actor):
    require(actor, "settings.manage")
    data, version = current()
    if request.method == "GET":
        return etag(Response(data), version)

    match = re.fullmatch(r'"?(\d+)"?', request.headers.get("If-Match", ""))
    if not match or int(match.group(1)) != version:
        raise Problem(412, "stale", "Settings changed since you opened them", "Reload and try again.")
    body = parsed(SettingsBody, request.data)
    nxt = {**body, "policies": dict(body.get("policies") or data["policies"]), "updatedAt": now(), "updatedBy": actor.name}
    problems = rules.settings_problems(nxt)
    if problems:
        raise Problem(422, "invalid-settings", "Settings are not valid", problems[0], [{"field": "settings", "code": "invalid", "message": m} for m in problems])
    with transaction.atomic():
        # select_for_update: two admins saving at once cannot both pass the version check.
        row = PlatformSettingsRow.objects.select_for_update().filter(id=SETTINGS_ID).first()
        if (row.version if row else 0) != version:
            raise Problem(412, "stale", "Settings changed since you opened them", "Reload and try again.")
        version += 1
        PlatformSettingsRow.objects.update_or_create(id=SETTINGS_ID, defaults={"version": version, "body": nxt})
        OutboxEvent.objects.create(event_type="SettingsChanged", aggregate_id=SETTINGS_ID, payload={
            "products": [{"name": p["name"], "priceInr": p["priceInr"], "available": p["available"]} for p in nxt["products"]],
            "policies": nxt["policies"], "aiPrices": nxt["aiPrices"]})
    def summary(s: dict) -> dict:
        return {"products": s["products"], "aiPrices": len(s["aiPrices"])}

    return describe(etag(Response(nxt), version), "Platform settings changed", "settings", SETTINGS_ID, summary(data), summary(nxt))


_OWNED = {"inspection": "Online payment", "evidence": "File storage", "ai": "AI model"}


def _sign_in() -> dict:
    mode = os.environ.get("AUTH_MODE", "dev-header")
    if mode != "oidc":
        return {"area": "Sign-in", "provider": mode, "configured": False, "detail": "Development headers — not for real users"}
    realms = [n for n, v in (("staff realm", "OIDC_STAFF_ISSUER"), ("customer realm", "OIDC_CUSTOMER_ISSUER")) if os.environ.get(v)]
    return {"area": "Sign-in", "provider": "Keycloak (OIDC)", "configured": True, "detail": ", ".join(realms)}


@api_view(["GET"])
@handled
def admin_integrations(request, actor: Actor):
    """What is connected, without any secret (SSOT 140.5). Each service reports what it owns; one that does not answer
    is shown as not answering rather than failing the page."""
    require(actor, "integrations.view")
    answers = peers.ask_each("/internal/integrations", peers.INTEGRATIONS) if peers.peers() else {}
    owned = {}
    for name, area in _OWNED.items():
        answer = answers.get(name)
        if isinstance(answer, list) and answer:
            owned[area] = answer[0]
        else:
            owned[area] = {"area": area, "provider": "unknown", "configured": False,
                           "detail": f"{name}-service did not answer" if answer is not None else "SERVICE_URLS is not set"}
    postgres = bool(os.environ.get("POSTGRES_HOST"))
    kafka = os.environ.get("KAFKA_ENABLED", "").lower() == "true"
    return Response([
        _sign_in(),
        {"area": "Database", "provider": "postgres" if postgres else "sqlite", "configured": postgres,
         "detail": "PostgreSQL, one database per service" if postgres else "Local SQLite file — development only"},
        owned["File storage"],
        owned["AI model"],
        owned["Online payment"],
        # notification-service writes messages to its log; no email or WhatsApp provider is connected yet.
        {"area": "Email", "provider": "none", "configured": False, "detail": "Messages are logged, not sent"},
        {"area": "WhatsApp", "provider": "none", "configured": False, "detail": "Not sent"},
        {"area": "Event broker", "provider": "Kafka" if kafka else "outbox only", "configured": kafka,
         "detail": "Transactional outbox → Kafka" if kafka else "Events wait in the outbox until Kafka is enabled"},
    ])
