"""Dynamic pricing and site controls: a port of packages/domain/src/pricing.ts and site.ts (checks and site helpers).
Shared cases: packages/domain/test/vectors/settings.json."""
import re
from typing import Any

MIN_PRICE_INR = 100
MAX_PRICE_INR = 1_000_000
FEATURE_KEYS = ("bookings", "onlinePayments", "assistant", "documentUploads")
_CODE = re.compile(r"^[A-Z0-9]{4,20}$")


def _norm(s: str) -> str:
    return " ".join(s.split()).lower()


def same_city(a: str, b: str) -> bool:
    return _norm(a) == _norm(b)


def _whole(n: Any) -> bool:
    return (isinstance(n, int) and not isinstance(n, bool)) or (isinstance(n, float) and n.is_integer())


def _price_ok(n: Any) -> bool:
    return _whole(n) and MIN_PRICE_INR <= n <= MAX_PRICE_INR


def default_features() -> dict[str, bool]:
    return {k: True for k in FEATURE_KEYS}


def catalogue_problems(products: list[dict], offers: list[dict]) -> list[str]:
    problems: list[str] = []
    if not products:
        problems.append("Add at least one product.")
    if len(products) > 20:
        problems.append("At most 20 products.")
    if products and not any(p["available"] for p in products):
        problems.append("At least one product must be available.")
    names: set[str] = set()
    for p in products:
        name = p["name"].strip()
        if len(name) < 2 or len(name) > 60:
            problems.append(f'"{name}": the name needs 2–60 characters.')
        if _norm(name) in names:
            problems.append(f"{name}: listed twice.")
        names.add(_norm(name))
        if not _price_ok(p["priceInr"]):
            problems.append(f"{name}: price must be a whole number of rupees between ₹100 and ₹10,00,000.")
        if len(p["description"].strip()) < 10:
            problems.append(f"{name}: add a description customers understand.")
        cities: set[str] = set()
        for c in p["cityPrices"]:
            if len(c["city"].strip()) < 2:
                problems.append(f"{name}: a city price has no city.")
            if _norm(c["city"]) in cities:
                problems.append(f"{name}: {c['city'].strip()} has two prices.")
            cities.add(_norm(c["city"]))
            if not _price_ok(c["priceInr"]):
                problems.append(f"{name} in {c['city'].strip()}: price must be a whole number of rupees between ₹100 and ₹10,00,000.")
    ids: set[str] = set()
    codes: set[str] = set()
    for o in offers:
        label = o["label"].strip() or o["id"]
        if o["id"] in ids:
            problems.append(f"{label}: the offer id is used twice.")
        ids.add(o["id"])
        if len(o["label"].strip()) < 3 or len(o["label"].strip()) > 60:
            problems.append(f"{label}: the label needs 3–60 characters.")
        if o["code"] is not None:
            if not _CODE.match(o["code"]):
                problems.append(f"{label}: a code is 4–20 capital letters or digits.")
            if o["code"] in codes:
                problems.append(f"{label}: the code {o['code']} is used twice.")
            codes.add(o["code"])
        v = o["value"]
        if o["kind"] == "PERCENT" and (not _whole(v) or v < 1 or v > 90):
            problems.append(f"{label}: percent off must be a whole number from 1 to 90.")
        if o["kind"] == "FLAT" and (not _whole(v) or v < 1 or v > MAX_PRICE_INR):
            problems.append(f"{label}: rupees off must be a whole number of at least ₹1.")
        if o["validFrom"] and o["validTo"] and o["validTo"] <= o["validFrom"]:
            problems.append(f"{label}: the end must be after the start.")
        if o["maxUses"] is not None and (not _whole(o["maxUses"]) or o["maxUses"] < 1):
            problems.append(f"{label}: the number of uses must be at least 1.")
        for name in o["products"]:
            if _norm(name) not in names:
                problems.append(f"{label}: there is no product called {name}.")
    return problems


def site_problems(s: dict) -> list[str]:
    problems: list[str] = []
    a = s.get("announcement")
    if a:
        if a["active"] and len(a["text"].strip()) < 5:
            problems.append("Announcement: write at least 5 characters, or turn it off.")
        if len(a["text"].strip()) > 240:
            problems.append("Announcement: at most 240 characters.")
        if a.get("startsAt") and a.get("endsAt") and a["endsAt"] <= a["startsAt"]:
            problems.append("Announcement: the end must be after the start.")
    seen: list[str] = []
    for c in s["cities"]:
        if len(c.strip()) < 2 or len(c.strip()) > 60:
            problems.append(f'"{c.strip()}": a city needs 2–60 characters.')
        if any(same_city(x, c) for x in seen):
            problems.append(f"{c.strip()}: listed twice.")
        seen.append(c)
    return problems


def city_served(cities: list[str], city: str) -> bool:
    return not cities or any(same_city(c, city) for c in cities)


def visible_announcement(a: dict | None, at: str) -> dict | None:
    """The banner customers see now, or None (site.ts visibleAnnouncement)."""
    if not a or not a.get("active") or not a.get("text", "").strip():
        return None
    if a.get("startsAt") and at < a["startsAt"]:
        return None
    if a.get("endsAt") and at > a["endsAt"]:
        return None
    return {"text": a["text"].strip(), "tone": a["tone"]}
