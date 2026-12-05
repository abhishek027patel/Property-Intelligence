from django.test import TestCase
from rest_framework.test import APIClient

from .models import OutboxEvent


class DocumentApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.base = "/v1/properties/PI-IND-2026-000184/documents"

    def create(self, **extra):
        body = {"type": "Registered sale deed", "source": "Seller upload", **extra}
        return self.client.post(self.base, body, format="json")

    def test_upload_creates_document_and_outbox_event(self):
        res = self.create()
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["status"], "UPLOADED")
        self.assertEqual(OutboxEvent.objects.filter(event_type="DocumentUploaded").count(), 1)
        self.assertEqual(len(self.client.get(self.base).json()), 1)

    def test_status_follows_allowed_transitions(self):
        doc_id = self.create().json()["id"]
        url = f"/v1/documents/{doc_id}/status"
        self.assertEqual(self.client.post(url, {"status": "MATCHED"}, format="json").status_code, 409)
        self.assertEqual(self.client.post(url, {"status": "EXTRACTED"}, format="json").status_code, 200)
        self.assertEqual(self.client.post(url, {"status": "MATCHED"}, format="json").status_code, 200)

    def test_professional_review_needs_a_reviewer(self):
        doc_id = self.create().json()["id"]
        url = f"/v1/documents/{doc_id}/status"
        self.client.post(url, {"status": "EXTRACTED"}, format="json")
        self.client.post(url, {"status": "SOURCE_CHECKED"}, format="json")
        self.assertEqual(self.client.post(url, {"status": "PROFESSIONALLY_REVIEWED"}, format="json").status_code, 400)
        res = self.client.post(url, {"status": "PROFESSIONALLY_REVIEWED", "reviewer": "Sample advocate"}, format="json")
        self.assertEqual(res.status_code, 200)

    def test_missing_documents_lists_core_gaps_and_disclaimer(self):
        self.create()
        res = self.client.get(f"{self.base}/missing").json()
        types = [m["type"] for m in res["missing"]]
        self.assertNotIn("Registered sale deed", types)
        self.assertIn("Encumbrance certificate", types)
        self.assertIn("not a title guarantee", res["note"])

    def test_unknown_document_is_404_problem(self):
        res = self.client.post("/v1/documents/00000000-0000-0000-0000-000000000000/status", {"status": "EXTRACTED"}, format="json")
        self.assertEqual(res.status_code, 404)
        self.assertEqual(res.json()["status"], 404)
