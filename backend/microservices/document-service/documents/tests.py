import hashlib
import io
import json
import tempfile
from pathlib import Path
from unittest import mock

from django.test import TestCase
from rest_framework.test import APIClient

from . import events, views
from .management.commands.kafka import relay_once
from .models import Document, OutboxEvent
from .rules import missing_documents, status_change_problem
from .storage import LocalDiskStorage

FILE = b"%PDF-1.4 sample deed"
BODY = {"type": "Sale deed", "fileName": "deed.pdf", "contentType": "application/pdf", "sizeBytes": len(FILE),
        "sha256": hashlib.sha256(FILE).hexdigest()}
OWNER = {"HTTP_X_ACTOR_ID": "alice", "HTTP_X_ACTOR_ROLE": "customer", "HTTP_X_ACTOR_NAME": "Alice"}
STRANGER = {"HTTP_X_ACTOR_ID": "bob", "HTTP_X_ACTOR_ROLE": "customer"}
OPS = {"HTTP_X_ACTOR_ID": "ops-1", "HTTP_X_ACTOR_ROLE": "operations", "HTTP_X_ACTOR_NAME": "Ops One"}
INSPECTOR = {"HTTP_X_ACTOR_ID": "ins-1", "HTTP_X_ACTOR_ROLE": "inspector"}
VECTORS = Path(__file__).resolve().parents[4] / "packages" / "domain" / "test" / "vectors" / "documents.json"


class DocumentApiTests(TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.storage = LocalDiskStorage(self.tmp.name, "http://api.test", "k" * 32)
        patcher = mock.patch.object(views, "get_storage", lambda: self.storage)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.tmp.cleanup)
        self.client = APIClient()
        events.apply({"eventType": "PropertyCreated", "payload": {"propertyId": "P1", "title": "2 BHK Apartment", "location": "Indore", "createdBy": "alice"}})

    def upload(self, data: bytes = FILE, **headers) -> str:
        res = self.client.post("/v1/properties/P1/documents/uploads", BODY, format="json", **(headers or OWNER))
        self.assertEqual(res.status_code, 201, res.content)
        doc_id = res.json()["documentId"]
        # The client PUTs to the signed link (served by evidence-service); here the file is written directly.
        self.storage.write(Document.objects.get(id=doc_id).object_key, io.BytesIO(data), len(data))
        return doc_id

    def test_sign_in_and_ownership(self):
        self.assertEqual(self.client.get("/v1/properties/P1/documents").status_code, 401)
        self.assertEqual(self.client.get("/v1/properties/P1/documents", **STRANGER).status_code, 404)
        self.assertEqual(self.client.post("/v1/properties/P1/documents/uploads", BODY, format="json", **STRANGER).status_code, 404)
        self.assertEqual(self.client.get("/v1/properties/P404/documents", **OPS).status_code, 404)
        self.assertEqual(self.client.get("/v1/properties/P1/documents", **OPS).status_code, 200)

    def test_upload_is_checked_against_the_stored_file(self):
        doc_id = self.upload(data=b"x" * len(FILE))
        res = self.client.post(f"/v1/documents/{doc_id}/complete", **OWNER)
        self.assertEqual(res.status_code, 422)
        self.assertTrue(res.json()["type"].endswith("/integrity-check-failed"))

        good = self.upload()
        done = self.client.post(f"/v1/documents/{good}/complete", **OWNER)
        self.assertEqual(done.status_code, 200)
        self.assertEqual(done.json()["source"], "Uploaded by you")
        listed = self.client.get("/v1/properties/P1/documents", **OWNER).json()
        self.assertEqual([d["type"] for d in listed["documents"]], ["Sale deed"])
        self.assertNotIn("Sale deed", [m["type"] for m in listed["missing"]])
        changed = OutboxEvent.objects.filter(event_type="DocumentChanged").last()
        self.assertEqual(changed.payload["customerView"]["type"], "Sale deed")

    def test_validation(self):
        bad = self.client.post("/v1/properties/P1/documents/uploads", {**BODY, "type": "Title guarantee"}, format="json", **OWNER)
        self.assertEqual(bad.status_code, 400)

    def test_staff_queue_and_status_rules(self):
        doc_id = self.upload()
        self.client.post(f"/v1/documents/{doc_id}/complete", **OWNER)
        self.assertEqual(self.client.get("/v1/admin/documents", **OWNER).status_code, 403)
        self.assertEqual(self.client.get("/v1/admin/documents", **INSPECTOR).status_code, 403)
        queue = self.client.get("/v1/admin/documents", **OPS).json()
        self.assertEqual(queue[0]["propertyTitle"], "2 BHK Apartment · Indore")

        url = f"/v1/admin/documents/{doc_id}/status"
        review = {"status": "PROFESSIONALLY_REVIEWED", "note": "Chain checked against registry copies"}
        self.assertEqual(self.client.put(url, review, format="json", **OPS).json()["type"].split("/")[-1], "invalid-status-change")
        res = self.client.put(url, {**review, "reviewer": "Advocate A"}, format="json", **OPS)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["notes"][-1]["author"], "Ops One")
        customer = self.client.get(f"/v1/documents/{doc_id}/content", **OWNER)
        self.assertEqual(b"".join(customer.streaming_content), FILE)
        self.assertEqual(customer["Cache-Control"], "private, no-store")
        self.assertEqual(self.client.get(f"/v1/documents/{doc_id}/content", **STRANGER).status_code, 404)

    def test_documents_follow_a_merge(self):
        doc_id = self.upload()
        events.apply({"eventType": "PropertiesMerged", "payload": {"from": "P1", "into": "P9", "intoTitle": "Flat"}})
        self.assertEqual(Document.objects.get(id=doc_id).property_id, "P9")

    def test_relay_publishes_in_order(self):
        self.upload()
        doc_id = self.upload()
        self.client.post(f"/v1/documents/{doc_id}/complete", **OWNER)
        sent: list[tuple[str, dict]] = []
        self.assertEqual(relay_once(lambda k, v: sent.append((k, json.loads(v)))), 1)
        self.assertEqual(sent[0][1]["producer"], "document-service")
        self.assertEqual(relay_once(lambda k, v: sent.append((k, v))), 0)


class SharedRuleCases(TestCase):
    """packages/domain/test/vectors/documents.json: the TypeScript rules pass the same cases."""

    def test_vectors(self):
        vectors = json.loads(VECTORS.read_text())
        for c in vectors["statusChangeProblem"]:
            with self.subTest(c["name"]):
                self.assertEqual(status_change_problem(c["doc"], c["to"], c["note"], c["reviewer"]), c["expected"])
        for c in vectors["missingDocuments"]:
            with self.subTest(c["name"]):
                self.assertEqual(missing_documents(c["docs"]), c["expected"])
