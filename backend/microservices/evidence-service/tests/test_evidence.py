from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import main
from app.db import make_sessionmaker
from app.storage import UploadSlot

BODY = {"jobId": "JOB-2042", "checklistItemId": "STR-01", "fileName": "wall.jpg", "contentType": "image/jpeg", "sizeBytes": 1000, "sha256": "a" * 64}


class FakeStorage:
    def create_upload_slot(self, object_key, content_type, size_bytes):
        return UploadSlot(upload_url=f"https://storage.test/{object_key}", expires_at=datetime.now(timezone.utc) + timedelta(minutes=15))


@pytest.fixture()
def client(tmp_path):
    sessions = make_sessionmaker(f"sqlite:///{tmp_path}/test.db")

    def session_override():
        with sessions() as s:
            yield s

    main.app.dependency_overrides[main.get_session] = session_override
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


def test_not_configured_storage_returns_503(client):
    res = client.post("/v1/evidence/uploads", json=BODY)
    assert res.status_code == 503
    assert "not configured" in res.json()["title"]


def test_validation_rejects_bad_hash_and_type(client):
    assert client.post("/v1/evidence/uploads", json={**BODY, "sha256": "xyz"}).status_code == 422
    assert client.post("/v1/evidence/uploads", json={**BODY, "contentType": "application/zip"}).status_code == 422


def test_upload_then_complete_checks_integrity(client):
    main.app.dependency_overrides[main.get_storage] = lambda: FakeStorage()
    res = client.post("/v1/evidence/uploads", json=BODY, headers={"X-Actor-Id": "INS-03"})
    assert res.status_code == 201
    evidence_id = res.json()["evidenceId"]
    assert res.json()["uploadUrl"].startswith("https://storage.test/jobs/JOB-2042/")

    assert client.post(f"/v1/evidence/{evidence_id}/complete", json={"sha256": "b" * 64}).status_code == 409
    done = client.post(f"/v1/evidence/{evidence_id}/complete", json={"sha256": "a" * 64})
    assert done.status_code == 200
    assert done.json()["status"] == "STORED"
    assert done.json()["verification"] == "EVIDENCE_RECORDED"
    assert done.json()["capturedBy"] == "INS-03"


def test_unknown_evidence_is_404(client):
    assert client.get("/v1/evidence/EV-missing").status_code == 404
