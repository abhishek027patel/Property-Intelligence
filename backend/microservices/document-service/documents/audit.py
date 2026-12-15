"""Describes a request's write for the audit log (SSOT 57, 140.6), like auditDetail() in the monolith. The gateway
records every successful write and takes the detail from this header, then removes it before the response leaves.
Keep before/after small: they travel in a response header."""
import base64
import json
from typing import Any

HEADER = "X-Audit-Detail"


def encode(action: str, entity_type: str, entity_id: str, before: Any = None, after: Any = None) -> str:
    detail = {"action": action, "entityType": entity_type, "entityId": entity_id, "before": before, "after": after}
    raw = json.dumps(detail, separators=(",", ":"), ensure_ascii=False, default=str).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def describe(response, action: str, entity_type: str, entity_id: str, before: Any = None, after: Any = None):
    """Sets the header on a Django or Starlette response and returns the response."""
    response.headers[HEADER] = encode(action, entity_type, entity_id, before, after)
    return response
