"""Object storage port (SSOT 52, 72). Media goes straight from the device to storage via a pre-signed URL."""
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol


@dataclass(frozen=True)
class UploadSlot:
    upload_url: str
    expires_at: datetime


class ObjectStorage(Protocol):
    def create_upload_slot(self, object_key: str, content_type: str, size_bytes: int) -> UploadSlot: ...


class StorageNotConfigured(Exception):
    pass


class NotConfiguredStorage:
    """Default until a provider (S3-compatible) and credentials are configured via environment variables."""

    def create_upload_slot(self, object_key: str, content_type: str, size_bytes: int) -> UploadSlot:
        raise StorageNotConfigured("Object storage is not configured")
