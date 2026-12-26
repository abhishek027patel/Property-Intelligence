import hashlib
import io
import json
import tempfile
from datetime import timedelta
from pathlib import Path
from unittest import mock

from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from documents import cleanup, events, internal_client, views
from documents.management.commands.kafka import relay_once
from documents.storage import LocalDiskStorage
from rest_framework.test import APIClient

from . import rules
from .models import OutboxEvent, PartnerFile, Project, Quote, QuoteRequest, Vendor
from .router import PARTNERS

V = json.loads((Path(__file__).resolve().parents[4] / "packages" / "domain" / "test" / "vectors" / "vendors.json").read_text())
TODAY, PEOPLE = V["today"], V["people"]


class RuleTests(SimpleTestCase):
    """The same answers as packages/domain/src/vendors.ts, for every shared case."""

    maxDiff = None

    def test_vendors(self):
        for c in V["profiles"]:
            self.assertEqual(rules.vendor_profile_problems(c["input"]), c["expected"], c["name"])
        for c in V["states"]:
            self.assertEqual(rules.vendor_states(PEOPLE[c["vendor"]], c["done"], TODAY), c["expected"], c["vendor"])
        for c in V["eligible"]:
            self.assertEqual(rules.lead_eligibility_problems(PEOPLE[c["vendor"]], c["category"], c["city"], TODAY), c["expected"])
            self.assertEqual(rules.standing_problem(PEOPLE[c["vendor"]], c["category"], TODAY), c["standing"])
        for c in V["decisions"]:
            v = PEOPLE[c["vendor"]]
            self.assertEqual(rules.vendor_decision_problem(v, c["decision"], TODAY), c["problem"], c)
            if c["after"]:
                self.assertEqual(rules.apply_vendor_decision(v, c["decision"], "VM", V["decidedAt"]), c["after"])
        for c in V["accounts"]:
            self.assertEqual(rules.vendor_account_holds(c["projects"], c["quotes"], TODAY, False), c["staying"])
            self.assertEqual(rules.vendor_deletion_plan(PEOPLE["with papers"], c["projects"], c["quotes"], len(c["quotes"]), TODAY), c["plan"])
        self.assertEqual(rules.vendor_deletion_plan(None, [], [], 0, TODAY), V["noVendor"])
        for c in V["erased"]:
            self.assertEqual(rules.erased_vendor(PEOPLE[c["vendor"]], V["decidedAt"]), c["expected"])
        lists = V["lists"]
        self.assertEqual([lists["categories"], lists["documents"], lists["leadDays"], lists["invited"], lists["photos"]],
                         [rules.SERVICE_CATEGORIES, rules.VENDOR_DOCUMENT_KINDS, rules.LEAD_DAYS, rules.MAX_INVITED, rules.MAX_SHARED_PHOTOS])
        self.assertEqual(rules.QUOTE_DISCLOSURE, V["disclosure"])

    def test_requests_and_quotes(self):
        for c in V["contact"]:
            self.assertEqual(rules.looks_like_contact(c["text"]), c["expected"], c["text"])
        for c in V["requests"]:
            self.assertEqual(rules.quote_request_problems(c["input"], c["allowed"]), c["expected"], c["name"])
        for c in V["matches"]:
            crowd = [{**V["crowd"], "id": i} for i in c["vendors"]] + [PEOPLE["suspended"]]
            self.assertEqual([v["id"] for v in rules.match_vendors(crowd, c["id"], "Waterproofing", "Indore", TODAY)], c["expected"])
        for c in V["leads"]:
            self.assertEqual(rules.lead_view(c["request"]), c["expected"])
        for c in V["statuses"]:
            self.assertEqual(rules.request_status(c["request"], c["now"]), c["expected"])
        for c in V["quotes"]:
            self.assertEqual(rules.quote_problems(c["input"], TODAY), c["expected"], c["name"])
        for c in V["against"]:
            self.assertEqual(rules.against_estimate(c["total"], c["estimate"]), c["expected"])
        for c in V["accepts"]:
            r, q, v = {**V["request"], **c["request"]}, {**V["quote"], **c["quote"]}, PEOPLE.get(c["vendor"])
            self.assertEqual(rules.accept_problem(r, q, v, c["now"], TODAY), c["expected"], c["name"])
            if v:
                self.assertEqual(rules.can_quote_problem(r, v, c["now"], TODAY), c["canQuote"], c["name"])

    def test_projects(self):
        for i, p in enumerate(V["projects"]):
            for j, action in enumerate(V["tries"]):
                self.assertEqual([rules.project_action_problem(p, action, actor, TODAY) for actor in ("vendor", "customer", "staff")], V["problems"][i][j], (p["status"], action))
        for c in V["steps"]:
            ids = iter(c["ids"])
            before = {**V["projects"][c["project"]], **c.get("change", {})}
            self.assertEqual(rules.apply_project_action(before, c["action"], c["by"], c["at"], lambda ids=ids: next(ids)), c["after"], c["action"])
        for c in V["passport"]:
            self.assertEqual(rules.project_to_passport_event(c["project"]), c["expected"])


def who(role: str, user: str) -> dict:
    return {"HTTP_X_ACTOR_ID": user, "HTTP_X_ACTOR_ROLE": role, "HTTP_X_ACTOR_NAME": user.title()}


OWNER, STRANGER, MANAGER, OPS = who("customer", "alice"), who("customer", "bob"), who("vendor_manager", "vm"), who("operations", "ops")
ADMIN = who("security_admin", "sec")
A, B = who("vendor", "va"), who("vendor", "vb")
PROFILE = {"businessName": "Sample Works", "contactName": "Sample Owner", "phone": "+919876543210", "gstin": None, "categories": ["Waterproofing"], "cities": ["Indore"], "yearsInBusiness": 6, "about": "Synthetic"}
ASK = {"findingId": "F-1", "category": "Waterproofing", "title": "Fix the damp wall", "scope": "Find the source of moisture and repair the wall.", "sharedEvidenceIds": ["E-1"], "consent": True}
FINDING = {"id": "F-1", "title": "Damp", "observation": "Damp wall", "evidence": [{"id": "E-1", "caption": "The wall"}], "estimate": {"min": 10000, "max": 20000}, "estimateBasis": "Library"}


OTHER_SERVICE = {"HTTP_X_INTERNAL_TOKEN": "secret"}
ASKED_PARTS = {"propertyId": None, "designId": "DES-1", "design": {"designId": "DES-1", "version": 2, "approximate": True, "parts": [{"name": "Wardrobe", "quantity": 1, "unit": "piece", "size": None, "finish": None, "rooms": ["Bedroom"], "note": None}]},
               "category": "Waterproofing", "city": "Indore", "propertyType": "Home", "title": "Waterproofing: bathroom", "scope": "Please quote for the parts below.", "estimate": None, "estimateBasis": None}


class PartnerApiTests(TestCase):
    databases = "__all__"

    def setUp(self):
        self.asked_design = []
        self.accounts = {}
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.storage = LocalDiskStorage(tmp.name, "http://api.test", "k" * 32)
        for patch in (mock.patch.object(views, "get_storage", lambda: self.storage), mock.patch.object(internal_client, "call", self.other_service)):
            patch.start()
            self.addCleanup(patch.stop)
        self.client = APIClient()
        events.apply({"eventType": "PropertyCreated", "payload": {"propertyId": "P1", "title": "Flat", "location": "Indore", "createdBy": "alice", "type": "Apartment"}})
        events.apply({"eventType": "ReportPublished", "payload": {"propertyId": "P1", "jobId": "JOB-1", "workspace": {"report": {"findings": [FINDING]}}}})

    def other_service(self, peer, method, path, body=None, timeout=75, theirs=False):
        if peer == "inspection":
            self.assertEqual(path, "/internal/customers/alice/properties/P1/contact")
            return {"phone": "+919800000000", "email": "alice@example.test"}
        if peer == "accounts":
            return self.accounts[path]
        if peer == "design":
            self.asked_design.append((method, path, body))
            if body["designId"] == "DES-9":
                raise internal_client.Refused(404, "not-found", "Not found", "Design was not found.")
            return ASKED_PARTS
        if path != "/internal/evidence/E-1/file":
            raise internal_client.Refused(404, "not-found", "Not found", "")
        self.storage.write("evidence/E-1", io.BytesIO(b"photo"), 5)
        return {"objectKey": "evidence/E-1", "contentType": "image/jpeg"}

    def send(self, method, path, as_, body=None, expect=200):
        res = getattr(self.client, method)(f"/v1{path}", body, format="json", **as_)
        self.assertEqual(res.status_code, expect, getattr(res, "content", b""))
        return res.json() if "json" in res["Content-Type"] else b"".join(res.streaming_content)

    def upload(self, as_, purpose: str) -> str:
        data = b"%PDF-1.4 " + purpose.encode()
        slot = self.send("post", "/partner/files", as_, {"purpose": purpose, "fileName": f"{purpose}.pdf", "contentType": "application/pdf", "sizeBytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}, 201)
        self.send("post", f"/partner/files/{slot['fileId']}/complete", as_, expect=409)
        self.storage.write(PartnerFile.objects.get(id=slot["fileId"]).body["objectKey"], io.BytesIO(data), len(data))
        self.send("post", f"/partner/files/{slot['fileId']}/complete", as_)
        return slot["fileId"]

    def approved(self, as_) -> str:
        vendor = self.send("post", "/partner/me", as_, PROFILE, 201)["id"]
        paper = self.upload(as_, "credential")
        self.send("post", "/partner/me/documents", as_, {"fileId": paper, "kind": "GST certificate"})
        self.decide(vendor, {"type": "APPROVE", "note": "Looks fine"}, 422)
        self.decide(vendor, {"type": "VERIFY_BUSINESS", "note": "GST matches"})
        self.decide(vendor, {"type": "APPROVE", "note": "Reference calls"})
        return vendor

    def decide(self, vendor, decision, expect=200):
        return self.send("post", f"/admin/vendors/{vendor}/decisions", MANAGER, decision, expect)

    def accepted(self) -> dict:
        """Two vendors, both quote, the customer takes the first one's."""
        self.vendors = self.approved(A), self.approved(B)
        asked = self.send("post", "/properties/P1/quote-requests", OWNER, ASK, 201)["id"]
        quote = V["quotes"][0]["input"] | {"validUntil": (timezone.now() + timedelta(days=20)).date().isoformat()}
        first = self.send("post", f"/partner/leads/{asked}/quotes", A, quote, 201)
        self.second = self.send("post", f"/partner/leads/{asked}/quotes", A, quote | {"lines": [{"description": " All of it ", "amountInr": 24000.0}]}, 201)
        self.other = self.send("post", f"/partner/leads/{asked}/quotes", B, quote, 201)
        self.send("post", f"/quote-requests/{asked}/accept", OWNER, {"quoteId": first["id"]}, 409)
        self.asked = asked
        return self.send("post", f"/quote-requests/{asked}/accept", OWNER, {"quoteId": self.second["id"]}, 201)

    def test_a_vendor_deletes_their_account(self):
        vendor = self.approved(A)
        paper = PartnerFile.objects.get(vendor_id=vendor)
        row = Vendor.objects.get(id=vendor)
        Project.add({"id": "PRJ-9", "requestId": self.a_request(vendor), "quoteId": "Q-9", "vendorId": vendor, "vendorName": "Sample Works", "customerId": "alice", "propertyId": "P1", "status": "IN_PROGRESS", "warranty": None})
        held = self.send("get", "/partner/me/privacy", A)
        self.assertEqual(held["holds"], ["Project PRJ-9 is still open."])
        self.assertIsNone(held["deletionRequest"])
        self.send("get", "/partner/me/privacy", OWNER, expect=403)
        mine = self.send("post", "/partner/me/data-export", A)
        self.assertEqual([mine["business"]["id"], [p["id"] for p in mine["projects"]], [f["id"] for f in mine["files"]]], [vendor, ["PRJ-9"], [paper.id]])
        self.assertNotIn("alice", str(mine["projects"]))
        self.send("post", "/partner/me/data-export", OWNER, expect=403)
        first = self.send("post", "/partner/me/deletion-request", A, {"reason": "closing"}, 201)
        self.assertEqual([first["customerId"], first["audience"]], ["vendor:va", "vendor"])
        self.send("post", "/partner/me/deletion-request", A, {}, 409)
        self.assertEqual(self.send("post", "/partner/me/deletion-request/cancel", A)["closedBy"], "Vendor")
        again = self.send("post", "/partner/me/deletion-request", A, {}, 201)["id"]
        self.send("post", f"/admin/privacy/requests/{again}/complete", ADMIN, expect=409)
        project = Project.objects.get(id="PRJ-9")
        project.put({**project.body, "status": "CANCELLED"})
        self.assertEqual(len(self.send("get", f"/admin/privacy/requests/{again}", ADMIN)["plan"]["erase"]), 2)
        self.accounts = {"/internal/deletions/finished": {"connected": False, "removed": False, "problem": None}, "/internal/sign-ins/remove": {"connected": False, "removed": False, "problem": None}}
        done = self.send("post", f"/admin/privacy/requests/{again}/complete", ADMIN)
        self.assertIn("realm pi-partners, user id va", done["nextStep"])
        self.assertEqual(done["request"]["customerName"], "Deleted vendor")
        self.assertIsNone(self.storage.read(paper.body["objectKey"]))
        row.refresh_from_db()
        self.assertEqual([row.user_id, row.body["contactName"], row.approved], [f"deleted:{vendor}", "Deleted vendor", False])
        by_hand = self.send("post", f"/admin/privacy/requests/{again}/sign-in-removed", ADMIN)
        self.assertIn("by hand", by_hand["request"]["signInRemovedBy"])
        self.send("post", f"/admin/privacy/requests/{again}/sign-in-removed", ADMIN, expect=409)

    def a_request(self, vendor: str) -> str:
        return QuoteRequest.add({"id": "QR-9", "customerId": "alice", "propertyId": "P1"})["id"]

    @mock.patch.dict("os.environ", {"INTERNAL_TOKEN": "secret", "ACCOUNT_LIFECYCLE_ENABLED": "true"})
    def test_an_unused_vendor_account(self):
        """What account-service asks, one question after the other."""
        vendor = self.approved(A)

        def ask(method, path, body=None):
            res = getattr(self.client, method)(f"/internal{path}", body, format="json", **OTHER_SERVICE)
            self.assertEqual(res.status_code, 200, res.content)
            return res.json()

        self.assertEqual(self.client.get("/internal/vendors").status_code, 403)
        self.assertEqual(ask("get", "/vendors")["people"], [{"id": "va", "name": "Sample Owner", "email": None, "off": False}])
        ask("post", "/vendors/dormant", {"userId": "va", "since": "2027-04-01T00:00:00.000Z"})
        self.assertTrue(ask("get", "/vendors")["people"][0]["off"])
        self.assertEqual(rules.lead_eligibility_problems(Vendor.objects.get(id=vendor).body, "Waterproofing", "Indore", TODAY), ["The account is not in use."])
        who = {"id": "vendor:va", "audience": "vendor"}
        self.assertEqual(ask("post", "/accounts/holds", {**who, "deleting": True}), {"holds": []})
        ready = ask("post", "/deletions/prepare", {**who, "name": "Sample Owner", "lastSeenAt": "2020-01-01T00:00:00.000Z"})
        self.assertEqual([ready["material"]["phone"], ready["material"]["business"]["vendorId"]], ["+919876543210", vendor])
        self.assertEqual(ask("post", "/deletions/carry-out", {"requestId": ready["requestId"]}), {"holds": []})
        self.assertEqual(ask("post", "/deletions/prepare", {**who, "name": "x", "lastSeenAt": "2020-01-01T00:00:00.000Z"}), {"done": True})
        self.assertEqual([(r["requestId"], r["again"]) for r in ask("get", "/deletions/sign-ins-left")["left"]], [(ready["requestId"], False)])
        ask("post", "/deletions/sign-in-removed", {"requestId": ready["requestId"]})
        self.assertEqual(ask("get", "/deletions/sign-ins-left")["left"], [])
        self.assertEqual(ask("get", "/vendors")["people"], [])

    def test_who_may_do_what(self):
        self.send("get", "/partner/me", A, expect=404)
        self.send("get", "/partner/leads", OWNER, expect=403)
        self.send("get", "/admin/vendors", OWNER, expect=403)
        self.send("get", "/me/projects", A, expect=403)
        vendor = self.send("post", "/partner/me", A, PROFILE, 201)
        self.assertFalse(vendor["states"]["platformApproved"]["yes"])
        self.send("post", "/partner/me", A, PROFILE, 409)
        self.send("post", f"/admin/vendors/{vendor['id']}/decisions", OPS, {"type": "APPROVE", "note": "Looks fine"}, 403)
        self.assertEqual(self.send("get", f"/admin/vendors/{vendor['id']}", OPS)["version"], 1)
        refused = self.send("post", f"/admin/vendors/{vendor['id']}/decisions", MANAGER, {"type": "NO_SUCH"}, 400)
        self.assertEqual(refused["errors"][0]["field"], "type")
        self.send("post", "/partner/me/documents", A, {"fileId": "PF-NONE", "kind": "Other"}, 422)

    def test_a_request_goes_only_to_approved_vendors_and_hides_the_customer(self):
        self.send("post", "/properties/P1/quote-requests", OWNER, ASK, 422)
        self.approved(A)
        self.send("post", "/properties/P1/quote-requests", STRANGER, ASK, 404)
        self.send("post", "/properties/P1/quote-requests", OWNER, {**ASK, "findingId": "F-9"}, 404)
        self.send("post", "/properties/P1/quote-requests", OWNER, {**ASK, "sharedEvidenceIds": ["E-2"]}, 422)
        self.assertEqual(self.send("post", "/properties/P1/quote-requests", OWNER, {**ASK, "consent": "yes"}, 400)["errors"][0]["field"], "consent")
        asked = self.send("post", "/properties/P1/quote-requests", OWNER, ASK, 201)
        self.assertEqual((asked["invitedCount"], asked["estimate"]), (1, FINDING["estimate"]))
        self.assertNotIn("invitedVendorIds", asked)
        lead = self.send("get", "/partner/leads", A)[0]
        for hidden in ("customerId", "customerEmail", "estimate", "estimateBasis", "invitedVendorIds"):
            self.assertNotIn(hidden, lead)
        self.assertEqual(self.send("get", f"/partner/leads/{asked['id']}/evidence/E-1/content", A), b"photo")
        self.send("get", f"/partner/leads/{asked['id']}/evidence/E-2/content", A, expect=404)
        self.approved(B)
        self.send("get", f"/partner/leads/{asked['id']}", B, expect=404)
        self.decide(Vendor.objects.get(user_id="va").id, {"type": "SUSPEND", "reason": "Complaint"})
        self.send("get", f"/partner/leads/{asked['id']}/evidence/E-1/content", A, expect=403)
        self.assertEqual(self.send("post", f"/quote-requests/{asked['id']}/close", OWNER, {"reason": ""})["closedReason"], "Closed by the customer")

    def test_a_changed_name_is_checked_again(self):
        self.approved(A)
        self.assertTrue(self.send("put", "/partner/me", A, {**PROFILE, "about": "More"})["states"]["verified"]["yes"])
        self.assertFalse(self.send("put", "/partner/me", A, {**PROFILE, "gstin": "23abcde1234f1z5"})["states"]["verified"]["yes"])
        self.assertFalse(Vendor.objects.get().approved)

    def test_the_whole_way_to_the_passport(self):
        project = self.accepted()
        self.assertEqual((project["contractInr"], project["customerContact"]["phone"]), (24000, "+919800000000"))
        self.assertEqual(self.send("get", f"/partner/leads/{self.asked}", B)["myQuotes"][0]["status"], "DECLINED")
        self.send("post", f"/partner/quotes/{self.second['id']}/withdraw", A, expect=409)
        self.assertNotIn("customerId", self.send("get", f"/partner/projects/{project['id']}", A))
        self.send("get", f"/partner/projects/{project['id']}", B, expect=404)
        self.send("get", f"/projects/{project['id']}", STRANGER, expect=404)
        day = rules.day_in_india(rules.iso(timezone.now()))

        def act(as_, action, expect=200):
            path = {"va": "partner/projects", "alice": "projects", "vm": "admin/vendor-projects"}[as_["HTTP_X_ACTOR_ID"]]
            return self.send("post", f"/{path}/{project['id']}/actions", as_, action, expect)

        self.assertIn("milestones first", act(A, {"type": "START"}, 409)["detail"])
        planned = act(A, {"type": "SET_MILESTONES", "milestones": [{"title": "All of it", "amountInr": 24000, "dueOn": day}]})
        act(A, {"type": "START"})
        act(A, {"type": "MILESTONE_DONE", "milestoneId": planned["milestones"][0]["id"]})
        act(A, {"type": "ADD_COMPLETION_FILE", "fileId": "PF-NONE", "fileName": "x", "note": ""}, 422)
        bill = self.upload(A, "invoice")
        invoice = {"type": "ADD_INVOICE", "number": "INV-1", "milestoneId": None, "amountInr": 24000, "gstInr": 4320, "issuedOn": day, "fileId": bill}
        self.assertIn("including GST", act(A, invoice, 409)["detail"])
        billed = act(A, {**invoice, "amountInr": 10000, "gstInr": 1800})
        act(OWNER, {"type": "MARK_INVOICE_PAID", "invoiceId": billed["invoices"][0]["id"], "paidOn": day})
        self.send("get", f"/partner-files/{bill}/content", OWNER)
        self.send("get", f"/partner-files/{bill}/content", STRANGER, expect=404)
        self.send("get", f"/partner-files/{bill}/content", B, expect=404)
        act(A, {"type": "ADD_COMPLETION_FILE", "fileId": self.upload(A, "completion"), "fileName": "after.pdf", "note": ""})
        act(A, {"type": "MARK_COMPLETED", "note": "Treated and painted"})
        act(A, {"type": "CONFIRM_COMPLETION"}, 409)
        done = act(OWNER, {"type": "CONFIRM_COMPLETION"})
        self.assertEqual((done["status"], done["warranty"]["startsOn"], done["passportEntryId"]), ("COMPLETION_CONFIRMED", day, f"PE-{project['id']}"))
        told = OutboxEvent.objects.get(event_type="VendorWorkConfirmed").payload
        self.assertEqual((told["ownerId"], told["provider"], told["actualCost"], told["entryId"]), ("alice", "Sample Works", 11800, f"PE-{project['id']}"))
        late = act(A, {**invoice, "number": "INV-2", "amountInr": 10000, "gstInr": 1800, "fileId": None})
        act(OWNER, {"type": "MARK_INVOICE_PAID", "invoiceId": late["invoices"][1]["id"], "paidOn": day})
        self.assertEqual(OutboxEvent.objects.get(event_type="VendorWorkPaid").payload["actualCost"], 23600)
        self.assertEqual(self.send("get", "/partner/me", A)["states"]["historicallyVerified"]["confirmedCompletions"], 1)
        self.assertEqual([p["id"] for p in self.send("get", "/admin/vendor-projects?status=COMPLETION_CONFIRMED", MANAGER)], [project["id"]])

    def test_events_wait_in_their_own_database(self):
        self.approved(A)
        sent = []
        relay_once(lambda key, value: sent.append(json.loads(value)["eventType"]), OutboxEvent, PARTNERS)
        self.assertEqual(sent, ["VendorRegistered", "VendorChecked", "VendorChecked"])
        self.assertFalse(OutboxEvent.objects.filter(published_at=None).exists())

    def test_a_merge_takes_them_along_and_can_come_twice(self):
        project = self.accepted()
        for _ in range(2):
            events.apply({"eventType": "PropertiesMerged", "payload": {"from": "P1", "into": "P9", "intoTitle": "Flat"}})
        self.assertEqual([QuoteRequest.objects.get().body["propertyId"], Project.objects.get(property_id="P9").id], ["P9", project["id"]])

    def test_deletion_keeps_the_vendors_record_without_the_customer(self):
        from .privacy import erase, export

        self.accepted()
        mine = export("alice")
        self.assertEqual((len(mine["quoteRequests"]), len(mine["vendorProjects"])), (1, 1))
        self.assertNotIn("invitedVendorIds", mine["quoteRequests"][0])
        for _ in range(2):
            erase("alice", "deleted:DEL-1")
        kept = Project.objects.get().body
        self.assertEqual((kept["customerId"], kept["customerContact"]["name"], kept["customerContact"]["phone"], kept["contractInr"]), ("deleted:DEL-1", "Deleted customer", None, 24000))
        self.assertNotIn("alice", json.dumps([kept, QuoteRequest.objects.get().body]))

    def test_unfinished_files_go_after_a_week(self):
        self.send("post", "/partner/me", A, PROFILE, 201)
        paper = self.upload(A, "credential")
        left = self.send("post", "/partner/files", A, {"purpose": "invoice", "fileName": "a.pdf", "contentType": "application/pdf", "sizeBytes": 5, "sha256": "a" * 64}, 201)["fileId"]
        PartnerFile.objects.update(uploaded_at=rules.iso(timezone.now() - timedelta(days=8)))
        self.assertEqual(cleanup.clear_unfinished(self.storage), 1)
        self.assertIsNotNone(PartnerFile.objects.get(id=left).cleared_at)
        self.assertIsNone(PartnerFile.objects.get(id=paper).cleared_at)
        self.assertEqual(cleanup.clear_unfinished(self.storage), 0)

    def test_parts_of_a_design_are_quoted_on_like_any_work(self):
        self.send("post", "/designs/DES-1/quote-requests", A, {}, 403)
        self.send("post", "/designs/DES-1/quote-requests", OWNER, {"version": 2}, 422)  # no approved maker yet
        self.assertEqual(self.asked_design[-1], ("POST", "/internal/quote-ask", {"ownerId": "alice", "designId": "DES-1", "request": {"version": 2}, "rates": [], "properties": [{"id": "P1", "type": "Apartment", "location": "Indore"}]}))
        self.approved(A)
        asked = self.send("post", "/designs/DES-1/quote-requests", OWNER, {"version": 2}, 201)
        self.send("post", "/designs/DES-1/quote-requests", OWNER, {"version": 2}, 409)
        lead = self.send("get", f"/partner/leads/{asked['id']}", A)
        self.assertEqual((lead["design"], lead.get("designId")), ({"approximate": True, "parts": ASKED_PARTS["design"]["parts"]}, None))
        mine = self.send("get", "/designs/DES-1/quote-requests", OWNER)
        self.assertEqual(([r["id"] for r in mine["requests"]], mine["projects"]), ([asked["id"]], []))
        self.send("get", "/designs/DES-9/quote-requests", OWNER, expect=404)
        quote = V["quotes"][0]["input"] | {"validUntil": (timezone.now() + timedelta(days=20)).date().isoformat()}
        sent = self.send("post", f"/partner/leads/{asked['id']}/quotes", A, quote, 201)

        def still_open():
            return self.client.get("/internal/designs/DES-1/open-quotes", **OTHER_SERVICE).json()["open"]

        with mock.patch.dict("os.environ", {"INTERNAL_TOKEN": "secret"}):
            self.assertTrue(still_open())
            self.assertEqual(self.client.get("/internal/designs/DES-1/open-quotes").status_code, 403)
            self.assertEqual(self.client.get("/internal/cost-items", **OTHER_SERVICE).json(), {"items": []})
            self.send("post", f"/quote-requests/{asked['id']}/accept", OWNER, {"quoteId": sent["id"]}, 422)  # nothing to reach them by
            self.send("post", f"/quote-requests/{asked['id']}/accept", OWNER, {"quoteId": sent["id"], "phone": "+919811111111"}, 201)
            self.assertFalse(still_open())


class MessageSourceTests(TestCase):
    """What notification-service asks when a message about a quote goes out."""

    databases = {"default", PARTNERS}

    def ask(self, what: str, id: str, given: str = "t"):
        with mock.patch.dict("os.environ", {"INTERNAL_TOKEN": "t"}):
            return self.client.post(f"/internal/messages/{what}", {"id": id}, content_type="application/json", HTTP_X_INTERNAL_TOKEN=given)

    def test_only_what_the_message_needs_and_only_while_it_is_true(self):
        for id, name, extra in (("V-1", "Vik Rao", {}), ("V-2", "Mina", {}), ("V-3", "Gone", {"deletedAt": "2026-01-01"})):
            Vendor.add({"id": id, "userId": id, "contactName": name, "email": f"{id}@example.test", "businessVerified": None, "platformApproved": None, "suspended": None, **extra})
        request = {"id": "QR-1", "customerId": "asha", "propertyId": "P1", "category": "Waterproofing", "city": "Indore", "title": "Wall", "status": "OPEN",
                   "expiresAt": "2099-01-01T00:00:00.000Z", "invitedVendorIds": ["V-2", "V-1", "V-3"]}
        row = QuoteRequest.objects.create(id="QR-1", body=request, customer_id="asha", property_id="P1")
        Quote.add({"id": "Q-1", "requestId": "QR-1", "vendorId": "V-1", "vendorName": "Rao Works", "status": "SUBMITTED"})
        Project.add({"id": "PRJ-1", "requestId": "QR-1", "vendorId": "V-1", "customerId": "asha", "propertyId": "P1", "status": "AGREED", "title": "Wall"})
        self.assertEqual(self.ask("lead", "QR-1", "wrong").status_code, 403)
        self.assertEqual(self.ask("lead", "QR-1").json(), {"category": "Waterproofing", "city": "Indore", "vendors": [
            {"name": "Mina", "email": "V-2@example.test"}, {"name": "Vik Rao", "email": "V-1@example.test"}, {"name": "Gone", "email": None}]})
        self.assertEqual(self.ask("quote", "Q-1").json(), {"title": "Wall", "vendorName": "Rao Works", "fromDesign": False, "customerId": "asha", "customerEmail": None})
        self.assertEqual(self.ask("project", "PRJ-1").json(), {"title": "Wall", "vendor": {"name": "Vik Rao", "email": "V-1@example.test"}})
        row.put({**request, "status": "CLOSED"})
        Quote.objects.get(id="Q-1").put({"id": "Q-1", "requestId": "QR-1", "vendorId": "V-1", "vendorName": "Rao Works", "status": "WITHDRAWN"})
        for what, id in (("lead", "QR-1"), ("quote", "Q-1"), ("quote", "Q-404"), ("project", "PRJ-404")):
            self.assertEqual(self.ask(what, id).status_code, 404, what)
