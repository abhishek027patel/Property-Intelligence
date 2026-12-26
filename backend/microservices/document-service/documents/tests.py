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
from .models import ConsentRecord, Document, OutboxEvent, PropertyView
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
    databases = "__all__"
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

    def test_unfinished_ones_are_deleted_after_a_week_and_finished_ones_stay(self):
        from datetime import timedelta

        from django.utils import timezone

        from .cleanup import clear_unfinished

        done, left = self.upload(), self.upload()
        self.client.post(f"/v1/documents/{done}/complete", **OWNER)
        self.assertEqual(clear_unfinished(self.storage), 0)
        Document.objects.update(uploaded_at=timezone.now() - timedelta(days=8))
        away = mock.Mock(provider="s3")
        away.delete.side_effect = OSError("away")
        with self.assertLogs("document-service.cleanup", "ERROR"):
            self.assertEqual(clear_unfinished(away), 0)
        self.assertEqual((clear_unfinished(self.storage), clear_unfinished(self.storage)), (1, 0))
        self.assertIsNotNone(Document.objects.get(id=left).cleared_at)
        self.assertEqual(self.client.get(f"/v1/documents/{done}/content", **OPS).status_code, 200)

    def test_ai_review_reaches_the_customer_only_after_a_person_accepts_it(self):
        from . import ai_views
        from .internal_client import Refused

        doc_id = self.upload()
        at = f"/v1/admin/documents/{doc_id}/ai-review"
        read = {"summary": "The deed records a sale in Indore in 2019.", "fields": [{"key": "seller", "label": "Seller", "value": "A. Shah", "page": 1, "quote": "A. Shah"}],
                "warnings": [], "promptVersion": "document-review-v1", "provider": "p", "model": "m"}
        asked = []

        def ai(peer, method, path, body=None, timeout=75):
            asked.append((method, body))
            return read if method == "POST" else {}

        with mock.patch.object(ai_views.internal_client, "call", side_effect=Refused(503, "ai-not-released", "AI document review is not released", "Review the document by hand.")):
            no = self.client.post(at, **OPS)
            self.assertEqual((no.status_code, no.json()["title"]), (503, "AI document review is not released"))
        with mock.patch.object(ai_views.internal_client, "call", side_effect=ai):
            self.assertEqual(self.client.post(at, **OWNER).status_code, 403)
            self.assertEqual(self.client.post(at, **OPS).status_code, 404)  # still uploading
            self.client.post(f"/v1/documents/{doc_id}/complete", **OWNER)
            self.assertEqual(self.client.put(at, {"decision": "accept"}, format="json", **OPS).status_code, 422)
            made = self.client.post(at, **OPS)
        self.assertEqual((made.status_code, made.json()["state"], asked[-1][1]["file"]["mediaType"]), (201, "AI_SUGGESTED", "application/pdf"))
        seen = lambda: self.client.get("/v1/properties/P1/documents", **OWNER).json()["documents"][0].get("aiSummary")  # noqa: E731
        self.assertIsNone(seen())
        self.assertEqual(self.client.put(at, {"decision": "maybe"}, format="json", **OPS).status_code, 400)
        done = self.client.put(at, {"decision": "accept", "fields": [{**read["fields"][0], "value": " Asha Shah "}]}, format="json", **OPS)
        self.assertEqual((done.status_code, done.json()["fields"][0]["value"], done.json()["reviewedBy"]), (200, "Asha Shah", "Ops One"))
        self.assertEqual(seen()["reviewedBy"], "Ops One")
        self.assertIn("aiSummary", OutboxEvent.objects.filter(event_type="DocumentChanged").last().payload["customerView"])
        self.assertEqual(self.client.put(at, {"decision": "accept"}, format="json", **OPS).status_code, 422)  # decided before

    def test_ai_review_rules(self):
        from .rules import customer_summary, review_decision_problem

        shared = json.loads(VECTORS.with_name("ai-help.json").read_text())
        for c in shared["decisions"]:
            with self.subTest(c["name"]):
                self.assertEqual(review_decision_problem(c["review"], c["decision"]), c["expected"])
        for c in shared["summaries"]:
            self.assertEqual(customer_summary(c["review"]), c["expected"])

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
    databases = "__all__"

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
    databases = "__all__"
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
    databases = "__all__"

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


PRIVACY_VECTORS = Path(__file__).resolve().parents[4] / "packages" / "domain" / "test" / "vectors" / "privacy.json"
PRIVACY_ADMIN = {"HTTP_X_ACTOR_ID": "sec-1", "HTTP_X_ACTOR_ROLE": "security_admin", "HTTP_X_ACTOR_NAME": "Sec One"}


class PrivacyApiTests(TestCase):
    """Consents, export and deletion (SSOT 57, 59). The other services' parts are mocked: peers.gather is their API."""
    databases = "__all__"

    def setUp(self):
        from . import privacy_views

        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.storage = LocalDiskStorage(self.tmp.name, "http://api.test", "k" * 32)
        for p in (mock.patch.object(views, "get_storage", lambda: self.storage),):
            p.start()
            self.addCleanup(p.stop)
        self.calls: list[tuple[str, str]] = []
        self.jobs = [{"id": "JOB-1", "customerId": "alice", "status": "DELIVERED", "payment": "PAID"}]

        def gather(method, customer_id, suffix="", body=None):
            self.calls.append((method, suffix))
            if method == "POST":
                return {"property": {"propertiesUnlinked": 1}, "inspection": {"jobsAnonymised": 1}, "evidence": {"unlinked": 0}, "ai": {"unlinked": 1}, "notifications": {"devicesErased": 1}}
            return {"property": {"properties": [{"id": "P1"}], "propertyIds": ["P1"]},
                    "inspection": {"bookings": [{"id": "JOB-1", "name": "Alice"}], "payments": [], "jobs": self.jobs}, "evidence": {}, "ai": {}, "notifications": {"devices": [{"id": "DEV-1"}]}}

        p = mock.patch.object(privacy_views.peers, "gather", gather)
        p.start()
        self.addCleanup(p.stop)
        self.client = APIClient()
        events.apply({"eventType": "PropertyCreated", "payload": {"propertyId": "P1", "title": "2 BHK", "location": "Indore", "createdBy": "alice"}})

    def test_consents_are_append_only_and_the_service_one_cannot_be_withdrawn(self):
        mine = self.client.get("/v1/me/privacy", **ALICE).json()
        self.assertTrue(mine["needsAcceptance"])
        self.assertIsNone(mine["deletionRequest"])
        self.assertEqual(self.client.post("/v1/me/consents", {"purpose": "service", "granted": False}, format="json", **ALICE).status_code, 422)
        self.assertEqual(self.client.post("/v1/me/consents", {"purpose": "nope", "granted": True}, format="json", **ALICE).status_code, 400)
        self.assertEqual(self.client.post("/v1/me/consents", {"purpose": "service", "granted": True}, format="json", **ALICE).status_code, 201)
        self.client.post("/v1/me/consents", {"purpose": "ai-training", "granted": True}, format="json", **ALICE)
        self.client.post("/v1/me/consents", {"purpose": "ai-training", "granted": False}, format="json", **ALICE)
        mine = self.client.get("/v1/me/privacy", **ALICE).json()
        self.assertFalse(mine["needsAcceptance"])
        self.assertFalse(mine["consents"]["ai-training"]["granted"])
        self.assertEqual(OutboxEvent.objects.filter(event_type="ConsentRecorded").count(), 3)
        self.assertEqual(self.client.get("/v1/me/privacy", **OPS).status_code, 403)

    def test_booking_acceptance_from_inspection_service_is_recorded(self):
        events.apply({"eventType": "PoliciesAccepted", "payload": {"customerId": "alice", "source": "intake", "at": "2026-12-01T10:00:00Z"}})
        self.assertFalse(self.client.get("/v1/me/privacy", **ALICE).json()["needsAcceptance"])

    def test_export_includes_the_other_services_parts(self):
        res = self.client.post("/v1/me/data-export", **ALICE)
        self.assertEqual(res.status_code, 200)
        self.assertIn("attachment", res["Content-Disposition"])
        body = json.loads(res.content)
        self.assertEqual(body["properties"], [{"id": "P1"}])
        self.assertEqual([b["id"] for b in body["bookings"]], ["JOB-1"])
        self.assertEqual(body["account"]["id"], "alice")

    def test_export_without_peers_is_503(self):
        from . import peers, privacy_views

        with mock.patch.object(privacy_views.peers, "gather", side_effect=peers.NotConfigured("SERVICE_URLS is not set")):
            self.assertEqual(self.client.post("/v1/me/data-export", **ALICE).status_code, 503)

    def test_deletion_waits_for_open_work_then_erases_everywhere(self):
        res = self.client.post("/v1/me/deletion-request", {"reason": "Bought elsewhere"}, format="json", **ALICE)
        self.assertEqual(res.status_code, 201, res.content)
        request_id = res.json()["id"]
        self.assertEqual(self.client.post("/v1/me/deletion-request", {}, format="json", **ALICE).status_code, 409)
        self.assertEqual(self.client.post("/v1/me/deletion-request", {"reason": 5}, format="json", **ALICE).status_code, 400)
        self.assertEqual(self.client.get("/v1/admin/privacy/requests", **ALICE).status_code, 403)
        self.assertEqual(self.client.get("/v1/admin/privacy/requests", **PRIVACY_ADMIN).json()[0]["id"], request_id)

        self.jobs[0] = {**self.jobs[0], "status": "IN_PROGRESS"}
        detail = self.client.get(f"/v1/admin/privacy/requests/{request_id}", **PRIVACY_ADMIN).json()
        self.assertTrue(detail["plan"]["holds"])
        held = self.client.post(f"/v1/admin/privacy/requests/{request_id}/complete", **PRIVACY_ADMIN)
        self.assertEqual(held.status_code, 409)
        self.assertNotIn(("POST", "/erase"), self.calls)

        self.jobs[0] = {**self.jobs[0], "status": "DELIVERED"}
        doc_id = self.client.post("/v1/properties/P1/documents/uploads", BODY, format="json", **OWNER).json()["documentId"]
        self.client.post("/v1/me/consents", {"purpose": "service", "granted": True}, format="json", **ALICE)
        done = self.client.post(f"/v1/admin/privacy/requests/{request_id}/complete", **PRIVACY_ADMIN)
        self.assertEqual(done.status_code, 200, done.content)
        self.assertIn("pi-customers", done.json()["nextStep"])
        self.assertEqual(done.json()["request"]["status"], "COMPLETED")
        self.assertIn(("POST", "/erase"), self.calls)
        pseudonym = f"deleted:{request_id}"
        self.assertEqual(Document.objects.get(id=doc_id).object_key, "")
        self.assertFalse(ConsentRecord.objects.filter(customer_id="alice").exists())
        self.assertTrue(ConsentRecord.objects.filter(customer_id=pseudonym).exists())
        self.assertEqual(PropertyView.objects.get(id="P1").created_by, pseudonym)
        self.assertTrue(OutboxEvent.objects.filter(event_type="CustomerDataDeleted").exists())
        self.assertEqual(self.client.post(f"/v1/admin/privacy/requests/{request_id}/complete", **PRIVACY_ADMIN).status_code, 409)

    @mock.patch.dict("os.environ", {"ACCOUNT_LIFECYCLE_ENABLED": "true"})
    def test_what_must_be_kept_is_put_away_before_anything_is_erased(self):
        from . import accounts

        told: list[tuple[str, dict]] = []

        def account_service(peer, method, path, body=None, timeout=75, theirs=False):
            told.append((path, body))
            if self.away and path == "/internal/archive":
                raise accounts.Refused(503, "service-unavailable", "This is not available right now", "")
            return {"connected": True, "removed": True, "problem": None}

        self.away = True
        with mock.patch.object(accounts.internal_client, "call", account_service):
            request_id = self.client.post("/v1/me/deletion-request", {}, format="json", **ALICE).json()["id"]
            self.assertEqual(self.client.get("/v1/me/privacy", **ALICE).json()["kept"], {"archiveDays": 365, "billingYears": 8})
            self.assertEqual(self.client.post(f"/v1/admin/privacy/requests/{request_id}/complete", **PRIVACY_ADMIN).status_code, 503)
            self.assertNotIn(("POST", "/erase"), self.calls)
            self.away = False
            done = self.client.post(f"/v1/admin/privacy/requests/{request_id}/complete", **PRIVACY_ADMIN)
        self.assertEqual(done.json()["request"]["signInRemovedBy"], "Automatic")
        self.assertIn("Nothing", done.json()["nextStep"])
        self.assertEqual([p for p, _ in told], ["/internal/accounts/asked", "/internal/archive", "/internal/archive", "/internal/deletions/finished"])
        self.assertEqual([b["jobId"] for b in told[2][1]["material"]["bookings"]], ["JOB-1"])

    def test_a_customer_can_cancel_an_open_request(self):
        self.client.post("/v1/me/deletion-request", {}, format="json", **ALICE)
        self.assertEqual(self.client.post("/v1/me/deletion-request/cancel", **ALICE).json()["status"], "CANCELLED")
        self.assertEqual(self.client.post("/v1/me/deletion-request/cancel", **ALICE).status_code, 404)


class PrivacyRuleCases(TestCase):
    """packages/domain/test/vectors/privacy.json: the TypeScript rules pass the same cases."""
    databases = "__all__"

    def test_vectors(self):
        from . import privacy_rules as r

        v = json.loads(PRIVACY_VECTORS.read_text())
        for c in v["consentChangeProblem"]:
            with self.subTest(f'{c["purpose"]} {c["granted"]}'):
                self.assertEqual(r.consent_change_problem(c["purpose"], c["granted"]), c["expected"])
        for c in v["deletionPlan"]:
            with self.subTest(c["name"]):
                self.assertEqual(r.deletion_plan(c["input"]), c["expected"])


SETTINGS_VECTORS = Path(__file__).resolve().parents[4] / "packages" / "domain" / "test" / "vectors" / "settings.json"
ADMIN = {"HTTP_X_ACTOR_ID": "adm-1", "HTTP_X_ACTOR_ROLE": "platform_admin", "HTTP_X_ACTOR_NAME": "Admin One"}


class SettingsApiTests(TestCase):
    databases = "__all__"
    def setUp(self):
        self.client = APIClient()

    def body(self, **changes):
        data = self.client.get("/v1/admin/settings", **ADMIN).json()
        return {"products": data["products"], "aiPrices": data["aiPrices"], "policies": data["policies"], **changes}

    def test_defaults_until_an_admin_saves(self):
        res = self.client.get("/v1/admin/settings", **ADMIN)
        self.assertEqual(res["ETag"], '"0"')
        self.assertEqual(res.json()["products"][0]["priceInr"], 8999)
        self.assertEqual(len(self.client.get("/v1/products", **ALICE).json()), 1)
        self.assertEqual(self.client.get("/v1/products").status_code, 401)
        self.assertEqual(self.client.get("/v1/admin/settings", **OPS).status_code, 403)

    def test_saving_needs_the_current_version_and_publishes_the_change(self):
        products = self.body()["products"]
        products[1] = {**products[1], "available": False}
        products[0] = {**products[0], "priceInr": 15900}
        body = self.body(products=products)
        self.assertEqual(self.client.put("/v1/admin/settings", body, format="json", **ADMIN).status_code, 412)
        saved = self.client.put("/v1/admin/settings", body, format="json", HTTP_IF_MATCH='"0"', **ADMIN)
        self.assertEqual(saved.status_code, 200, saved.content)
        self.assertEqual(saved["ETag"], '"1"')
        self.assertEqual(saved.json()["updatedBy"], "Admin One")
        self.assertEqual(self.client.put("/v1/admin/settings", body, format="json", HTTP_IF_MATCH='"0"', **ADMIN).status_code, 412)
        self.assertEqual([p["name"] for p in self.client.get("/v1/products", **ALICE).json()], ["Inspection + Report"])
        event = OutboxEvent.objects.get(event_type="SettingsChanged")
        self.assertEqual({k: event.payload["products"][0][k] for k in ("name", "priceInr", "available", "siteVisit")},
                         {"name": "Inspection + Report", "priceInr": 15900, "available": True, "siteVisit": True})

    def test_invalid_settings_are_explained(self):
        products = self.body()["products"]
        bad = self.body(products=[{**p, "available": False} for p in products])
        res = self.client.put("/v1/admin/settings", bad, format="json", HTTP_IF_MATCH='"0"', **ADMIN)
        self.assertEqual(res.status_code, 422)
        self.assertEqual(res.json()["detail"], "At least one product must be available.")
        empty = self.client.put("/v1/admin/settings", self.body(products=[]), format="json", HTTP_IF_MATCH='"0"', **ADMIN)
        self.assertEqual((empty.status_code, empty.json()["detail"]), (422, "Add at least one product."))

    def test_products_offers_cities_and_switches_are_saved_and_older_bodies_still_work(self):
        body = self.body()
        body["products"].append({"name": "Pre-handover check", "description": "A visit before you take possession.", "priceInr": 9900, "available": True,
                                 "siteVisit": True, "cityPrices": [{"city": " Pune ", "priceInr": 10900}]})
        body.update(offers=[{"id": "O1", "label": "Launch offer", "code": " launch10 ", "kind": "PERCENT", "value": 10, "products": [], "cities": [],
                             "validFrom": "2026-12-01", "validTo": None, "maxUses": 50, "active": True}],
                    cities=["Indore", "Pune"], announcement={"text": "Now in Pune.", "tone": "info", "active": True, "startsAt": None, "endsAt": None},
                    features={"assistant": False})
        res = self.client.put("/v1/admin/settings", body, format="json", HTTP_IF_MATCH='"0"', **ADMIN)
        self.assertEqual(res.status_code, 200, res.content)
        saved = res.json()
        self.assertEqual(saved["products"][2]["cityPrices"], [{"city": "Pune", "priceInr": 10900}])
        self.assertEqual((saved["offers"][0]["code"], saved["offers"][0]["validFrom"]), ("LAUNCH10", "2026-12-01T00:00:00.000Z"))
        self.assertEqual(saved["features"], {"bookings": True, "onlinePayments": True, "assistant": False, "documentUploads": True})
        # A client that only knows products, AI prices and policies leaves the rest as it was.
        older = {"products": [{k: p[k] for k in ("name", "priceInr", "description", "available")} for p in saved["products"]], "aiPrices": []}
        again = self.client.put("/v1/admin/settings", older, format="json", HTTP_IF_MATCH='"1"', **ADMIN).json()
        self.assertEqual((again["cities"], again["offers"][0]["id"], again["products"][2]["cityPrices"][0]["priceInr"]), (["Indore", "Pune"], "O1", 10900))
        self.assertEqual(len(self.client.get("/v1/products", **ALICE).json()), 2)

    def test_new_policy_versions_ask_customers_to_accept_again(self):
        self.client.post("/v1/me/consents", {"purpose": "service", "granted": True}, format="json", **ALICE)
        self.assertFalse(self.client.get("/v1/me/privacy", **ALICE).json()["needsAcceptance"])
        body = self.body(policies={"termsVersion": "2027-01", "privacyNoticeVersion": "2027-01", "reviewedByCounsel": True})
        self.assertEqual(self.client.put("/v1/admin/settings", body, format="json", HTTP_IF_MATCH='"0"', **ADMIN).status_code, 200)
        self.assertTrue(self.client.get("/v1/me/privacy", **ALICE).json()["needsAcceptance"])

    def test_a_home_added_a_moment_ago_is_known_before_its_event(self):
        from . import peers

        new = {"propertyId": "PI-NEW", "title": "2 BHK", "location": "Pune", "type": "Apartment", "createdBy": "alice"}
        with mock.patch.object(peers, "new_property", lambda id: new if id == "PI-NEW" else None):
            self.assertEqual(self.client.get("/v1/properties/PI-NEW/documents", **ALICE).status_code, 200)
            self.assertEqual(self.client.get("/v1/properties/PI-NEW/documents", **{**ALICE, "HTTP_X_ACTOR_ID": "bob"}).status_code, 404)
            self.assertEqual(self.client.get("/v1/properties/PI-404/documents", **ALICE).status_code, 404)

    def test_integrations_show_what_each_service_reports_and_who_did_not_answer(self):
        from . import peers, settings_views

        answers = {"inspection": [{"area": "Online payment", "provider": "none", "configured": False, "detail": "Operations record payments manually"}],
                   "evidence": peers.PeerError("evidence", "did not respond"),
                   "ai": [{"area": "AI model", "provider": "anthropic", "configured": True, "detail": "Model m"}],
                   "notifications": [{"area": "WhatsApp", "provider": "whatsapp-cloud", "configured": True, "detail": "Approved templates"}]}
        with mock.patch.object(settings_views.peers, "peers", lambda: {"x": "y"}), mock.patch.object(settings_views.peers, "ask_each", lambda path, names: answers):
            rows = {r["area"]: r for r in self.client.get("/v1/admin/integrations", **ADMIN).json()}
        self.assertEqual(rows["AI model"]["provider"], "anthropic")
        self.assertEqual(rows["File storage"]["detail"], "evidence-service did not answer")
        self.assertEqual([rows["WhatsApp"]["configured"], rows["Email"]["provider"]], [True, "unknown"])
        self.assertEqual(len(rows), 11)
        self.assertEqual(self.client.get("/v1/admin/integrations", **ALICE).status_code, 403)


class SettingsRuleCases(TestCase):
    """packages/domain/test/vectors/settings.json: the TypeScript rules pass the same cases."""
    databases = "__all__"

    def test_vectors(self):
        from . import settings_rules as r

        v = json.loads(SETTINGS_VECTORS.read_text())
        self.assertEqual(r.default_settings(), v["defaultSettings"])
        for c in v["settingsProblems"]:
            with self.subTest(c["name"]):
                self.assertEqual(r.settings_problems(c["settings"]), c["expected"])
        for c in v["withDefaults"]:
            with self.subTest(c["name"]):
                self.assertEqual(r.with_defaults(c["saved"]), c["expected"])


ANALYTICS_VECTORS = Path(__file__).resolve().parents[4] / "packages" / "domain" / "test" / "vectors" / "analytics.json"


class AnalyticsApiTests(TestCase):
    databases = "__all__"
    def setUp(self):
        self.client = APIClient()

    def test_counts_from_every_owner(self):
        from . import analytics_views

        parts = {"property": {"propertiesCreatedAt": ["2026-12-01T09:00:00.000Z", "2026-01-01T00:00:00.000Z"]},
                 "inspection": {"jobs": [{"requestedAt": "2026-12-01T10:00:00.000Z", "status": "DELIVERED", "payment": "PAID", "city": "Indore", "qa": [],
                                          "audit": [{"action": "Report delivered to customer", "at": "2026-12-02T10:00:00.000Z"}]}],
                                "payments": [{"jobId": "J", "kind": "PAYMENT", "amountInr": 14900, "recordedAt": "2026-12-01T11:00:00.000Z"}]}}
        with mock.patch.object(analytics_views.peers, "gather_from", lambda names, method, path: parts):
            res = self.client.get("/v1/admin/analytics", {"from": "2026-11-01"}, **ADMIN)
        self.assertEqual(res.status_code, 200, res.content)
        body = res.json()
        self.assertEqual(body["from"], "2026-11-01T00:00:00.000Z")
        self.assertEqual(body["funnel"]["propertiesAdded"], 1)
        self.assertEqual(body["turnaroundHours"], {"median": 24, "jobs": 1})
        self.assertEqual(body["money"]["netInr"], 14900)
        self.assertEqual(self.client.get("/v1/admin/analytics", **INSPECTOR).status_code, 403)

    def test_a_service_not_answering_is_a_502_not_wrong_numbers(self):
        from . import analytics_views, peers

        with mock.patch.object(analytics_views.peers, "gather_from", side_effect=peers.PeerError("inspection", "did not respond")):
            self.assertEqual(self.client.get("/v1/admin/analytics", **ADMIN).status_code, 502)


class AnalyticsRuleCases(TestCase):
    databases = "__all__"
    def test_vectors(self):
        from .analytics_rules import analytics

        for c in json.loads(ANALYTICS_VECTORS.read_text())["analytics"]:
            with self.subTest(c["name"]):
                self.assertEqual(analytics(c["input"]), c["expected"])


class AuditDetailTests(TestCase):
    """Writes describe themselves for the audit log (X-Audit-Detail, read and removed by the gateway)."""
    databases = "__all__"

    def detail(self, response) -> dict:
        import base64

        raw = response.headers["X-Audit-Detail"]
        return json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))

    def test_settings_case_and_consent_writes_are_described(self):
        client = APIClient()
        data = client.get("/v1/admin/settings", **ADMIN).json()
        saved = client.put("/v1/admin/settings", {"products": data["products"], "aiPrices": [], "policies": data["policies"]}, format="json",
                           HTTP_IF_MATCH='"0"', **ADMIN)
        d = self.detail(saved)
        self.assertEqual((d["action"], d["entityType"], d["entityId"]), ("Platform settings changed", "settings", "platform"))
        self.assertEqual(d["after"]["aiPrices"], 0)

        opened = client.post("/v1/me/cases", {"kind": "QUESTION", "subject": "Timing", "text": "When is the visit?"}, format="json", **ALICE)
        self.assertEqual(self.detail(opened)["action"], "question opened")
        case_id = opened.json()["id"]
        status = client.put(f"/v1/admin/cases/{case_id}/status", {"status": "IN_PROGRESS"}, format="json", **QA)
        d = self.detail(status)
        self.assertEqual(d["action"], "Status set to IN_PROGRESS")
        self.assertEqual((d["before"], d["after"]["status"]), ({"status": "OPEN"}, "IN_PROGRESS"))

        consent = client.post("/v1/me/consents", {"purpose": "ai-training", "granted": False}, format="json", **ALICE)
        self.assertEqual(self.detail(consent)["action"], "Consent withdrawn: ai-training")

    def test_reads_and_refusals_carry_no_detail(self):
        client = APIClient()
        self.assertNotIn("X-Audit-Detail", client.get("/v1/admin/settings", **ADMIN).headers)
        self.assertNotIn("X-Audit-Detail", client.put("/v1/admin/settings", {}, format="json", **OPS).headers)


class SiteAndSwitchTests(TestCase):
    """GET /v1/site before sign-in, and the document upload switch (Admin · Site)."""
    databases = "__all__"

    def test_site_is_public_and_shows_the_banner_in_its_window(self):
        client = APIClient()
        site = client.get("/v1/site")
        self.assertEqual(site.status_code, 200)
        self.assertEqual((site.json()["announcement"], site.json()["cities"]), (None, []))
        data = client.get("/v1/admin/settings", **ADMIN).json()
        body = {"products": data["products"], "aiPrices": [], "cities": ["Indore"],
                "announcement": {"text": "Now in Indore.", "tone": "info", "active": True, "startsAt": None, "endsAt": None}, "features": {"documentUploads": False}}
        self.assertEqual(client.put("/v1/admin/settings", body, format="json", HTTP_IF_MATCH='"0"', **ADMIN).status_code, 200)
        site = client.get("/v1/site").json()
        self.assertEqual((site["announcement"], site["cities"], site["features"]["documentUploads"]), ({"text": "Now in Indore.", "tone": "info"}, ["Indore"], False))
        self.assertNotIn("offers", site)

        events.apply({"eventType": "PropertyCreated", "payload": {"propertyId": "P1", "title": "2 BHK", "location": "Indore", "createdBy": "alice"}})
        paused = client.post("/v1/properties/P1/documents/uploads", BODY, format="json", **OWNER)
        self.assertEqual((paused.status_code, paused.json()["detail"]), (503, "Document uploads are paused for now. Please try again later."))


class CostLibraryTests(TestCase):
    databases = "__all__"
    ITEM = {"title": " Socket replacement ", "system": "Electrical", "unit": "point", "minPerUnit": 350, "maxPerUnit": 900.5, "cities": [" Indore "],
            "assumptions": "standard modular fitting", "exclusions": "rewiring", "confidence": "MEDIUM", "source": "3 vendor quotes", "active": True}
    AT = "/v1/admin/cost-library"

    def send(self, method="post", at=AT, headers=None, **changes):
        return getattr(APIClient(), method)(at, {**self.ITEM, **changes}, format="json", **ADMIN, **(headers or {}))

    def test_admins_keep_it_and_report_editors_read_it(self):
        made = self.send()
        self.assertEqual((made.status_code, made["ETag"], made.json()["title"], made.json()["cities"], made.json()["version"]), (201, '"1"', "Socket replacement", ["Indore"], 1))
        qa = {"HTTP_X_ACTOR_ID": "qa-1", "HTTP_X_ACTOR_ROLE": "qa"}
        self.assertEqual(APIClient().get(self.AT, **qa).json()["items"], [made.json()])
        self.assertEqual(APIClient().post(self.AT, self.ITEM, format="json", **qa).status_code, 403)
        self.assertEqual(APIClient().get(self.AT, **OPS).status_code, 403)

        at = f"{self.AT}/{made.json()['id']}"
        self.assertEqual(self.send("put", at).status_code, 428)
        self.assertEqual(self.send("put", at, {"HTTP_IF_MATCH": '"7"'}).status_code, 412)
        self.assertEqual(self.send("put", f"{self.AT}/COST-NOPE", {"HTTP_IF_MATCH": '"1"'}).status_code, 404)
        off = self.send("put", at, {"HTTP_IF_MATCH": '"1"'}, active=False)
        self.assertEqual((off.status_code, off["ETag"], off.json()["active"]), (200, '"2"', False))
        self.assertEqual(list(OutboxEvent.objects.order_by("id").values_list("event_type", flat=True)), ["CostItemCreated", "CostItemUpdated"])

    def test_wrong_items_are_explained(self):
        self.assertEqual(self.send(minPerUnit=0).status_code, 400)
        self.assertEqual(self.send(minPerUnit=True).status_code, 400)
        self.assertEqual(self.send(design="ROCKET").status_code, 400)
        self.assertIn("priced per sq ft", self.send(design="FLOOR").json()["detail"])

    def test_vectors(self):
        from .cost_rules import cost_item_problems

        for case in json.loads(VECTORS.with_name("costs.json").read_text())["problems"]:
            with self.subTest(case["name"]):
                self.assertEqual(cost_item_problems(case["item"]), case["expected"])


class ClientErrorTests(TestCase):
    databases = "__all__"
    REPORT = {"app": "figma", "kind": "render", "name": "TypeError", "message": "x is undefined\nforged line", "digest": None, "path": "/account"}

    def test_one_line_per_report_and_nothing_for_anything_else(self):
        with self.assertLogs("document-service.client-errors", "ERROR") as logs:
            self.assertEqual(APIClient().post("/v1/client-errors", {**self.REPORT, "email": "a@b.c"}, format="json").status_code, 202)
        self.assertEqual(len(logs.output), 1)
        self.assertNotIn("\n", logs.output[0])
        self.assertNotIn("a@b.c", logs.output[0])
        with self.assertNoLogs("document-service.client-errors"):
            for wrong in ({}, [], {**self.REPORT, "app": "other"}, {**self.REPORT, "app": ["figma"]}, {**self.REPORT, "path": "/a?token=1"}, {**self.REPORT, "message": 5}):
                self.assertEqual(APIClient().post("/v1/client-errors", wrong, format="json").status_code, 204)


class InternalClientTests(TestCase):
    databases = "__all__"
    def test_a_refusal_keeps_its_words_and_silence_says_try_again(self):
        import os
        import urllib.error

        from . import internal_client as c

        with mock.patch.dict(os.environ, {"SERVICE_URLS": "ai=http://ai:1", "INTERNAL_TOKEN": "t"}):
            c._breakers.clear()
            with self.assertRaises(c.Refused) as no:
                c.call("other", "GET", "/x")
            self.assertEqual(no.exception.code, "not-configured")
            body = io.BytesIO(b'{"type": "https://x/problems/ai-not-released", "title": "Not released", "detail": "By hand."}')
            for error, status, code in ((urllib.error.HTTPError("u", 503, "", {}, body), 503, "ai-not-released"), (urllib.error.HTTPError("u", 403, "", {}, io.BytesIO(b"{}")), 503, "service-unavailable"),
                                        (urllib.error.URLError("away"), 503, "service-unavailable")):
                with mock.patch("urllib.request.urlopen", side_effect=error), self.assertRaises(c.Refused) as no:
                    c.call("ai", "GET", "/internal/ai/document-review")
                self.assertEqual((no.exception.status, no.exception.code), (status, code))
