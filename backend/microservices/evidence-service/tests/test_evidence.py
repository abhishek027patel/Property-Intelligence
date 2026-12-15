import hashlib
from urllib.parse import urlparse

import pytest
from app import events, main
from app.db import make_sessionmaker
from app.storage import LocalDiskStorage
from fastapi.testclient import TestClient

FILE = b"fake jpeg bytes"
BODY = {"jobId": "JOB-1", "checklistItemId": "STR-01", "fileName": "wall.jpg", "contentType": "image/jpeg",
        "sizeBytes": len(FILE), "sha256": hashlib.sha256(FILE).hexdigest()}

INSPECTOR = {"X-Actor-Id": "kc-user-7", "X-Actor-Role": "inspector"}
OTHER_INSPECTOR = {"X-Actor-Id": "kc-user-8", "X-Actor-Role": "inspector"}
QA = {"X-Actor-Id": "qa-1", "X-Actor-Role": "qa"}
CUSTOMER = {"X-Actor-Id": "cust-1", "X-Actor-Role": "customer"}
STRANGER = {"X-Actor-Id": "cust-2", "X-Actor-Role": "customer"}


def job_event(status: str) -> dict:
    return {"eventType": "InspectionScheduled", "payload": {"jobId": "JOB-1", "propertyId": "P1", "customerId": "cust-1",
                                                            "inspectorId": "INS-07", "status": status}}


@pytest.fixture()
def env(tmp_path):
    sessions = make_sessionmaker(f"sqlite:///{tmp_path}/test.db")
    storage = LocalDiskStorage(str(tmp_path / "objects"), "http://testserver", "k" * 32)

    def session_override():
        with sessions() as s:
            yield s

    main.app.dependency_overrides[main.get_session] = session_override
    main.app.dependency_overrides[main.get_storage] = lambda: storage
    with sessions() as s:
        # The copies this service keeps from inspection-service events.
        events.apply(s, {"eventType": "InspectorChanged", "payload": {"inspectorId": "INS-07", "userId": "kc-user-7"}})
        events.apply(s, job_event("IN_PROGRESS"))
    yield TestClient(main.app), sessions
    main.app.dependency_overrides.clear()


def upload(client: TestClient, headers=INSPECTOR, data: bytes = FILE) -> str:
    res = client.post("/v1/evidence/uploads", json=BODY, headers=headers)
    assert res.status_code == 201, res.text
    url = urlparse(res.json()["uploadUrl"])
    put = client.put(f"{url.path}?{url.query}", content=data, headers={"content-type": "image/jpeg"})
    assert put.status_code in (201, 413), put.text
    return res.json()["evidenceId"]


def test_sign_in_and_a_known_role_are_required(env):
    client, _ = env
    assert client.post("/v1/evidence/uploads", json=BODY).status_code == 401
    assert client.post("/v1/evidence/uploads", json=BODY, headers={"X-Actor-Id": "x", "X-Actor-Role": "hacker"}).status_code == 401
    assert client.post("/v1/evidence/uploads", json=BODY, headers=CUSTOMER).status_code == 403


def test_validation_rejects_bad_hash_and_type(env):
    client, _ = env
    assert client.post("/v1/evidence/uploads", json={**BODY, "sha256": "xyz"}, headers=INSPECTOR).status_code == 422
    assert client.post("/v1/evidence/uploads", json={**BODY, "contentType": "application/zip"}, headers=INSPECTOR).status_code == 422


def test_inspectors_work_only_on_their_own_jobs(env):
    client, _ = env
    assert client.post("/v1/evidence/uploads", json=BODY, headers=OTHER_INSPECTOR).status_code == 404
    assert client.post("/v1/evidence/uploads", json={**BODY, "jobId": "JOB-404"}, headers=QA).status_code == 404
    evidence_id = upload(client)
    assert client.get(f"/v1/evidence/{evidence_id}", headers=OTHER_INSPECTOR).status_code == 404
    assert client.get(f"/v1/evidence/{evidence_id}", headers=QA).status_code == 200


def test_complete_checks_the_stored_file(env):
    client, sessions = env
    res = client.post("/v1/evidence/uploads", json=BODY, headers=INSPECTOR)
    evidence_id = res.json()["evidenceId"]
    assert client.post(f"/v1/evidence/{evidence_id}/complete", headers=INSPECTOR).status_code == 409  # nothing uploaded yet

    tampered = upload(client, data=b"x" * len(FILE))
    assert client.post(f"/v1/evidence/{tampered}/complete", headers=INSPECTOR).json()["type"].endswith("/integrity-check-failed")

    good = upload(client)
    done = client.post(f"/v1/evidence/{good}/complete", headers=INSPECTOR)
    assert done.status_code == 200
    assert done.json()["status"] == "STORED" and done.json()["createdBy"] == "kc-user-7" and "storedAt" in done.json()
    assert client.post(f"/v1/evidence/{good}/complete", headers=INSPECTOR).status_code == 200  # idempotent

    with sessions() as s:
        from app.db import OutboxEvent

        stored = [e for e in s.query(OutboxEvent).all() if e.event_type == "EvidenceStored"]
    assert len(stored) == 1 and stored[0].payload["fileName"] == "wall.jpg" and stored[0].payload["checklistItemId"] == "STR-01"


def test_upload_links_refuse_oversize_and_tampering(env):
    client, _ = env
    res = client.post("/v1/evidence/uploads", json=BODY, headers=INSPECTOR)
    url = urlparse(res.json()["uploadUrl"])
    assert client.put(f"{url.path}?{url.query}", content=FILE + b"more", headers={"content-type": "image/jpeg"}).status_code == 413
    assert client.put(f"{url.path}?{url.query.replace('size=', 'size=9')}", content=FILE, headers={"content-type": "image/jpeg"}).status_code == 403


def test_files_for_staff_the_inspector_and_the_customer_after_delivery(env):
    client, sessions = env
    evidence_id = upload(client)
    client.post(f"/v1/evidence/{evidence_id}/complete", headers=INSPECTOR)
    content = f"/v1/evidence/{evidence_id}/content"
    assert client.get(content, headers=INSPECTOR).content == FILE
    assert client.get(content, headers=QA).headers["cache-control"] == "private, no-store"
    assert client.get(content, headers=CUSTOMER).status_code == 404  # not delivered yet
    with sessions() as s:
        events.apply(s, job_event("DELIVERED"))
    assert client.get(content, headers=CUSTOMER).content == FILE
    assert client.get(content, headers=STRANGER).status_code == 404


def test_job_evidence_for_qa(env):
    client, _ = env
    upload(client)
    assert client.get("/v1/admin/jobs/JOB-1/evidence", headers=INSPECTOR).status_code == 403
    items = client.get("/v1/admin/jobs/JOB-1/evidence", headers=QA).json()
    assert [i["checklistItemId"] for i in items] == ["STR-01"]


def test_not_configured_storage_returns_503(env):
    client, _ = env
    main.app.dependency_overrides[main.get_storage] = lambda: main.storage_from_env()
    assert client.post("/v1/evidence/uploads", json=BODY, headers=INSPECTOR).status_code == 503


def test_internal_privacy_erase_needs_the_token_and_unlinks_the_customer(env, monkeypatch):
    client, sessions = env
    url = "/internal/privacy/customers/cust-1/erase"
    monkeypatch.delenv("INTERNAL_TOKEN", raising=False)
    assert client.post(url, json={"requestId": "DEL-ABCDEF12"}).status_code == 503
    monkeypatch.setenv("INTERNAL_TOKEN", "secret")
    assert client.post(url, json={"requestId": "DEL-ABCDEF12"}, headers={"X-Internal-Token": "wrong"}).status_code == 403
    assert client.post(url, json={"requestId": "bad"}, headers={"X-Internal-Token": "secret"}).status_code == 422
    ok = {"X-Internal-Token": "secret"}
    assert client.post(url, json={"requestId": "DEL-ABCDEF12"}, headers=ok).json() == {"unlinked": 1}
    assert client.post(url, json={"requestId": "DEL-ABCDEF12"}, headers=ok).json() == {"unlinked": 0}
    assert client.get("/internal/privacy/customers/cust-1", headers=ok).json() == {}


def test_internal_integrations_report_the_storage_provider(env, monkeypatch):
    client, _ = env
    monkeypatch.setenv("INTERNAL_TOKEN", "secret")
    assert client.get("/internal/integrations").status_code == 403
    rows = client.get("/internal/integrations", headers={"X-Internal-Token": "secret"}).json()
    assert rows == [{"area": "File storage", "provider": "local", "configured": True, "detail": "This server's disk — back it up"}]


def test_storing_evidence_is_described_for_the_audit_log(env):
    import base64
    import json

    client, _ = env
    evidence_id = upload(client)
    done = client.post(f"/v1/evidence/{evidence_id}/complete", headers=INSPECTOR)
    raw = done.headers["X-Audit-Detail"]
    detail = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))
    assert detail["action"] == "Evidence stored"
    assert detail["entityId"] == evidence_id
    assert detail["after"] == {"status": "STORED", "sha256": BODY["sha256"], "jobId": "JOB-1"}
    assert "X-Audit-Detail" not in client.post(f"/v1/evidence/{evidence_id}/complete", headers=INSPECTOR).headers  # already stored: no change
