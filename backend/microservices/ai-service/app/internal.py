"""Service-to-service calls under /internal (privacy export and deletion, called by document-service). The gateways
never route /internal; INTERNAL_TOKEN (the same secret in every service) is the second lock. Unset = refused."""
import hmac
import os
import re

from fastapi import Header, HTTPException

REQUEST_ID = re.compile(r"^DEL-[A-Z0-9]{8}$")


def internal_only(x_internal_token: str | None = Header(default=None)) -> None:
    expected = os.environ.get("INTERNAL_TOKEN", "")
    if not expected:
        raise HTTPException(status_code=503, detail="INTERNAL_TOKEN is not configured")
    if not x_internal_token or not hmac.compare_digest(expected.encode(), x_internal_token.encode()):
        raise HTTPException(status_code=403, detail="Internal calls only")


def pseudonym(request_id: str) -> str:
    if not REQUEST_ID.match(request_id):
        raise HTTPException(status_code=400, detail="Invalid request id")
    return f"deleted:{request_id}"
