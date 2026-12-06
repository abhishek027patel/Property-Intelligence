from datetime import datetime, timezone
from urllib.parse import parse_qs, urlparse

import pytest

from app.storage import NotConfiguredStorage, S3Storage, storage_from_env

EXAMPLE = dict(bucket="examplebucket", region="us-east-1", access_key_id="AKIAIOSFODNN7EXAMPLE",
               secret_access_key="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", endpoint="https://s3.amazonaws.com",
               now=lambda: datetime(2013, 5, 24, tzinfo=timezone.utc))


def test_presign_matches_aws_published_example():
    url = urlparse(S3Storage(**EXAMPLE).presign("GET", "test.txt", 86400))
    assert url.netloc == "examplebucket.s3.amazonaws.com"
    assert parse_qs(url.query)["X-Amz-Signature"] == ["aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"]


def test_upload_slot_signs_content_type_and_supports_path_style():
    s3 = S3Storage(**{**EXAMPLE, "endpoint": "http://minio:9000", "force_path_style": True})
    url = urlparse(s3.create_upload_slot("jobs/J/evidence/E1", "image/jpeg", 10).upload_url)
    assert url.netloc == "minio:9000" and url.path == "/examplebucket/jobs/J/evidence/E1"
    assert parse_qs(url.query)["X-Amz-SignedHeaders"] == ["content-type;host"]
    with pytest.raises(ValueError):
        s3.presign("GET", "../x", 60)


def test_provider_is_chosen_from_environment(monkeypatch):
    monkeypatch.delenv("OBJECT_STORAGE_PROVIDER", raising=False)
    assert isinstance(storage_from_env(), NotConfiguredStorage)
    monkeypatch.setenv("OBJECT_STORAGE_PROVIDER", "s3")
    with pytest.raises(RuntimeError, match="OBJECT_STORAGE_BUCKET"):
        storage_from_env()
    for k, v in {"OBJECT_STORAGE_BUCKET": "b", "OBJECT_STORAGE_REGION": "auto", "OBJECT_STORAGE_ACCESS_KEY_ID": "a", "OBJECT_STORAGE_SECRET_ACCESS_KEY": "s",
                 "OBJECT_STORAGE_ENDPOINT": "https://acct.r2.cloudflarestorage.com"}.items():
        monkeypatch.setenv(k, v)
    assert isinstance(storage_from_env(), S3Storage)
