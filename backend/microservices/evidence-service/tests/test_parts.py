"""Large files in parts, thumbnails, and the clean-up of uploads nobody finished."""
import hashlib
import io
import json
import sqlite3
import urllib.error
from datetime import timedelta
from urllib.parse import parse_qs, urlparse

import pytest
from app import main
from app.breaker import CircuitBreaker
from app.cleanup import clear_unfinished
from app.db import Evidence, make_sessionmaker, utcnow
from app.parts import PART_BYTES, missing_parts, part_count, part_size
from app.storage import InvalidUpload, S3Storage, StorageError, StoredPart
from app.uploads import scan_unavailable
from sqlalchemy import update

from .test_evidence import BODY, INSPECTOR, OTHER_INSPECTOR, QA, Scan, env, upload  # noqa: F401

VIDEO = b"\0\0\0\x18ftypisom" + b"v" * (PART_BYTES + 1000)
CLIP = {**BODY, "fileName": "tap.mp4", "contentType": "video/mp4", "sizeBytes": len(VIDEO), "sha256": hashlib.sha256(VIDEO).hexdigest(), "resumable": True}
SMALL = b"\xff\xd8\xff\xe0" + b"small" * 40


def put(client, link: dict, data: bytes) -> int:
    url = urlparse(link["uploadUrl"])
    return client.put(f"{url.path}?{url.query}", content=data, headers={"content-type": link["contentType"]}).status_code


def start(client, **more) -> str:
    res = client.post("/v1/evidence/uploads", json={**CLIP, **more}, headers=INSPECTOR)
    assert res.status_code == 201 and res.json()["uploadUrl"] is None and res.json()["parts"] == {"partSize": PART_BYTES, "partCount": 2}
    return f"/v1/evidence/{res.json()['evidenceId']}"


def send_all(client, at: str, data: bytes = VIDEO) -> None:
    for n in (2, 1):  # in any order
        link = client.post(f"{at}/parts/{n}", headers=INSPECTOR).json()
        assert put(client, link, data[(n - 1) * PART_BYTES:n * PART_BYTES]) == 201


def test_part_numbers():
    assert (part_count(1), part_count(PART_BYTES), part_count(PART_BYTES + 1)) == (1, 1, 2)
    assert (part_size(PART_BYTES + 1, 1), part_size(PART_BYTES + 1, 2), part_size(PART_BYTES + 1, 3), part_size(5, 0)) == (PART_BYTES, 1, None, None)
    assert missing_parts(PART_BYTES * 2 + 1, {1: PART_BYTES, 2: 7}) == [2, 3]


def test_a_large_file_goes_up_in_parts_and_can_be_resumed(env):  # noqa: F811
    client, sessions = env
    at = start(client)
    assert client.get(f"{at}/parts", headers=OTHER_INSPECTOR).status_code == 404
    first = client.post(f"{at}/parts/1", headers=INSPECTOR).json()
    assert put(client, first, VIDEO[:PART_BYTES]) == 201
    state = client.get(f"{at}/parts", headers=INSPECTOR).json()
    assert state["uploaded"] == [{"partNumber": 1, "sizeBytes": PART_BYTES}] and state["missing"] == [2]
    wait = client.post(f"{at}/complete", headers=INSPECTOR)
    assert wait.status_code == 409 and "part(s) 2" in wait.json()["detail"]
    for wrong in ("0", "3", "x"):
        assert client.post(f"{at}/parts/{wrong}", headers=INSPECTOR).status_code == 422
    assert put(client, client.post(f"{at}/parts/2", headers=INSPECTOR).json(), VIDEO[PART_BYTES:]) == 201
    done = client.post(f"{at}/complete", headers=INSPECTOR)
    assert done.status_code == 200 and done.json()["status"] == "STORED" and done.json()["joined"] is True
    assert client.get(f"{at}/content", headers=QA).content == VIDEO
    assert client.get(f"{at}/parts", headers=INSPECTOR).json()["missing"] == []
    assert client.post(f"{at}/parts/1", headers=INSPECTOR).status_code == 409
    ordinary = upload(client)
    assert client.get(f"/v1/evidence/{ordinary}/parts", headers=INSPECTOR).status_code == 409


def test_a_check_that_did_not_finish_does_not_need_the_parts_again(env):  # noqa: F811
    client, _ = env
    at = start(client)
    send_all(client, at)
    main.app.dependency_overrides[main.get_scanner] = lambda: Scan(scan_unavailable())
    assert client.post(f"{at}/complete", headers=INSPECTOR).status_code == 503

    class Reads(Scan):
        def scan(self, data):
            assert b"".join(data) == VIDEO  # piece by piece, and all of it
            return None

    main.app.dependency_overrides[main.get_scanner] = lambda: Reads(None)
    assert client.post(f"{at}/complete", headers=INSPECTOR).json()["status"] == "STORED"


def test_a_scanner_that_stopped_early_never_means_clean(env):  # noqa: F811
    client, _ = env
    at = start(client)
    send_all(client, at)
    main.app.dependency_overrides[main.get_scanner] = lambda: Scan(None)  # answers without reading the file
    assert client.post(f"{at}/complete", headers=INSPECTOR).status_code == 503


def test_a_joined_file_that_is_wrong_is_refused(env):  # noqa: F811
    client, _ = env
    page = b"<html>" + b"x" * (len(VIDEO) - 6)
    at = start(client, sha256=hashlib.sha256(page).hexdigest())
    send_all(client, at, page)
    assert client.post(f"{at}/complete", headers=INSPECTOR).json()["type"].endswith("/file-refused")
    assert client.get(f"{at}/parts", headers=INSPECTOR).json()["refusal"]
    other = start(client, sha256="b" * 64)
    send_all(client, other)
    assert client.post(f"{other}/complete", headers=INSPECTOR).json()["type"].endswith("/integrity-check-failed")


def test_thumbnails(env):  # noqa: F811
    client, _ = env
    at = f"/v1/evidence/{upload(client)}"
    client.post(f"{at}/complete", headers=INSPECTOR)
    small = {"sizeBytes": len(SMALL), "sha256": hashlib.sha256(SMALL).hexdigest()}
    assert client.post(f"{at}/thumbnail", json=small, headers=QA).status_code == 403
    assert client.post(f"{at}/thumbnail/complete", headers=INSPECTOR).status_code == 409
    link = client.post(f"{at}/thumbnail", json=small, headers=INSPECTOR).json()
    assert client.post(f"{at}/thumbnail/complete", headers=INSPECTOR).status_code == 409  # not there yet
    put(client, link, b"x" * len(SMALL))
    assert client.post(f"{at}/thumbnail/complete", headers=INSPECTOR).json()["type"].endswith("/invalid-thumbnail")
    assert client.get(f"{at}/content?variant=thumb", headers=QA).headers["x-evidence-variant"] == "full"
    put(client, client.post(f"{at}/thumbnail", json=small, headers=INSPECTOR).json(), SMALL)
    for _ in range(2):
        assert client.post(f"{at}/thumbnail/complete", headers=INSPECTOR).json()["thumbnail"]["status"] == "STORED"
    opened = client.get(f"{at}/content?variant=thumb", headers=QA)
    assert opened.content == SMALL and opened.headers["x-evidence-variant"] == "thumb" and "X-Audit-Detail" not in opened.headers
    assert client.post(f"{at}/thumbnail", json=small, headers=INSPECTOR).status_code == 409


def test_uploads_nobody_finished_are_deleted_after_a_week(env):  # noqa: F811
    client, sessions = env
    storage = main.app.dependency_overrides[main.get_storage]()
    done, left, clip = upload(client), upload(client), start(client)
    client.post(f"/v1/evidence/{done}/complete", headers=INSPECTOR)
    put(client, client.post(f"{clip}/parts/2", headers=INSPECTOR).json(), VIDEO[PART_BYTES:])
    with sessions() as s:
        assert clear_unfinished(s, storage) == 0  # started today
        s.execute(update(Evidence).values(created_at=utcnow() - timedelta(days=8)))
        s.commit()
        assert clear_unfinished(s, storage) == 2
        assert clear_unfinished(s, storage) == 0
    assert client.get(f"/v1/evidence/{done}/content", headers=QA).status_code == 200
    assert "clearedAt" in client.get(f"/v1/evidence/{left}", headers=QA).json()
    assert client.post(f"/v1/evidence/{left}/complete", headers=INSPECTOR).status_code == 409
    gone = client.get(f"{clip}/parts", headers=INSPECTOR)
    assert gone.status_code == 409 and gone.json()["type"].endswith("/upload-gone")
    assert not [f for f in storage.root.rglob("*") if f.is_file() and not f.name.endswith(".checked")]


def test_a_failed_clean_up_is_tried_again(env):  # noqa: F811
    client, sessions = env
    storage = main.app.dependency_overrides[main.get_storage]()
    upload(client)

    class Away:
        provider = "local"

        def delete(self, _key):
            raise StorageError("away")

    with sessions() as s:
        s.execute(update(Evidence).values(created_at=utcnow() - timedelta(days=8)))
        s.commit()
        assert clear_unfinished(s, Away()) == 0
        assert clear_unfinished(s, storage) == 1


def test_a_database_from_before_gets_the_new_columns(tmp_path):
    with sqlite3.connect(tmp_path / "old.db") as db:
        db.execute("create table evidence (id varchar(60) primary key, job_id varchar(40), checklist_item_id varchar(40), file_name varchar(200), content_type varchar(60), size_bytes integer, "
                   "sha256 varchar(64), object_key varchar(300), status varchar(20), verification varchar(30), created_by varchar(120), created_at datetime, stored_at datetime)")
        db.execute("insert into evidence values ('EV-1','J','I','f','image/jpeg',1,'s','k','STORED','E','me','2026-12-01 00:00:00',null)")
    with make_sessionmaker(f"sqlite:///{tmp_path}/old.db")() as s:
        item = s.get(Evidence, "EV-1")
        assert item.version == 1 and item.thumbnail is None
        item.thumbnail = {"status": "STORED"}
        s.commit()
        assert item.version == 2


def test_s3_multipart(monkeypatch):
    asked, answers = [], []

    class Answer(io.BytesIO):
        pass

    def fake(request, timeout):
        url = urlparse(request.full_url)
        asked.append((request.method, {k: v[0] for k, v in parse_qs(url.query, keep_blank_values=True).items() if not k.startswith("X-Amz")}, request.data))
        a = answers.pop(0)
        if isinstance(a, int):
            raise urllib.error.HTTPError(request.full_url, a, "no", {}, io.BytesIO(b"<Error><Code>NoSuchUpload</Code></Error>" if a == 400 else b""))
        return Answer(a)

    monkeypatch.setattr("urllib.request.urlopen", fake)
    s3 = S3Storage("b", "auto", "a", "s", endpoint="https://s3.test", breaker=CircuitBreaker("t"))
    answers += [b"<X><UploadId>up/1+</UploadId></X>", b"<L><Part><PartNumber>2</PartNumber><Size>3</Size><ETag>&quot;b&quot;</ETag></Part><Part><PartNumber>1</PartNumber><Size>5</Size><ETag>&#34;a&#34;</ETag></Part></L>", b"<Ok/>"]
    upload_id = s3.start_multipart("k", "video/mp4")
    assert upload_id == "up/1+" and asked[-1][:2] == ("POST", {"uploads": ""})
    slot = parse_qs(urlparse(s3.create_part_slot("k", upload_id, 2, 3).upload_url).query)
    assert slot["partNumber"] == ["2"] and slot["X-Amz-SignedHeaders"] == ["content-length;host"]
    parts = s3.list_parts("k", upload_id)
    assert parts == [StoredPart(1, 5, '"a"'), StoredPart(2, 3, '"b"')]
    s3.complete_multipart("k", upload_id, parts)
    assert asked[-1][2].startswith(b"<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>&quot;a&quot;</ETag>")
    answers += [404, 400, b"<Error><Code>InternalError</Code></Error>", 404]
    for error in (InvalidUpload, InvalidUpload, StorageError):
        with pytest.raises(error):
            s3.list_parts("k", upload_id)
    s3.abort_multipart("k", upload_id)  # gone already: fine
    assert json.dumps(asked[-1][0]) == '"DELETE"'


def test_the_ai_photo_note_is_for_staff_and_never_upgrades_the_evidence(env, monkeypatch):  # noqa: F811
    client, _ = env
    at = upload(client)
    url, asked = f"/v1/admin/evidence/{at}/ai-check", []
    note = {"description": "A crack above the door.", "matchesItem": "yes", "quality": "usable", "visibleConcerns": [], "warnings": [], "promptVersion": "photo-check-v1", "provider": "p", "model": "m"}

    def other(peer, method, path, body=None, timeout=75):
        asked.append((peer, path, body))
        if peer == "inspection":
            raise main.internal_client.Refused(404, "not-found", "Not found", "No such item.")
        return note if method == "POST" else {}

    monkeypatch.setattr(main.internal_client, "call", other)
    assert client.post(url, headers=INSPECTOR).status_code == 403
    assert client.post(url, headers=QA).status_code == 404  # not stored yet
    client.post(f"/v1/evidence/{at}/complete", headers=INSPECTOR)
    made = client.post(url, headers=QA)
    assert made.status_code == 200 and made.json()["aiNote"]["quality"] == "usable" and made.json()["verification"] == "EVIDENCE_RECORDED"
    assert asked[-1][2]["item"] == {"label": "STR-01", "category": "Unknown", "observation": ""} and "X-Audit-Detail" in made.headers

    def closed(*_args, **_more):
        raise main.internal_client.Refused(503, "ai-not-released", "AI photo check is not released", "Check the photo by eye.")

    monkeypatch.setattr(main.internal_client, "call", closed)
    no = client.post(url, headers=QA)
    assert no.status_code == 503 and no.json()["title"] == "AI photo check is not released"
    clip = start(client)
    send_all(client, clip)
    client.post(f"{clip}/complete", headers=INSPECTOR)
    monkeypatch.setattr(main.internal_client, "call", other)
    assert client.post(clip.replace("/v1/", "/v1/admin/") + "/ai-check", headers=QA).status_code == 422  # a video
