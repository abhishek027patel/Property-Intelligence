"""Privacy rules (packages/domain/src/privacy.ts; SSOT 57, 59; DPDP Act 2023), checked against
packages/domain/test/vectors/privacy.json. Legal wording, retention and what must be kept are for the product owner
and counsel; policies stay marked as drafts until then."""
from typing import Any

from .domain_data import POLICIES as DRAFT_POLICIES  # noqa: F401  (re-exported for the views)

CONSENT_PURPOSES = {
    "service": {
        "label": "Terms and privacy notice",
        "description": "Needed to use the service: we use your details and your property's information to run your inspection and deliver your report.",
        "required": True,
    },
    "ai-training": {
        "label": "Help improve our AI (optional)",
        "description": "Allow anonymised photos, findings and documents to be used to test and improve the platform's AI. No names, contact details or addresses. You can withdraw at any time.",
        "required": False,
    },
}
DELETED_NAME = "Deleted customer"


def pseudonym(request_id: str) -> str:
    """Replaces the link to the account after deletion; unique per request so records stay distinguishable."""
    return f"deleted:{request_id}"


def current_consents(records: list[dict[str, Any]], customer_id: str) -> dict[str, dict[str, Any] | None]:
    result: dict[str, dict[str, Any] | None] = {"service": None, "ai-training": None}
    for r in records:
        if r["customerId"] != customer_id:
            continue
        prev = result[r["purpose"]]
        if not prev or r["at"] >= prev["at"]:
            result[r["purpose"]] = r
    return result


def needs_acceptance(records: list[dict[str, Any]], customer_id: str, policies: dict[str, Any]) -> bool:
    s = current_consents(records, customer_id)["service"]
    return not s or not s["granted"] or s["termsVersion"] != policies["termsVersion"] or s["privacyNoticeVersion"] != policies["privacyNoticeVersion"]


def consent_change_problem(purpose: str, granted: bool) -> str | None:
    if CONSENT_PURPOSES[purpose]["required"] and not granted:
        return "The terms and privacy notice are needed to use the service. To stop using it, request deletion of your account instead."
    return None


def _open_job(j: dict[str, Any]) -> bool:
    return (j["status"] not in ("DELIVERED", "CANCELLED")) or j["payment"] == "REFUND_PENDING"


def _plural(n: int, one: str, many: str) -> str:
    return one if n == 1 else many


def deletion_plan(i: dict[str, Any]) -> dict[str, Any]:
    """What deleting a customer's account does: holds (reasons to wait), what is erased, anonymised and kept."""
    cid = i["customerId"]
    jobs = [j for j in i["jobs"] if j["customerId"] == cid]
    cases = [c for c in i["cases"] if c["customerId"] == cid]
    props = set(i["propertyIds"])
    documents = [d for d in i["documents"] if d["propertyId"] in props and d["objectKey"] != ""]
    consents = [c for c in i["consents"] if c["customerId"] == cid]
    designs = i.get("designs")  # what design-service will erase: how many, and in words
    asked, projects = len(i.get("quoteRequests", [])), i.get("vendorProjects", [])
    active = [p for p in projects if p["status"] in ("AGREED", "IN_PROGRESS", "COMPLETED", "DISPUTED")]  # the vendor is owed an outcome
    holds = [
        *(f"Job {j['id']} is still open ({j['status'].lower().replace('_', ' ')}{', refund pending' if j['payment'] == 'REFUND_PENDING' else ''}). Finish or cancel it first."
          for j in jobs if _open_job(j)),
        *(f"{'Dispute' if c['kind'] == 'DISPUTE' else 'Case'} {c['id']} is still open. Resolve it first." for c in cases if c["status"] not in ("RESOLVED", "CLOSED")),
        *(f"Vendor project {p['id']} ({p['vendorName']}) is still {p['status'].lower().replace('_', ' ')}. Finish, confirm or cancel it first." for p in active),
    ]
    entries, links, figures = i.get("passportEntries", 0), i.get("passportLinks", 0), i.get("purchaseFigures", 0)
    devices = i.get("devices", 0)
    return {
        "holds": holds,
        "erase": [
            f"{len(documents)} uploaded document{_plural(len(documents), '', 's')} (files and file names)",
            "Contact details on bookings: email, phone, access contact, notes, WhatsApp opt-in, payment links",
            *([f"{entries} Passport entr{_plural(entries, 'y', 'ies')} you added (what was done, provider, amount, warranty)"] if entries else []),
            *([f"{devices} phone{_plural(devices, '', 's')} or tablet{_plural(devices, '', 's')} you signed in on: name, app version and notification token."] if devices else []),
            *([f"Purchase figures you entered for {figures} propert{_plural(figures, 'y', 'ies')} (price, costs, loan, comparable sales)."] if figures else []),
            *([f"{links} Passport link{_plural(links, '', 's')} you created: withdrawn, with the recipients' names and the view log."] if links else []),
            *([designs["line"]] if designs else []),
        ],
        "anonymise": [
            f'{len(jobs)} booking{_plural(len(jobs), "", "s")}: name replaced with "Deleted customer", no link to the account',
            f"{len(cases)} support case{_plural(len(cases), '', 's')}: customer name removed; messages kept as the record of the case",
            f"{len(props)} propert{_plural(len(props), 'y', 'ies')}: no longer linked to the account",
            f"{len(consents)} consent record{_plural(len(consents), '', 's')}: kept as proof of consent, no longer linked to the account",
            *([f"{asked} quote request{_plural(asked, '', 's')} and {len(projects)} vendor project{_plural(len(projects), '', 's')}: your name and contact removed; the vendor's quotes, invoices and completion record kept for them"] if asked or projects else []),
        ],
        "retain": [
            {"what": "Payment and refund records (amount, date, method, reference)", "why": "Accounting and tax records. Retention period to be confirmed by counsel."},
            {"what": "Property, inspection, evidence and report", "why": "They describe the building, not the customer (the property is the central record). Kept without any link to the customer. To be confirmed by the product owner and counsel."},
            {"what": "Audit log entries", "why": "Append-only record of who did what; needed for security and disputes. Retention period to be confirmed by counsel."},
        ],
        "counts": {"jobsAnonymised": len(jobs), "casesAnonymised": len(cases), "documentsErased": len(documents), "propertiesUnlinked": len(props),
                   "consentsUnlinked": len(consents), **({"passportEntriesErased": entries} if entries else {}),
                   **({"devicesErased": devices} if devices else {}),
                   **({"decisionInputsErased": figures} if figures else {}),
                   **({"passportLinksErased": links} if links else {}),
                   **({"designsErased": designs["count"]} if designs else {}),
                   **({"vendorRecordsAnonymised": asked + len(projects)} if asked or projects else {})},
    }


def anonymise_case(c: dict[str, Any], request_id: str) -> dict[str, Any]:
    return {**c, "customerId": pseudonym(request_id), "customerName": DELETED_NAME,
            "messages": [{**m, "author": DELETED_NAME} if m["from"] == "customer" else m for m in c["messages"]]}


def erase_document(d: dict[str, Any]) -> dict[str, Any]:
    # What the AI read holds names, addresses and amounts from the paper itself: it goes with the file.
    return {**{k: v for k, v in d.items() if k != "aiReview"}, "fileName": "Erased at the customer's request", "objectKey": "", "stored": False, "sha256": "", "sizeBytes": 0, "uploadedBy": "deleted", "notes": []}


def deletion_request_problem(existing: list[dict[str, Any]], customer_id: str) -> str | None:
    return "A deletion request is already being processed." if any(r["customerId"] == customer_id and r["status"] == "RECEIVED" for r in existing) else None
