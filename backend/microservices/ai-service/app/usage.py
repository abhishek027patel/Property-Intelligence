"""AI usage and estimated cost (aiUsage in packages/domain/src/analytics.ts), checked against
packages/domain/test/vectors/ai.json. An estimate is not what the provider bills."""
import math
from typing import Any


def _round(x: float, places: int) -> float:
    """JavaScript Math.round(x * 10^p) / 10^p (halves round up, not to even)."""
    f = 10**places
    return math.floor(x * f + 0.5) / f


def median(xs: list[float]) -> float | None:
    if not xs:
        return None
    s = sorted(xs)
    mid = len(s) // 2
    return s[mid] if len(s) % 2 else _round((s[mid - 1] + s[mid]) / 2, 1)


def in_range(iso: str, start: str | None, end: str | None) -> bool:
    return (not start or iso >= start) and (not end or iso <= end)


def ai_usage(calls: list[dict[str, Any]], prices: list[dict[str, Any]], start: str | None, end: str | None) -> dict[str, Any]:
    groups: dict[tuple[str, str, str], list[dict[str, Any]]] = {}
    for c in calls:
        if in_range(c["at"], start, end):
            groups.setdefault((c["feature"], c["provider"], c["model"] or "—"), []).append(c)
    total, unpriced, rows = 0.0, 0, []
    for (feature, provider, model), group in groups.items():
        inp = sum(c["inputTokens"] or 0 for c in group)
        out = sum(c["outputTokens"] or 0 for c in group)
        price = next((p for p in prices if p["provider"] == provider and p["model"] == model), None)
        cost = _round((inp * price["inputPerMillionInr"] + out * price["outputPerMillionInr"]) / 1_000_000, 2) if price else None
        if cost is not None:
            total += cost
        elif inp + out > 0:
            unpriced += len(group)
        rows.append({
            "feature": feature, "provider": provider, "model": model, "calls": len(group), "ok": sum(1 for c in group if c["status"] == "ok"),
            "failed": sum(1 for c in group if c["status"] == "error"), "inputTokens": inp, "outputTokens": out,
            "medianLatencyMs": median([c["latencyMs"] for c in group if c["latencyMs"] is not None]), "estimatedCostInr": cost,
        })
    rows.sort(key=lambda r: (-r["calls"], f"{r['feature']}|{r['provider']}|{r['model']}"))
    return {"rows": rows, "totalEstimatedCostInr": _round(total, 2), "unpricedCalls": unpriced}
