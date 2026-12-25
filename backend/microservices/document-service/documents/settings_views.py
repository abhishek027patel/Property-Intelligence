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
from .analytics_rules import iso_param
from .audit import describe
from .models import OutboxEvent, PlatformSettingsRow
from .pricing_rules import visible_announcement
from .support_views import now, require
from .views import Problem, handled, parsed

SETTINGS_ID = "platform"


class CityPriceBody(serializers.Serializer):
    city = serializers.CharField(max_length=60, allow_blank=True)
    priceInr = serializers.IntegerField()


class ProductBody(serializers.Serializer):
    name = serializers.CharField(max_length=60, allow_blank=True)
    priceInr = serializers.IntegerField()
    description = serializers.CharField(max_length=400, allow_blank=True, trim_whitespace=True)
    available = serializers.BooleanField()
    # Optional so older clients keep working: taken from the current product of the same name, else the defaults.
    siteVisit = serializers.BooleanField(required=False)
    cityPrices = CityPriceBody(many=True, required=False)


class IsoTime(serializers.CharField):
    """A time, stored in the one UTC form the rules compare as text."""

    def to_internal_value(self, data):
        value = iso_param(super().to_internal_value(data))
        if value is None:
            raise serializers.ValidationError("Not a time.")
        return value


class OfferBody(serializers.Serializer):
    id = serializers.CharField(max_length=40)
    label = serializers.CharField(max_length=60, allow_blank=True)
    code = serializers.CharField(max_length=20, allow_null=True, allow_blank=True)
    kind = serializers.ChoiceField(choices=["PERCENT", "FLAT"])
    value = serializers.IntegerField()
    products = serializers.ListField(child=serializers.CharField(max_length=60), max_length=20)
    cities = serializers.ListField(child=serializers.CharField(max_length=60), max_length=50)
    validFrom = IsoTime(allow_null=True)
    validTo = IsoTime(allow_null=True)
    maxUses = serializers.IntegerField(allow_null=True)
    active = serializers.BooleanField()

    def validate_code(self, value):
        return value.strip().upper() or None if value is not None else None


class AnnouncementBody(serializers.Serializer):
    text = serializers.CharField(max_length=400, allow_blank=True)
    tone = serializers.ChoiceField(choices=["info", "warning"])
    active = serializers.BooleanField()
    startsAt = IsoTime(allow_null=True)
    endsAt = IsoTime(allow_null=True)


class FeaturesBody(serializers.Serializer):
    bookings = serializers.BooleanField(required=False)
    onlinePayments = serializers.BooleanField(required=False)
    assistant = serializers.BooleanField(required=False)
    documentUploads = serializers.BooleanField(required=False)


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
    """The same body as the monolith's PUT /v1/admin/settings. Fields left out keep their current values."""

    products = ProductBody(many=True)
    aiPrices = AiPriceBody(many=True)
    policies = PoliciesBody(required=False)
    offers = OfferBody(many=True, required=False)
    cities = serializers.ListField(child=serializers.CharField(max_length=60, allow_blank=True), max_length=50, required=False)
    announcement = AnnouncementBody(allow_null=True, required=False)
    features = FeaturesBody(required=False)

    def validate_offers(self, value):
        if len(value) > 100:
            raise serializers.ValidationError("At most 100 offers.")
        return value

    def validate_aiPrices(self, value):
        if len(value) > 50:
            raise serializers.ValidationError("At most 50 AI prices.")
        return value


def merged(body: dict, data: dict) -> dict:
    """The settings to save: the body, with what it leaves out taken from the current settings."""
    def product(p: dict) -> dict:
        was = next((c for c in data["products"] if c["name"].strip().lower() == p["name"].strip().lower()), None)
        default_visit = rules.default_settings_site_visit(p["name"])
        return {"name": p["name"].strip(), "description": p["description"], "siteVisit": p.get("siteVisit", was["siteVisit"] if was else default_visit),
                "priceInr": p["priceInr"], "cityPrices": [{"city": c["city"].strip(), "priceInr": c["priceInr"]} for c in p["cityPrices"]] if "cityPrices" in p
                else (was["cityPrices"] if was else []), "available": p["available"]}

    return {
        "products": [product(p) for p in body["products"]],
        "offers": [dict(o) for o in body["offers"]] if "offers" in body else data["offers"],
        "cities": [c.strip() for c in body["cities"]] if "cities" in body else data["cities"],
        "announcement": dict(body["announcement"]) if body.get("announcement") else (None if "announcement" in body else data["announcement"]),
        "features": {**data["features"], **dict(body.get("features") or {})},
        "aiPrices": [dict(a) for a in body["aiPrices"]],
        "policies": dict(body.get("policies") or data["policies"]),
    }


def current() -> tuple[dict, int]:
    row = PlatformSettingsRow.objects.filter(id=SETTINGS_ID).first()
    return (rules.with_defaults(row.body), row.version) if row else (rules.default_settings(), 0)


def current_policies() -> dict:
    return current()[0]["policies"]


def etag(response: Response, version: int) -> Response:
    response["ETag"] = f'"{version}"'
    return response


@api_view(["GET"])
def site(request):
    """Before sign-in (no personal data): the banner, switches, cities served and products with prices (GET /v1/site)."""
    s = current()[0]
    response = Response({
        "announcement": visible_announcement(s["announcement"], now()),
        "features": s["features"],
        "cities": s["cities"],
        "products": [{k: p[k] for k in ("name", "description", "siteVisit", "priceInr", "cityPrices")} for p in s["products"] if p["available"]],
    })
    response["Cache-Control"] = "public, max-age=60"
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
    nxt = {**merged(body, data), "updatedAt": now(), "updatedBy": actor.name}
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
            # Consumers read what they need (inspection-service: products, offers, cities, features, policies; ai-service: aiPrices).
            "products": nxt["products"], "offers": nxt["offers"], "cities": nxt["cities"], "features": nxt["features"],
            "policies": nxt["policies"], "aiPrices": nxt["aiPrices"]})
    def summary(s: dict) -> dict:
        return {"products": s["products"], "aiPrices": len(s["aiPrices"])}

    return describe(etag(Response(nxt), version), "Platform settings changed", "settings", SETTINGS_ID, summary(data), summary(nxt))


_OWNED = {"inspection": "Online payment", "evidence": "File storage", "ai": "AI model"}


def _sign_in() -> dict:
    mode = os.environ.get("AUTH_MODE", "dev-header")
    if mode != "oidc":
        return {"area": "Sign-in", "provider": mode, "configured": False, "detail": "Development headers — not for real users"}
    realms = [n for n, v in (("staff realm", "OIDC_STAFF_ISSUER"), ("customer realm", "OIDC_CUSTOMER_ISSUER"), ("partner realm", "OIDC_PARTNER_ISSUER")) if os.environ.get(v)]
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
    staff, scanner = bool(os.environ.get("STAFF_ADMIN_CONNECTED")), os.environ.get("MALWARE_SCANNER") or "not-configured"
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
        {"area": "Phone notifications", "provider": "none", "configured": False, "detail": "Logged, not sent"},
        # Used by the gateway (staff accounts) and by this and the evidence service (uploads); set the same for all.
        {"area": "Staff accounts", "provider": "Keycloak" if staff else "none", "configured": staff,
         "detail": "Invited and changed on the Staff page" if staff else "Managed in Keycloak itself"},
        {"area": "Virus check", "provider": scanner, "configured": scanner == "clamav",
         "detail": "Every uploaded file is checked before use" if scanner == "clamav" else "Uploads are not checked for viruses"},
    ])
