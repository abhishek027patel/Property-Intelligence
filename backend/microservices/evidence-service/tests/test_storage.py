import hashlib
import io
from datetime import UTC, datetime
from urllib.parse import parse_qs, urlparse

import pytest
from app.storage import InvalidUpload, LocalDiskStorage, NotConfiguredStorage, S3Storage, StoredObject, storage_from_env

EXAMPLE = dict(bucket="examplebucket", region="us-east-1", access_key_id="AKIAIOSFODNN7EXAMPLE",
               secret_access_key="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", endpoint="https://s3.amazonaws.com",
               now=lambda: datetime(2013, 5, 24, tzinfo=UTC))


def test_presign_matches_aws_published_example():
    url = urlparse(S3Storage(**EXAMPLE).presign("GET", "test.txt", 86400))
    assert url.netloc == "examplebucket.s3.amazonaws.com"
    assert parse_qs(url.query)["X-Amz-Signature"] == ["aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"]


def test_upload_slot_signs_content_type_and_supports_path_style():
    s3 = S3Storage(**{**EXAMPLE, "endpoint": "http://minio:9000", "force_path_style": True})
    url = urlparse(s3.create_upload_slot("jobs/J/evidence/E1", "image/jpeg", 10).upload_url)
    assert url.netloc == "minio:9000" and url.path == "/examplebucket/jobs/J/evidence/E1"
    assert parse_qs(url.query)["X-Amz-SignedHeaders"] == ["content-length;content-type;host"]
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


def _params(url: str) -> tuple[str, dict[str, str]]:
    parsed = urlparse(url)
    return parsed.path.rsplit("/", 1)[1], {k: v[0] for k, v in parse_qs(parsed.query).items()}


def test_local_upload_link_round_trip_and_integrity(tmp_path):
    clock = [1_000_000.0]
    store = LocalDiskStorage(str(tmp_path), "http://api.test/", "k" * 32, now=lambda: clock[0])
    slot = store.create_upload_slot("jobs/J1/evidence/E1", "image/jpeg", 5)
    assert slot.upload_url.startswith("http://api.test/v1/storage/objects/")
    key, params = _params(slot.upload_url)
    assert store.accept_upload(key, params, "image/jpeg", io.BytesIO(b"hello")) == ("jobs/J1/evidence/E1", 5)
    stat = store.stat("jobs/J1/evidence/E1")
    assert stat == StoredObject(5, hashlib.sha256(b"hello").hexdigest())
    assert b"".join(store.read("jobs/J1/evidence/E1")) == b"hello"
    store.delete("jobs/J1/evidence/E1")
    assert store.stat("jobs/J1/evidence/E1") is None


def test_local_upload_link_refuses_tampering_expiry_wrong_type_and_oversize(tmp_path):
    clock = [1_000_000.0]
    store = LocalDiskStorage(str(tmp_path), "http://api.test", "k" * 32, now=lambda: clock[0])
    key, params = _params(store.create_upload_slot("jobs/J1/evidence/E2", "image/jpeg", 3).upload_url)

    def status(**changes):
        try:
            store.accept_upload(changes.pop("key", key), {**params, **changes.pop("params", {})}, changes.pop("ct", "image/jpeg"),
                                io.BytesIO(changes.pop("body", b"abc")))
            return 201
        except InvalidUpload as e:
            return e.status

    assert status(params={"size": "300000"}) == 403  # changed size: signature no longer matches
    assert status(ct="image/png") == 400
    assert status(body=b"abcd") == 413
    assert list(tmp_path.rglob("*.part")) == []  # no partial files left behind
    clock[0] += 16 * 60
    assert status() == 403  # expired


def test_local_keys_cannot_escape_the_storage_folder(tmp_path):
    store = LocalDiskStorage(str(tmp_path), "http://api.test", None)
    for bad in ["../etc/passwd", "jobs/../../x", "/abs", "a//b", "jobs/J1/évidence"]:
        with pytest.raises(InvalidUpload):
            store.path_for(bad)
