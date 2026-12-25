"""Document rules (packages/domain/src/documents.ts), checked against packages/domain/test/vectors/documents.json.
Document review is evidence intelligence, not a title guarantee (SSOT 21, 22)."""
import re
from typing import Any

from .domain_data import EXPECTED_FOR_RESALE

NEEDS_NOTE = {"PROFESSIONALLY_REVIEWED", "ISSUE_IDENTIFIED", "INCOMPLETE", "EXPIRED"}
STATUSES = ("UPLOADED", "EXTRACTED", "SOURCE_CHECKED", "MATCHED", "PROFESSIONALLY_REVIEWED", "ISSUE_IDENTIFIED", "INCOMPLETE", "EXPIRED")


def status_change_problem(doc: dict[str, Any], to: str, note: str, reviewer: str | None) -> str | None:
    """Which status changes are allowed and what they need. `doc` has stored, status and reviewer."""
    if not doc["stored"]:
        return "The file has not finished uploading."
    if to == doc["status"]:
        return "The document already has this status."
    if to == "PROFESSIONALLY_REVIEWED" and not (reviewer or doc.get("reviewer")):
        return "Assign the professional who reviewed it."
    if to in NEEDS_NOTE and len(note.strip()) < 5:
        return "Add a note explaining the status."
    return None


def missing_documents(docs: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Expected documents not yet received, or received only in a state that does not count."""
    usable = {d["type"] for d in docs if d["stored"] and d["status"] not in ("EXPIRED", "INCOMPLETE")}
    return [{"type": t, "why": why} for t, why in EXPECTED_FOR_RESALE if t not in usable]


def to_property_document(doc: dict[str, Any]) -> dict[str, Any]:
    """The customer-facing shape used in the workspace's Documents section (toPropertyDocument in the monolith)."""
    notes = doc.get("notes") or []
    body = {
        "id": doc["id"],
        "type": doc["type"],
        "status": doc["status"],
        "source": f"Uploaded by you · reviewed by {doc['reviewer']}" if doc.get("reviewer") else "Uploaded by you",
        "documentDate": doc.get("documentDate"),
        "relatedEvent": "",
        "extraction": "Not started" if doc["status"] == "UPLOADED" else "Complete",
    }
    if notes:
        body["note"] = notes[-1]["text"]
    if summary := customer_summary(doc.get("aiReview")):
        body["aiSummary"] = summary
    return body


# ---- AI document review: what staff may accept, and what the customer sees then (packages/domain/src/ai-document-review.ts) ----

CUSTOMER_SUMMARY_LABEL = "Prepared with AI from the document and checked by our team. This is not a legal title review."
# Wording that would turn a document summary into a legal or safety assurance (SSOT 21, 22).
FORBIDDEN_CLAIMS = [re.compile(p, re.IGNORECASE | re.ASCII) for p in (
    r"\b(title|ownership)\b[^.]{0,40}\b(is|are|appears?|seems?)\s+(clear|clean|valid|good|marketable|free)", r"\bclear\s+(and\s+marketable\s+)?title\b", r"\bmarketable title\b",
    r"\bguarantee[sd]?\b", r"\blegally (valid|sound|safe|compliant)\b", r"\bsafe to (buy|purchase|proceed)\b", r"\bno legal (issues?|problems?|risks?)\b")]


def review_decision_problem(review: dict[str, Any] | None, decision: dict[str, Any]) -> str | None:
    """Why a staff decision about an AI review cannot be recorded, or None."""
    if not review:
        return "There is no AI review for this document yet."
    if review["state"] != "AI_SUGGESTED":
        return "This review has already been decided. Prepare a new one to change it."
    if decision["decision"] == "reject":
        return None if len((decision.get("note") or "").strip()) >= 5 else "Say briefly why the suggestion is rejected."
    summary = decision.get("summary", review["summary"]).strip()
    if len(summary) < 20:
        return "The summary is too short."
    if claim := next((m[0] for p in FORBIDDEN_CLAIMS if (m := p.search(summary))), None):
        return f'The summary cannot say "{claim}": a document review is not a legal title guarantee.'
    return next((f'"{f["label"]}" is empty. Remove it or fill it in.' for f in decision.get("fields", review["fields"]) if not f["value"].strip()), None)


def customer_summary(review: dict[str, Any] | None) -> dict[str, Any] | None:
    """Nothing the AI read reaches the customer before a person accepted it."""
    if not review or review["state"] != "REVIEWED" or not review["reviewedBy"]:
        return None
    return {"summary": review["summary"], "fields": [{k: f[k] for k in ("label", "value", "page")} for f in review["fields"]],
            "reviewedBy": review["reviewedBy"], "label": CUSTOMER_SUMMARY_LABEL}
