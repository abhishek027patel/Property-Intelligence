"""Object storage port (SSOT 52, 72). Media goes straight from the device to storage via a pre-signed URL.

The deployer chooses the provider with OBJECT_STORAGE_PROVIDER:
- "s3": any S3-compatible service — AWS S3, Cloudflare R2, DigitalOcean Spaces, Backblaze B2, Google Cloud
  Storage (interoperability), or MinIO on our own servers (the "local" choice for this multi-service stack).
- "none" (default): uploads return 503.
The monolith additionally offers plain local disk for a single server (backend/monolith).
"""
import hashlib
import hmac
import os
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol
from urllib.parse import quote, urlparse

SLOT_SECONDS = 15 * 60


@dataclass(frozen=True)
class UploadSlot:
    upload_url: str
    expires_at: datetime


class ObjectStorage(Protocol):
    def create_upload_slot(self, object_key: str, content_type: str, size_bytes: int) -> UploadSlot: ...


class StorageNotConfigured(Exception):
    pass


class NotConfiguredStorage:
    """Default until a provider and credentials are configured via environment variables."""

    def create_upload_slot(self, object_key: str, content_type: str, size_bytes: int) -> UploadSlot:
        raise StorageNotConfigured("Object storage is not configured")


def _enc(value: str) -> str:
    return quote(value, safe="-_.~")


class S3Storage:
    """S3 pre-signed URLs with AWS Signature V4 (standard library only, no SDK)."""

    def __init__(self, bucket: str, region: str, access_key_id: str, secret_access_key: str,
                 endpoint: str | None = None, force_path_style: bool = False,
                 now: Callable[[], datetime] = lambda: datetime.now(UTC)):
        self.bucket, self.region = bucket, region
        self.access_key_id, self.secret_access_key = access_key_id, secret_access_key
        self.endpoint = urlparse(endpoint or f"https://s3.{region}.amazonaws.com")
        self.force_path_style, self.now = force_path_style, now

    def presign(self, method: str, object_key: str, expires: int, headers: dict[str, str] | None = None) -> str:
        parts = object_key.split("/")
        if not object_key or any(p in ("", ".", "..") for p in parts):
            raise ValueError("Invalid object key")
        key_path = "/".join(_enc(p) for p in parts)
        scheme, host = self.endpoint.scheme, self.endpoint.netloc
        if self.force_path_style:
            path = f"/{_enc(self.bucket)}/{key_path}"
        else:
            host, path = f"{self.bucket}.{host}", f"/{key_path}"
        now = self.now()
        amz_date = now.strftime("%Y%m%dT%H%M%SZ")
        day = amz_date[:8]
        scope = f"{day}/{self.region}/s3/aws4_request"
        signed = {"host": host, **{k.lower(): v.strip() for k, v in (headers or {}).items()}}
        names = sorted(signed)
        query = {
            "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
            "X-Amz-Credential": f"{self.access_key_id}/{scope}",
            "X-Amz-Date": amz_date,
            "X-Amz-Expires": str(expires),
            "X-Amz-SignedHeaders": ";".join(names),
        }
        canonical_query = "&".join(f"{_enc(k)}={_enc(query[k])}" for k in sorted(query))
        canonical = "\n".join([method, path, canonical_query, "".join(f"{n}:{signed[n]}\n" for n in names), ";".join(names), "UNSIGNED-PAYLOAD"])
        to_sign = "\n".join(["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical.encode()).hexdigest()])
        key = f"AWS4{self.secret_access_key}".encode()
        for part in (day, self.region, "s3", "aws4_request"):
            key = hmac.new(key, part.encode(), hashlib.sha256).digest()
        signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
        return f"{scheme}://{host}{path}?{canonical_query}&X-Amz-Signature={signature}"

    def create_upload_slot(self, object_key: str, content_type: str, size_bytes: int) -> UploadSlot:
        url = self.presign("PUT", object_key, SLOT_SECONDS, {"content-type": content_type})
        return UploadSlot(upload_url=url, expires_at=self.now() + timedelta(seconds=SLOT_SECONDS))


def storage_from_env() -> ObjectStorage:
    provider = os.environ.get("OBJECT_STORAGE_PROVIDER", "none")
    if provider == "s3":
        required = ["OBJECT_STORAGE_BUCKET", "OBJECT_STORAGE_REGION", "OBJECT_STORAGE_ACCESS_KEY_ID", "OBJECT_STORAGE_SECRET_ACCESS_KEY"]
        missing = [n for n in required if not os.environ.get(n)]
        if missing:
            raise RuntimeError(f"OBJECT_STORAGE_PROVIDER=s3 needs {', '.join(missing)}")
        return S3Storage(
            os.environ["OBJECT_STORAGE_BUCKET"], os.environ["OBJECT_STORAGE_REGION"],
            os.environ["OBJECT_STORAGE_ACCESS_KEY_ID"], os.environ["OBJECT_STORAGE_SECRET_ACCESS_KEY"],
            endpoint=os.environ.get("OBJECT_STORAGE_ENDPOINT") or None,
            force_path_style=os.environ.get("OBJECT_STORAGE_FORCE_PATH_STYLE") == "true",
        )
    if provider != "none":
        raise RuntimeError(f'OBJECT_STORAGE_PROVIDER must be "s3" or "none", got "{provider}"')
    return NotConfiguredStorage()
