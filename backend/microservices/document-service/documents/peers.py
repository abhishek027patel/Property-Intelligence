"""Calls to the other services' /internal endpoints (privacy export and erasure, integrations status), one level deep
and in parallel (SSOT 48: no call chains). The gateways never route /internal; INTERNAL_TOKEN is the second lock.

SERVICE_URLS lists them as name=url pairs, for example
  property=http://property-service:8081,inspection=http://inspection-service:8082,evidence=http://evidence-service:8084,ai=http://ai-service:8085,
  notifications=http://notification-service:8086,design=http://design-service:8087
"""
import json
import os
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from urllib.parse import quote

from .breaker import CircuitBreaker, CircuitOpen, unwell


class PeerError(Exception):
    def __init__(self, peer: str, detail: str):
        super().__init__(f"{peer}: {detail}")
        self.peer = peer


class NotConfigured(Exception):
    pass


# Services holding customer data: every one must answer an export or an erasure.
PRIVACY = ("property", "inspection", "evidence", "ai", "notifications", "design")
# Services that own an integration (payments, file storage, the AI model).
INTEGRATIONS = ("inspection", "evidence", "ai", "notifications")


_breakers: dict[str, CircuitBreaker] = {}


def peers() -> dict[str, str]:
    raw = os.environ.get("SERVICE_URLS", "")
    pairs = [p.split("=", 1) for p in raw.split(",") if "=" in p]
    return {name.strip(): url.strip().rstrip("/") for name, url in pairs}


def _send(request: urllib.request.Request) -> dict[str, Any]:
    with urllib.request.urlopen(request, timeout=20) as response:  # noqa: S310
        return json.loads(response.read() or b"{}")


def _call(peer: str, base: str, method: str, path: str, body: dict | None) -> dict[str, Any]:
    token = os.environ.get("INTERNAL_TOKEN", "")
    if not token:
        raise NotConfigured("INTERNAL_TOKEN is not set")
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(f"{base}{path}", data=data, method=method,  # noqa: S310  (configured internal URL)
                                     headers={"X-Internal-Token": token, "content-type": "application/json"})
    try:
        return _breakers.setdefault(peer, CircuitBreaker(peer)).run(lambda: _send(request), counts=lambda e: not isinstance(e, urllib.error.HTTPError) or unwell(e.code))
    except CircuitOpen as e:
        raise PeerError(peer, "did not respond") from e
    except urllib.error.HTTPError as e:
        raise PeerError(peer, f"returned {e.code}") from e
    except OSError as e:
        raise PeerError(peer, "did not respond") from e


def new_property(property_id: str) -> dict[str, Any] | None:
    """What PropertyCreated will say about a property whose event has not arrived yet; None when nobody knows it."""
    url = peers().get("property")
    if not url or not os.environ.get("INTERNAL_TOKEN"):
        return None
    try:
        return _call("property", url, "POST", "/internal/property-copies", {"id": property_id})
    except (PeerError, NotConfigured):
        return None


def gather(method: str, customer_id: str, suffix: str = "", body: dict | None = None) -> dict[str, dict[str, Any]]:
    """Calls every privacy service at once; any failure fails the whole call (nothing is half-reported)."""
    return gather_from(PRIVACY, method, f"/internal/privacy/customers/{quote(customer_id, safe='')}{suffix}", body)


def gather_from(names: tuple[str, ...], method: str, path: str, body: dict | None = None) -> dict[str, dict[str, Any]]:
    """Calls the named services at once; all must answer, or the call fails."""
    configured = {n: u for n, u in peers().items() if n in names}
    missing = [n for n in names if n not in configured]
    if missing:
        raise NotConfigured(f"SERVICE_URLS has no URL for {', '.join(missing)}")
    with ThreadPoolExecutor(max_workers=len(configured)) as pool:
        futures = {name: pool.submit(_call, name, url, method, path, body) for name, url in configured.items()}
        return {name: f.result() for name, f in futures.items()}


def ask_each(path: str, names: tuple[str, ...]) -> dict[str, Any]:
    """GETs path from each named service at once; a service that fails gives its exception instead of a result."""
    configured = peers()
    with ThreadPoolExecutor(max_workers=max(1, len(names))) as pool:
        futures = {n: pool.submit(_call, n, configured[n], "GET", path, None) for n in names if n in configured}
        results: dict[str, Any] = {n: NotConfigured(f"SERVICE_URLS has no URL for {n}") for n in names if n not in configured}
        for n, f in futures.items():
            try:
                results[n] = f.result()
            except (PeerError, NotConfigured) as e:
                results[n] = e
        return results
