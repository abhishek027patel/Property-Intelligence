"""Platform settings an admin can change without a release (SSOT 140.5 W3): a port of packages/domain/src/settings.ts
and policyProblems in privacy.ts. Shared cases: packages/domain/test/vectors/settings.json."""
import copy
import math
import re
from typing import Any

from .domain_data import POLICIES, PRODUCTS
from .pricing_rules import catalogue_problems, default_features, site_problems

_DEFAULT_SITE_VISIT = {p["name"]: p["siteVisit"] for p in PRODUCTS}
_VERSION = re.compile(r"^[A-Za-z0-9._-]{1,40}$")


def default_settings_site_visit(name: str) -> bool:
    return _DEFAULT_SITE_VISIT.get(name.strip(), True)


def default_settings() -> dict[str, Any]:
    return {
        "products": [{"name": p["name"], "description": p["description"], "siteVisit": p["siteVisit"], "priceInr": p["priceInr"], "cityPrices": [],
                      "available": p["available"]} for p in PRODUCTS],
        "offers": [], "cities": [], "announcement": None, "features": default_features(),
        "aiPrices": [], "policies": dict(POLICIES), "updatedAt": None, "updatedBy": None,
    }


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
    problems: list[str] = [*catalogue_problems(s["products"], s["offers"]), *site_problems(s)]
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
    saved = copy.deepcopy(saved)
    products = [
        {"name": p["name"], "description": p["description"], "siteVisit": p.get("siteVisit", _DEFAULT_SITE_VISIT.get(p["name"], True)),
         "priceInr": p["priceInr"], "cityPrices": p.get("cityPrices", []), "available": p["available"]}
        for p in saved["products"]
    ] if "products" in saved else d["products"]
    return {**d, **saved, "products": products, "features": {**d["features"], **(saved.get("features") or {})},
            "policies": {**d["policies"], **(saved.get("policies") or {})}}
