"""Document rules (packages/domain/src/documents.ts), checked against packages/domain/test/vectors/documents.json.
Document review is evidence intelligence, not a title guarantee (SSOT 21, 22)."""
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
    return body
