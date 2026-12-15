"""Support and disputes (packages/domain/src/support.ts; SSOT 90, 140.4), checked against
packages/domain/test/vectors/support.json. Questions and complaints are simple threads; disputes follow the SSOT 90
stages. Results have the TypeScript shape: {"ok": True, "value": case} or {"ok": False, "reason": ...}."""
from typing import Any

STAGE_ORDER = ["COMPLAINT", "EVIDENCE_COLLECTION", "PROVIDER_RESPONSE", "PLATFORM_REVIEW", "REINSPECTION", "RESOLUTION", "CLOSED"]
STAGE_LABEL = {
    "COMPLAINT": "Complaint received", "EVIDENCE_COLLECTION": "Collecting evidence", "PROVIDER_RESPONSE": "Inspector / provider response",
    "PLATFORM_REVIEW": "Platform review", "REINSPECTION": "Re-inspection", "RESOLUTION": "Resolution", "CLOSED": "Closed",
}
KINDS = ("QUESTION", "COMPLAINT", "DISPUTE")
STATUSES = ("OPEN", "WAITING_ON_CUSTOMER", "IN_PROGRESS", "RESOLVED", "CLOSED")
OUTCOMES = ("REFUND", "CORRECTION", "WARRANTY", "NO_ACTION")

Case = dict[str, Any]


def _fail(reason: str) -> dict[str, Any]:
    return {"ok": False, "reason": reason}


def _ok(value: Case) -> dict[str, Any]:
    return {"ok": True, "value": value}


def new_case(i: dict[str, Any]) -> dict[str, Any]:
    if len(i["subject"].strip()) < 3:
        return _fail("Add a short subject.")
    if len(i["text"].strip()) < 10:
        return _fail("Describe the issue in a sentence or two.")
    if i["kind"] == "DISPUTE" and not i["jobId"]:
        return _fail("A dispute must be about a specific inspection.")
    return _ok({
        "id": i["id"], "kind": i["kind"], "subject": i["subject"].strip(), "customerId": i["customerId"], "customerName": i["customerName"],
        "propertyId": i["propertyId"], "jobId": i["jobId"], "status": "OPEN", "stage": "COMPLAINT" if i["kind"] == "DISPUTE" else None,
        "outcome": None, "messages": [{"at": i["at"], "from": "customer", "author": i["customerName"], "text": i["text"].strip(), "internal": False}],
        "createdAt": i["at"], "updatedAt": i["at"],
    })


def add_message(c: Case, m: dict[str, Any]) -> dict[str, Any]:
    """A customer reply reopens a case waiting on them; staff replies can be internal notes (never shown to the customer)."""
    if c["status"] == "CLOSED":
        return _fail("This case is closed. Open a new request.")
    if not m["text"].strip():
        return _fail("Write a message.")
    if m["from"] == "customer" and m["internal"]:
        return _fail("Customers cannot add internal notes.")
    if m["from"] == "customer":
        status = "OPEN" if c["status"] in ("WAITING_ON_CUSTOMER", "RESOLVED") else c["status"]
    elif m["internal"]:
        status = c["status"]
    else:
        status = "IN_PROGRESS" if c["status"] == "OPEN" else c["status"]
    return _ok({**c, "status": status, "messages": [*c["messages"], {**m, "text": m["text"].strip()}], "updatedAt": m["at"]})


def set_status(c: Case, status: str, at: str) -> dict[str, Any]:
    if c["status"] == "CLOSED":
        return _fail("This case is closed.")
    if c["kind"] == "DISPUTE" and status in ("RESOLVED", "CLOSED") and not c["outcome"]:
        return _fail("Record the dispute outcome before resolving it.")
    return _ok({**c, "status": status, "updatedAt": at})


def advance_stage(c: Case, to: str, at: str) -> dict[str, Any]:
    """Disputes move forward one stage at a time; re-inspection may be skipped."""
    if c["kind"] != "DISPUTE" or not c["stage"]:
        return _fail("Only disputes have stages.")
    if c["status"] == "CLOSED":
        return _fail("This case is closed.")
    current, target = STAGE_ORDER.index(c["stage"]), STAGE_ORDER.index(to)
    skipping_reinspection = c["stage"] == "PLATFORM_REVIEW" and to == "RESOLUTION"
    if target != current + 1 and not skipping_reinspection:
        following = STAGE_ORDER[current + 1] if current + 1 < len(STAGE_ORDER) else "CLOSED"
        return _fail(f'Next stage after "{STAGE_LABEL[c["stage"]]}" is "{STAGE_LABEL[following]}".')
    if to == "CLOSED" and not c["outcome"]:
        return _fail("Record the outcome before closing the dispute.")
    return _ok({**c, "stage": to, "status": "CLOSED" if to == "CLOSED" else "IN_PROGRESS", "updatedAt": at})


def record_outcome(c: Case, outcome: dict[str, Any], at: str) -> dict[str, Any]:
    if c["kind"] != "DISPUTE":
        return _fail("Only disputes have an outcome.")
    if c["stage"] != "RESOLUTION":
        return _fail("Move the dispute to the resolution stage first.")
    if len(outcome["note"].strip()) < 10:
        return _fail("Explain the decision for the customer and the record.")
    return _ok({**c, "outcome": {**outcome, "note": outcome["note"].strip(), "at": at}, "status": "RESOLVED", "updatedAt": at})


def customer_view(c: Case) -> Case:
    """Everything except internal notes."""
    return {**c, "messages": [m for m in c["messages"] if not m["internal"]]}
