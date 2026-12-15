"""Management analytics (SSOT 107, 140.5 W3): a port of analytics() in packages/domain/src/analytics.ts.
Counts, not scores. Times are compared as ISO text in the one UTC form (…sss Z), as the TypeScript does.
Shared cases: packages/domain/test/vectors/analytics.json."""
import math
from datetime import UTC, datetime
from typing import Any

INSPECTED = ("SUBMITTED", "QA_REVIEW", "APPROVED", "DELIVERED")
PAID = ("PAID", "REFUND_PENDING", "REFUNDED")


def _in_range(iso: str, start: str | None, end: str | None) -> bool:
    return (not start or iso >= start) and (not end or iso <= end)


def _round1(x: float) -> float:
    """Math.round(x * 10) / 10 (half up, unlike Python's round)."""
    r = math.floor(x * 10 + 0.5) / 10
    return int(r) if r == int(r) else r


def _median(xs: list[float]) -> float | None:
    if not xs:
        return None
    s = sorted(xs)
    mid = len(s) // 2
    return s[mid] if len(s) % 2 else _round1((s[mid - 1] + s[mid]) / 2)


def _hours(start: str, end: str) -> float | None:
    try:
        a = datetime.fromisoformat(start.replace("Z", "+00:00"))
        b = datetime.fromisoformat(end.replace("Z", "+00:00"))
    except ValueError:
        return None
    return (b - a).total_seconds() / 3600


def analytics(i: dict[str, Any]) -> dict[str, Any]:
    start, end = i["from"], i["to"]
    jobs = [j for j in i["jobs"] if _in_range(j["requestedAt"], start, end)]
    payments = [p for p in i["payments"] if _in_range(p["recordedAt"], start, end)]
    disputes = [c for c in i["cases"] if c["kind"] == "DISPUTE" and _in_range(c["createdAt"], start, end)]
    delivered = [j for j in jobs if j["status"] == "DELIVERED"]
    hours = []
    for j in delivered:
        done = next((e["at"] for e in j["audit"] if "deliver" in e["action"].lower()), None)
        h = _hours(j["requestedAt"], done) if done else None
        if h is not None and math.isfinite(h) and h >= 0:
            hours.append(h)
    reviews = [q for j in jobs for q in j["qa"] if q["decision"] != "PENDING"]
    received = sum(p["amountInr"] for p in payments if p["kind"] == "PAYMENT")
    refunds = [p for p in payments if p["kind"] == "REFUND"]
    refunded = sum(p["amountInr"] for p in refunds)
    cities: dict[str, dict[str, int]] = {}
    for j in jobs:
        c = cities.setdefault(j["city"], {"requested": 0, "delivered": 0})
        c["requested"] += 1
        if j["status"] == "DELIVERED":
            c["delivered"] += 1
    by_outcome: dict[str, int] = {}
    for d in disputes:
        if d.get("outcome"):
            by_outcome[d["outcome"]["kind"]] = by_outcome.get(d["outcome"]["kind"], 0) + 1
    return {
        "funnel": {
            "propertiesAdded": sum(1 for at in i["propertiesCreatedAt"] if _in_range(at, start, end)),
            "inspectionsRequested": len(jobs),
            "paid": sum(1 for j in jobs if j["payment"] in PAID),
            "inspected": sum(1 for j in jobs if j["status"] in INSPECTED),
            "delivered": len(delivered),
            "cancelled": sum(1 for j in jobs if j["status"] == "CANCELLED"),
        },
        "money": {"receivedInr": received, "refundedInr": refunded, "netInr": received - refunded, "refunds": len(refunds)},
        "turnaroundHours": {"median": _median([_round1(h) for h in hours]), "jobs": len(hours)},
        "quality": {
            "findingsReviewed": len(reviews),
            "changesRequested": sum(1 for q in reviews if q["decision"] == "CHANGES_REQUESTED"),
            "returnedToInspector": sum(1 for j in jobs if any("returned to inspector" in e["action"].lower() for e in j["audit"])),
        },
        "disputes": {"opened": len(disputes), "open": sum(1 for d in disputes if d["status"] not in ("RESOLVED", "CLOSED")), "byOutcome": by_outcome},
        "byCity": sorted(({"city": c, **v} for c, v in cities.items()), key=lambda r: -r["requested"]),
    }


def iso_param(value: Any) -> str | None:
    """A from/to query value in the one UTC form, or None (the monolith's range())."""
    if not isinstance(value, str) or not value:
        return None
    try:
        t = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    t = t.replace(tzinfo=UTC) if t.tzinfo is None else t.astimezone(UTC)  # like new Date("2026-12-01"): UTC
    return t.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t.microsecond // 1000:03d}Z"
