"""Calls to the other services' /internal/privacy endpoints (export parts and erasure), one level deep and in
parallel (SSOT 48: no call chains). The gateways never route /internal; INTERNAL_TOKEN is the second lock.

PRIVACY_PEERS lists them as name=url pairs, for example
  property=http://property-service:8081,inspection=http://inspection-service:8082,evidence=http://evidence-service:8084,ai=http://ai-service:8085
"""
import json
import os
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from urllib.parse import quote


class PeerError(Exception):
    def __init__(self, peer: str, detail: str):
        super().__init__(f"{peer}: {detail}")
        self.peer = peer


class NotConfigured(Exception):
    pass


def peers() -> dict[str, str]:
    raw = os.environ.get("PRIVACY_PEERS", "")
    pairs = [p.split("=", 1) for p in raw.split(",") if "=" in p]
    return {name.strip(): url.strip().rstrip("/") for name, url in pairs}


def _call(peer: str, base: str, method: str, path: str, body: dict | None) -> dict[str, Any]:
    token = os.environ.get("INTERNAL_TOKEN", "")
    if not token:
        raise NotConfigured("INTERNAL_TOKEN is not set")
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(f"{base}{path}", data=data, method=method,  # noqa: S310  (configured internal URL)
                                     headers={"X-Internal-Token": token, "content-type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:  # noqa: S310
            return json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise PeerError(peer, f"returned {e.code}") from e
    except OSError as e:
        raise PeerError(peer, "did not respond") from e


def gather(method: str, customer_id: str, suffix: str = "", body: dict | None = None) -> dict[str, dict[str, Any]]:
    """Calls every peer at once; any failure fails the whole call (nothing is half-reported)."""
    configured = peers()
    if not configured:
        raise NotConfigured("PRIVACY_PEERS is not set")
    path = f"/internal/privacy/customers/{quote(customer_id, safe='')}{suffix}"
    with ThreadPoolExecutor(max_workers=len(configured)) as pool:
        futures = {name: pool.submit(_call, name, url, method, path, body) for name, url in configured.items()}
        return {name: f.result() for name, f in futures.items()}
