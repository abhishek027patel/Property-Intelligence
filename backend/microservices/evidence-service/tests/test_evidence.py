import hashlib
from urllib.parse import urlparse

import pytest
from app import events, main
from app.db import make_sessionmaker
from app.storage import LocalDiskStorage
from fastapi.testclient import TestClient

FILE = b"\xff\xd8\xff\xe0 a photo as far as its first bytes say"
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
    assert client.post("/v1/evidence/uploads", json={**BODY, "sha256": "xyz"}, headers=INSPECTOR).json()["errors"][0]["field"] == "sha256"
    assert client.post("/v1/evidence/uploads", json={**BODY, "contentType": "application/zip"}, headers=INSPECTOR).status_code == 400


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
    assert client.post(url, json={"requestId": "bad"}, headers={"X-Internal-Token": "secret"}).status_code == 400
    ok = {"X-Internal-Token": "secret"}
    assert client.post(url, json={"requestId": "DEL-ABCDEF12"}, headers=ok).json() == {"unlinked": 1}
    assert client.post(url, json={"requestId": "DEL-ABCDEF12"}, headers=ok).json() == {"unlinked": 0}
    assert client.get("/internal/privacy/customers/cust-1", headers=ok).json() == {}


def test_only_other_services_learn_where_a_finished_photo_is(env, monkeypatch):
    client, _ = env
    monkeypatch.setenv("INTERNAL_TOKEN", "secret")
    photo = upload(client)
    url, ok = f"/internal/evidence/{photo}/file", {"X-Internal-Token": "secret"}
    assert client.get(url, headers=ok).status_code == 404  # not checked yet
    assert client.post(f"/v1/evidence/{photo}/complete", headers=INSPECTOR).status_code == 200
    assert client.get(url, headers=QA).status_code == 403
    assert client.get(url, headers=ok).json()["contentType"] == "image/jpeg"
    assert client.get("/internal/evidence/EV-NONE/file", headers=ok).status_code == 404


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


def send(client: TestClient, data: bytes, **more) -> str:
    body = {**BODY, "sizeBytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), **more}
    res = client.post("/v1/evidence/uploads", json=body, headers=INSPECTOR)
    url = urlparse(res.json()["uploadUrl"])
    client.put(f"{url.path}?{url.query}", content=data, headers={"content-type": body["contentType"]})
    return res.json()["evidenceId"]


def test_a_file_that_is_not_what_it_says_is_refused_for_good(env):
    client, _ = env
    page = send(client, b"<html>not a photo, whatever it says</html>")
    for _ in range(2):
        no = client.post(f"/v1/evidence/{page}/complete", headers=INSPECTOR)
        assert no.status_code == 422 and no.json()["type"].endswith("/file-refused")
    assert client.get(f"/v1/evidence/{page}", headers=QA).json()["status"] == "REFUSED"
    heic = send(client, b"\x00\x00\x00\x18ftypheic and so on")  # phones mix up photo formats
    assert client.post(f"/v1/evidence/{heic}/complete", headers=INSPECTOR).json()["contentType"] == "image/heic"


class Scan:
    def __init__(self, answer):
        self.answer = answer

    def scan(self, _data):
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def test_a_virus_is_refused_and_a_check_that_did_not_finish_is_never_clean(env):
    from app.uploads import scan_unavailable

    client, _ = env
    evidence_id = send(client, FILE)
    main.app.dependency_overrides[main.get_scanner] = lambda: Scan(scan_unavailable())
    assert client.post(f"/v1/evidence/{evidence_id}/complete", headers=INSPECTOR).status_code == 503
    assert client.get(f"/v1/evidence/{evidence_id}", headers=QA).json()["status"] == "UPLOAD_PENDING"
    main.app.dependency_overrides[main.get_scanner] = lambda: Scan("Eicar-Test-Signature")
    assert "virus check found a problem" in client.post(f"/v1/evidence/{evidence_id}/complete", headers=INSPECTOR).json()["detail"]


def test_the_file_behind_a_used_link_cannot_be_replaced(env):
    client, _ = env
    res = client.post("/v1/evidence/uploads", json=BODY, headers=INSPECTOR)
    url, evidence_id = urlparse(res.json()["uploadUrl"]), res.json()["evidenceId"]
    client.put(f"{url.path}?{url.query}", content=FILE, headers={"content-type": "image/jpeg"})
    assert client.post(f"/v1/evidence/{evidence_id}/complete", headers=INSPECTOR).status_code == 200
    client.put(f"{url.path}?{url.query}", content=b"x" * len(FILE), headers={"content-type": "image/jpeg"})
    opened = client.get(f"/v1/evidence/{evidence_id}/content", headers=QA)
    assert opened.content == FILE and "X-Audit-Detail" in opened.headers
    assert "X-Audit-Detail" not in client.get(f"/v1/evidence/{evidence_id}/content", headers=INSPECTOR).headers


def test_clamav_answers():
    import socketserver
    import threading

    from app.breaker import CircuitBreaker
    from app.uploads import ClamAv, UploadRefused

    class Clamd(socketserver.BaseRequestHandler):
        answer = b"stream: OK\0"

        def handle(self):
            while b"\0\0\0\0" not in (self.request.recv(100_000) or b"\0\0\0\0"):
                pass
            self.request.sendall(self.answer)

    with socketserver.ThreadingTCPServer(("127.0.0.1", 0), Clamd) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        clam = ClamAv("127.0.0.1", server.server_address[1], timeout=5, breaker=CircuitBreaker("t"))
        assert clam.scan(b"abc") is None
        Clamd.answer = b"stream: Eicar FOUND\0"
        assert clam.scan(b"abc") == "Eicar"
        Clamd.answer = b"INSTREAM size limit exceeded. ERROR\0"
        with pytest.raises(UploadRefused):
            clam.scan(b"abc")
        server.shutdown()


def test_a_failing_consumer_starts_again():
    import threading

    from app.kafka import keep_running

    stop, runs = threading.Event(), []

    def work():
        runs.append(1)
        if len(runs) == 3:
            stop.set()
        raise RuntimeError("database away")

    keep_running(work, stop, pause=0)
    assert len(runs) == 3
