"""Object storage port (SSOT 52, 72). Media goes straight from the device to storage via a signed upload link.

The deployer chooses the provider with OBJECT_STORAGE_PROVIDER (same settings as the monolith):
- "local": this server's disk (product owner, 6 Dec 2026: storage is local for now). Upload links point at
  PUT /v1/storage/objects/{key} on this service and are signed with OBJECT_STORAGE_SIGNING_KEY. One instance only.
- "s3": any S3-compatible service — AWS S3, Cloudflare R2, DigitalOcean Spaces, Backblaze B2, Google Cloud
  Storage (interoperability) or MinIO.
- "none" (default): uploads return 503, never a fake link.

Completing an upload reads the stored file back and checks its size and SHA-256 against what was declared.
Large files go up in parts that can be resumed (multipart upload; on disk: small files next to the object).
"""
import base64
import hashlib
import hmac
import html
import io
import os
import re
import secrets
import shutil
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from http.client import HTTPException
from pathlib import Path
from typing import BinaryIO, Protocol
from urllib.parse import quote, urlencode, urlparse

from .breaker import CircuitBreaker, CircuitOpen, unwell

SLOT_SECONDS = 15 * 60
CHUNK = 64 * 1024
# Parts are plain bytes; S3 ignores the type of a part, the local store signs this one.
PART_CONTENT_TYPE = "application/octet-stream"
# Same as the monolith (local-storage.ts): ASCII only.
KEY_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9/_.-]{0,300}")


@dataclass(frozen=True)
class UploadSlot:
    upload_url: str
    expires_at: datetime


@dataclass(frozen=True)
class StoredObject:
    size_bytes: int
    sha256: str


@dataclass(frozen=True)
class StoredPart:
    number: int
    size_bytes: int
    etag: str


class StorageNotConfigured(Exception):
    pass


class StorageError(Exception):
    """The storage service failed or could not be reached."""


class InvalidUpload(Exception):
    def __init__(self, status: int, title: str, code: str = "invalid-upload", detail: str | None = None):
        super().__init__(title)
        self.status, self.title, self.code, self.detail = status, title, code, detail


def upload_gone() -> InvalidUpload:
    return InvalidUpload(409, "This upload has expired or was abandoned", "upload-gone", "Start the upload again.")


class ObjectStorage(Protocol):
    provider: str

    def create_upload_slot(self, object_key: str, content_type: str, size_bytes: int) -> UploadSlot: ...

    def stat(self, object_key: str) -> StoredObject | None: ...

    def read(self, object_key: str) -> Iterator[bytes] | None: ...

    def put(self, object_key: str, content_type: str, data: bytes) -> None: ...

    def delete(self, object_key: str) -> None: ...

    def start_multipart(self, object_key: str, content_type: str) -> str: ...

    def create_part_slot(self, object_key: str, upload_id: str, number: int, size_bytes: int) -> UploadSlot: ...

    def list_parts(self, object_key: str, upload_id: str) -> list[StoredPart]: ...

    def complete_multipart(self, object_key: str, upload_id: str, parts: list[StoredPart]) -> None: ...

    def abort_multipart(self, object_key: str, upload_id: str) -> None: ...


class NotConfiguredStorage:
    """Default until a provider is configured via environment variables."""

    provider = "none"

    def create_upload_slot(self, object_key: str, content_type: str, size_bytes: int) -> UploadSlot:
        raise StorageNotConfigured("Object storage is not configured")

    def stat(self, object_key: str) -> StoredObject | None:
        raise StorageNotConfigured("Object storage is not configured")

    def read(self, object_key: str) -> Iterator[bytes] | None:
        raise StorageNotConfigured("Object storage is not configured")

    def put(self, object_key: str, content_type: str, data: bytes) -> None:
        raise StorageNotConfigured("Object storage is not configured")

    def delete(self, object_key: str) -> None:
        raise StorageNotConfigured("Object storage is not configured")

    def start_multipart(self, object_key: str, content_type: str) -> str:
        raise StorageNotConfigured("Object storage is not configured")

    def create_part_slot(self, object_key: str, upload_id: str, number: int, size_bytes: int) -> UploadSlot:
        raise StorageNotConfigured("Object storage is not configured")

    def list_parts(self, object_key: str, upload_id: str) -> list[StoredPart]:
        raise StorageNotConfigured("Object storage is not configured")

    def complete_multipart(self, object_key: str, upload_id: str, parts: list[StoredPart]) -> None:
        raise StorageNotConfigured("Object storage is not configured")

    def abort_multipart(self, object_key: str, upload_id: str) -> None:
        raise StorageNotConfigured("Object storage is not configured")


def _valid_key(object_key: str) -> bool:
    parts = object_key.split("/")
    return bool(object_key) and len(object_key) <= 300 and not any(p in ("", ".", "..") for p in parts)


def _hash_stream(chunks: Iterator[bytes]) -> StoredObject:
    digest, size = hashlib.sha256(), 0
    for chunk in chunks:
        size += len(chunk)
        digest.update(chunk)
    return StoredObject(size_bytes=size, sha256=digest.hexdigest())


class LocalDiskStorage:
    """Files on this server's disk, uploaded through short-lived signed links (works like S3 pre-signed URLs)."""

    provider = "local"

    def __init__(self, root: str, public_base_url: str, signing_key: str | None, now: Callable[[], float] = time.time):
        self.root = Path(root).resolve()
        self.public_base_url = public_base_url.rstrip("/")
        self.key = signing_key.encode() if signing_key else secrets.token_bytes(32)
        self.now = now

    def path_for(self, object_key: str) -> Path:
        """Absolute path for a key, refusing anything that would escape the storage folder."""
        if not _valid_key(object_key) or not KEY_PATTERN.fullmatch(object_key):
            raise InvalidUpload(400, "Invalid object key", "invalid-object-key")
        full = (self.root / object_key).resolve()
        if self.root not in full.parents:
            raise InvalidUpload(400, "Invalid object key", "invalid-object-key")
        return full

    def sign(self, parts: list[str]) -> str:
        mac = hmac.new(self.key, "\n".join(parts).encode(), hashlib.sha256).digest()
        return base64.urlsafe_b64encode(mac).rstrip(b"=").decode()

    def verify(self, parts: list[str], signature: str) -> bool:
        return hmac.compare_digest(self.sign(parts), signature)

    def create_upload_slot(self, object_key: str, content_type: str, size_bytes: int) -> UploadSlot:
        self.path_for(object_key)
        expires = int(self.now()) + SLOT_SECONDS
        sig = self.sign(["PUT", object_key, content_type, str(size_bytes), str(expires)])
        encoded = base64.urlsafe_b64encode(object_key.encode()).rstrip(b"=").decode()
        query = urlencode({"ct": content_type, "size": str(size_bytes), "expires": str(expires), "sig": sig})
        return UploadSlot(upload_url=f"{self.public_base_url}/v1/storage/objects/{encoded}?{query}",
                          expires_at=datetime.fromtimestamp(expires, UTC))

    def accept_upload(self, encoded_key: str, params: dict[str, str], content_type: str, body: BinaryIO) -> tuple[str, int]:
        """The "bucket" endpoint: checks the signature, expiry and content type, then stores at most `size` bytes."""
        try:
            padded = encoded_key + "=" * (-len(encoded_key) % 4)
            object_key = base64.urlsafe_b64decode(padded.encode()).decode()
        except ValueError as e:
            raise InvalidUpload(403, "Upload link is not valid", "invalid-signature") from e
        ct, size, expires, sig = (params.get(k, "") for k in ("ct", "size", "expires", "sig"))
        if not (ct and size.isdigit() and expires.isdigit() and sig) or not self.verify(["PUT", object_key, ct, size, expires], sig):
            raise InvalidUpload(403, "Upload link is not valid", "invalid-signature")
        if int(expires) < int(self.now()):
            raise InvalidUpload(403, "Upload link has expired", "expired")
        if content_type.split(";")[0].strip() != ct:
            raise InvalidUpload(400, f"Content-Type must be {ct}", "content-type")
        return object_key, self.write(object_key, body, int(size))

    def write(self, object_key: str, body: BinaryIO, max_bytes: int) -> int:
        """Writes to a temporary file, enforcing the size limit, then moves it into place."""
        target = self.path_for(object_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_name(f"{target.name}.{secrets.token_hex(6)}.part")
        total = 0
        try:
            with temp.open("xb") as out:
                while chunk := body.read(CHUNK):
                    total += len(chunk)
                    if total > max_bytes:
                        raise InvalidUpload(413, "File is larger than the upload slot allows", "too-large")
                    out.write(chunk)
            temp.replace(target)
            return total
        finally:
            temp.unlink(missing_ok=True)

    def stat(self, object_key: str) -> StoredObject | None:
        chunks = self.read(object_key)
        return None if chunks is None else _hash_stream(chunks)

    def read(self, object_key: str) -> Iterator[bytes] | None:
        path = self.path_for(object_key)
        if not path.is_file():
            return None

        def chunks() -> Iterator[bytes]:
            with path.open("rb") as f:
                while chunk := f.read(CHUNK):
                    yield chunk

        return chunks()

    def put(self, object_key: str, content_type: str, data: bytes) -> None:
        self.write(object_key, io.BytesIO(data), len(data))

    def delete(self, object_key: str) -> None:
        self.path_for(object_key).unlink(missing_ok=True)

    # Each part is an ordinary object at <key>.parts/<upload id>/<n>, sent through the same signed link as any file.
    def _parts_key(self, object_key: str, upload_id: str) -> str:
        if not re.fullmatch(r"[a-f0-9]{32}", upload_id):
            raise InvalidUpload(400, "Invalid upload id")
        return f"{object_key}.parts/{upload_id}"

    def _parts_dir(self, object_key: str, upload_id: str) -> Path:
        folder = self.path_for(self._parts_key(object_key, upload_id))
        if not folder.is_dir():
            raise upload_gone()
        return folder

    def start_multipart(self, object_key: str, content_type: str) -> str:
        upload_id = secrets.token_hex(16)
        self.path_for(self._parts_key(object_key, upload_id)).mkdir(parents=True)
        return upload_id

    def create_part_slot(self, object_key: str, upload_id: str, number: int, size_bytes: int) -> UploadSlot:
        return self.create_upload_slot(f"{self._parts_key(object_key, upload_id)}/{number}", PART_CONTENT_TYPE, size_bytes)

    def list_parts(self, object_key: str, upload_id: str) -> list[StoredPart]:
        folder = self._parts_dir(object_key, upload_id)
        numbers = sorted(int(f.name) for f in folder.iterdir() if re.fullmatch(r"[0-9]{1,5}", f.name))  # skips half-written files
        return [StoredPart(n, (folder / str(n)).stat().st_size, "") for n in numbers]

    def complete_multipart(self, object_key: str, upload_id: str, parts: list[StoredPart]) -> None:
        """Joins the parts, in order, into the object; then removes them."""
        folder = self._parts_dir(object_key, upload_id)
        target = self.path_for(object_key)
        temp = target.with_name(f"{target.name}.{secrets.token_hex(6)}.part")
        try:
            with temp.open("xb") as out:
                for part in sorted(parts, key=lambda p: p.number):
                    with (folder / str(part.number)).open("rb") as f:
                        shutil.copyfileobj(f, out, CHUNK)
            temp.replace(target)
        finally:
            temp.unlink(missing_ok=True)
        shutil.rmtree(folder, ignore_errors=True)

    def abort_multipart(self, object_key: str, upload_id: str) -> None:
        shutil.rmtree(self.path_for(self._parts_key(object_key, upload_id)), ignore_errors=True)


def _enc(value: str) -> str:
    return quote(value, safe="-_.~")


# One per process: storage_from_env() may build the adapter anew for each request.
BREAKER = CircuitBreaker("File storage")


class S3Storage:
    """S3 pre-signed URLs with AWS Signature V4 (standard library only, no SDK)."""

    provider = "s3"

    def __init__(self, bucket: str, region: str, access_key_id: str, secret_access_key: str,
                 endpoint: str | None = None, force_path_style: bool = False,
                 now: Callable[[], datetime] = lambda: datetime.now(UTC), breaker: CircuitBreaker = BREAKER):
        self.bucket, self.region = bucket, region
        self.access_key_id, self.secret_access_key = access_key_id, secret_access_key
        self.endpoint = urlparse(endpoint or f"https://s3.{region}.amazonaws.com")
        self.force_path_style, self.now, self.breaker = force_path_style, now, breaker

    def presign(self, method: str, object_key: str, expires: int, headers: dict[str, str] | None = None,
                params: dict[str, str] | None = None) -> str:
        if not _valid_key(object_key):
            raise ValueError("Invalid object key")
        key_path = "/".join(_enc(p) for p in object_key.split("/"))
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
            **(params or {}),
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
        # Type and size are signed: storage refuses anything else (clients send Content-Length by themselves).
        url = self.presign("PUT", object_key, SLOT_SECONDS, {"content-type": content_type, "content-length": str(size_bytes)})
        return UploadSlot(upload_url=url, expires_at=self.now() + timedelta(seconds=SLOT_SECONDS))

    def _open(self, method: str, object_key: str, data: bytes | None = None, content_type: str | None = None,
              params: dict[str, str] | None = None, timeout: int = 30):
        # The URL is built here from the configured endpoint (http or https), never from user input.
        headers = {"content-type": content_type} if content_type else {}
        request = urllib.request.Request(self.presign(method, object_key, 60, headers, params), data=data, headers=headers, method=method)  # noqa: S310
        try:
            return self.breaker.run(lambda: urllib.request.urlopen(request, timeout=timeout),  # noqa: S310
                                    counts=lambda e: not isinstance(e, urllib.error.HTTPError) or unwell(e.code))
        except CircuitOpen as e:
            raise StorageError("File storage did not respond") from e
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if params and b"NoSuchUpload" in e.read(2000):
                raise upload_gone() from e
            raise StorageError(f"The storage service returned {e.code}.") from e
        except OSError as e:
            raise StorageError("File storage did not respond") from e

    def read(self, object_key: str) -> Iterator[bytes] | None:
        response = self._open("GET", object_key)
        if response is None:
            return None

        def chunks() -> Iterator[bytes]:
            with response:
                while chunk := response.read(CHUNK):
                    yield chunk

        return chunks()

    def stat(self, object_key: str) -> StoredObject | None:
        """Streams the object once to measure it and compute its SHA-256 (files are at most 25 MB)."""
        chunks = self.read(object_key)
        return None if chunks is None else _hash_stream(chunks)

    def put(self, object_key: str, content_type: str, data: bytes) -> None:
        response = self._open("PUT", object_key, data, content_type)
        if response is None:
            raise StorageError("The storage service returned 404.")
        response.close()

    def delete(self, object_key: str) -> None:
        response = self._open("DELETE", object_key)
        if response is not None:
            response.close()

    def _call(self, method: str, object_key: str, params: dict[str, str], data: bytes | None = None, content_type: str | None = None) -> str:
        """The multipart control calls. CompleteMultipartUpload can answer 200 with an error inside."""
        response = self._open(method, object_key, data, content_type, params, timeout=120)
        if response is None:
            raise upload_gone()
        try:
            with response:
                text = response.read().decode("utf-8", "replace")
        except (OSError, HTTPException) as e:
            raise StorageError("File storage did not respond") from e
        if "<Error>" in text:
            raise upload_gone() if "NoSuchUpload" in text else StorageError("The storage service could not do this.")
        return text

    def start_multipart(self, object_key: str, content_type: str) -> str:
        found = re.search(r"<UploadId>([^<]+)</UploadId>", self._call("POST", object_key, {"uploads": ""}, b"", content_type))
        if not found:
            raise StorageError("The storage service gave no upload id.")
        return found[1]

    def create_part_slot(self, object_key: str, upload_id: str, number: int, size_bytes: int) -> UploadSlot:
        url = self.presign("PUT", object_key, SLOT_SECONDS, {"content-length": str(size_bytes)}, {"partNumber": str(number), "uploadId": upload_id})
        return UploadSlot(upload_url=url, expires_at=self.now() + timedelta(seconds=SLOT_SECONDS))

    def list_parts(self, object_key: str, upload_id: str) -> list[StoredPart]:
        """At most 40 parts for a 200 MB file, so one page."""
        parts = []
        for block in re.findall(r"<Part>(.*?)</Part>", self._call("GET", object_key, {"uploadId": upload_id, "max-parts": "1000"}), re.DOTALL):
            n, size, etag = (re.search(rf"<{tag}>([^<]+)</{tag}>", block) for tag in ("PartNumber", "Size", "ETag"))
            if n and size and etag:
                parts.append(StoredPart(int(n[1]), int(size[1]), html.unescape(etag[1])))
        return sorted(parts, key=lambda p: p.number)

    def complete_multipart(self, object_key: str, upload_id: str, parts: list[StoredPart]) -> None:
        body = "".join(f"<Part><PartNumber>{p.number}</PartNumber><ETag>{html.escape(p.etag)}</ETag></Part>" for p in sorted(parts, key=lambda p: p.number))
        self._call("POST", object_key, {"uploadId": upload_id}, f"<CompleteMultipartUpload>{body}</CompleteMultipartUpload>".encode(), "application/xml")

    def abort_multipart(self, object_key: str, upload_id: str) -> None:
        try:
            self._call("DELETE", object_key, {"uploadId": upload_id})
        except InvalidUpload:
            pass  # it is gone already


def storage_from_env() -> ObjectStorage:
    provider = os.environ.get("OBJECT_STORAGE_PROVIDER", "none")
    if provider == "local":
        return LocalDiskStorage(
            os.environ.get("OBJECT_STORAGE_LOCAL_DIR", "./data/objects"),
            os.environ.get("PUBLIC_API_URL", f"http://localhost:{os.environ.get('PORT', '8084')}"),
            os.environ.get("OBJECT_STORAGE_SIGNING_KEY") or None,
        )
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
        raise RuntimeError(f'OBJECT_STORAGE_PROVIDER must be "local", "s3" or "none", got "{provider}"')
    return NotConfiguredStorage()
