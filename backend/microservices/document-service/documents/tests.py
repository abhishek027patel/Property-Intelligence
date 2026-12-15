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


SUPPORT_VECTORS = Path(__file__).resolve().parents[4] / "packages" / "domain" / "test" / "vectors" / "support.json"
ALICE = {"HTTP_X_ACTOR_ID": "alice", "HTTP_X_ACTOR_ROLE": "customer", "HTTP_X_ACTOR_NAME": "Alice"}
BOB = {"HTTP_X_ACTOR_ID": "bob", "HTTP_X_ACTOR_ROLE": "customer", "HTTP_X_ACTOR_NAME": "Bob"}
QA = {"HTTP_X_ACTOR_ID": "qa-1", "HTTP_X_ACTOR_ROLE": "qa", "HTTP_X_ACTOR_NAME": "QA One"}


class SupportApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        events.apply({"eventType": "InspectionScheduled", "payload": {"jobId": "JOB-1", "propertyId": "P1", "customerId": "alice", "payment": "PAID",
                                                                       "status": "DELIVERED"}})

    def open_dispute(self) -> str:
        res = self.client.post("/v1/me/cases", {"kind": "DISPUTE", "subject": "Missed damp", "text": "The report missed damp in the kitchen.",
                                                "jobId": "JOB-1"}, format="json", **ALICE)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json()["propertyId"], "P1")
        return res.json()["id"]

    def test_customers_see_only_their_own_cases_and_never_internal_notes(self):
        case_id = self.open_dispute()
        self.assertEqual(self.client.post("/v1/me/cases", {"kind": "DISPUTE", "subject": "Not mine", "text": "Someone else's inspection.", "jobId": "JOB-1"},
                                          format="json", **BOB).status_code, 404)
        self.assertEqual(self.client.get(f"/v1/me/cases/{case_id}", **BOB).status_code, 404)
        self.assertEqual(self.client.get("/v1/me/cases", **OPS).status_code, 403)
        self.client.post(f"/v1/admin/cases/{case_id}/messages", {"text": "Customer seems upset", "internal": True}, format="json", **OPS)
        self.client.post(f"/v1/admin/cases/{case_id}/messages", {"text": "We are looking into it."}, format="json", **OPS)
        mine = self.client.get(f"/v1/me/cases/{case_id}", **ALICE).json()
        self.assertEqual([m["text"] for m in mine["messages"]], ["The report missed damp in the kitchen.", "We are looking into it."])
        self.assertEqual(len(self.client.get(f"/v1/admin/cases/{case_id}", **OPS).json()["messages"]), 3)
        self.assertEqual(OutboxEvent.objects.filter(event_type="SupportCaseChanged").count(), 3)

    def test_staff_permissions(self):
        case_id = self.open_dispute()
        self.assertEqual(self.client.get("/v1/admin/cases", **INSPECTOR).status_code, 403)
        self.assertEqual(self.client.get("/v1/admin/cases", **QA).status_code, 200)
        self.assertEqual(self.client.put("/v1/admin/cases/x/stage", {"stage": "RESOLUTION"}, format="json", **QA).status_code, 403)
        self.assertEqual(self.client.get("/v1/admin/cases?kind=DISPUTE", **OPS).json()[0]["id"], case_id)
        self.assertEqual(self.client.get("/v1/admin/cases?kind=QUESTION", **OPS).json(), [])

    def test_a_refund_decision_asks_inspection_service_to_start_the_refund(self):
        case_id = self.open_dispute()
        for stage in ["EVIDENCE_COLLECTION", "PROVIDER_RESPONSE", "PLATFORM_REVIEW", "RESOLUTION"]:
            res = self.client.put(f"/v1/admin/cases/{case_id}/stage", {"stage": stage}, format="json", **OPS)
            self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(self.client.put(f"/v1/admin/cases/{case_id}/status", {"status": "RESOLVED"}, format="json", **OPS).status_code, 409)
        res = self.client.post(f"/v1/admin/cases/{case_id}/outcome", {"kind": "REFUND", "note": "Damp was visible on the day; refunding in full."},
                               format="json", **OPS)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["status"], "RESOLVED")
        decided = OutboxEvent.objects.get(event_type="DisputeRefundDecided")
        self.assertEqual(decided.payload["jobId"], "JOB-1")
        self.assertTrue(decided.payload["reason"].startswith(f"Dispute {case_id}:"))

    def test_no_refund_for_an_unpaid_job(self):
        case_id = self.open_dispute()
        events.apply({"eventType": "InspectionCancelled", "payload": {"jobId": "JOB-1", "propertyId": "P1", "customerId": "alice", "payment": "REFUNDED",
                                                                       "status": "CANCELLED"}})
        for stage in ["EVIDENCE_COLLECTION", "PROVIDER_RESPONSE", "PLATFORM_REVIEW", "RESOLUTION"]:
            self.client.put(f"/v1/admin/cases/{case_id}/stage", {"stage": stage}, format="json", **OPS)
        res = self.client.post(f"/v1/admin/cases/{case_id}/outcome", {"kind": "REFUND", "note": "Damp was visible on the day; refunding in full."},
                               format="json", **OPS)
        self.assertEqual(res.status_code, 409)
        self.assertIsNone(self.client.get(f"/v1/admin/cases/{case_id}", **OPS).json()["outcome"])
        self.assertFalse(OutboxEvent.objects.filter(event_type="DisputeRefundDecided").exists())


class SupportRuleCases(TestCase):
    """packages/domain/test/vectors/support.json: the TypeScript rules pass the same cases."""

    def test_vectors(self):
        from . import support_rules as r

        v = json.loads(SUPPORT_VECTORS.read_text())
        checks = {
            "newCase": lambda c: r.new_case(c["input"]),
            "addMessage": lambda c: r.add_message(c["case"], c["message"]),
            "setStatus": lambda c: r.set_status(c["case"], c["status"], c["at"]),
            "advanceStage": lambda c: r.advance_stage(c["case"], c["to"], c["at"]),
            "recordOutcome": lambda c: r.record_outcome(c["case"], c["outcome"], c["at"]),
            "customerView": lambda c: r.customer_view(c["case"]),
        }
        for rule, run in checks.items():
            for c in v[rule]:
                with self.subTest(f"{rule}: {c['name']}"):
                    self.assertEqual(run(c), c["expected"])
