"""Platform settings an admin can change without a release (SSOT 140.5 W3): a port of packages/domain/src/settings.ts
and policyProblems in privacy.ts. Shared cases: packages/domain/test/vectors/settings.json."""
import copy
import math
import re
from typing import Any

from .domain_data import POLICIES, PRODUCTS

PRODUCT_NAMES = tuple(p["name"] for p in PRODUCTS)
_VERSION = re.compile(r"^[A-Za-z0-9._-]{1,40}$")


def default_settings() -> dict[str, Any]:
    return {"products": [{**p, "available": True} for p in PRODUCTS], "aiPrices": [], "policies": dict(POLICIES),
            "updatedAt": None, "updatedBy": None}


def policy_problems(p: dict[str, Any]) -> list[str]:
    problems = []
    if not _VERSION.match(p.get("termsVersion", "")):
        problems.append("Terms version: 1–40 letters, digits, dots, dashes or underscores.")
    if not _VERSION.match(p.get("privacyNoticeVersion", "")):
        problems.append("Privacy notice version: 1–40 letters, digits, dots, dashes or underscores.")
    return problems


def _whole(n: Any) -> bool:
    return isinstance(n, int) and not isinstance(n, bool) or (isinstance(n, float) and math.isfinite(n) and n.is_integer())


def settings_problems(s: dict[str, Any]) -> list[str]:
    problems: list[str] = []
    if not any(p["available"] for p in s["products"]):
        problems.append("At least one product must be available.")
    for p in s["products"]:
        if not _whole(p["priceInr"]) or p["priceInr"] < 100 or p["priceInr"] > 1_000_000:
            problems.append(f"{p['name']}: price must be a whole number of rupees between ₹100 and ₹10,00,000.")
        if len(p["description"].strip()) < 10:
            problems.append(f"{p['name']}: add a description customers understand.")
    seen: set[str] = set()
    for a in s["aiPrices"]:
        key = f"{a['provider']}|{a['model']}"
        if key in seen:
            problems.append(f"{a['provider']} {a['model']}: listed twice.")
        seen.add(key)
        if a["inputPerMillionInr"] < 0 or a["outputPerMillionInr"] < 0:
            problems.append(f"{a['provider']} {a['model']}: prices cannot be negative.")
    problems.extend(policy_problems(s["policies"]))
    return problems


def with_defaults(saved: dict[str, Any]) -> dict[str, Any]:
    """Settings saved before a field existed get its default."""
    d = default_settings()
    return {**d, **copy.deepcopy(saved), "policies": {**d["policies"], **(saved.get("policies") or {})}}
