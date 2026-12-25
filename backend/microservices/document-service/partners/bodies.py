"""What each request must look like, with the same limits as the monolith's (backend/monolith/src/modules/vendors). A field of
the wrong kind is refused as "validation" with its name; whether what it says makes sense is for the rules."""
import re
from collections.abc import Callable
from datetime import date
from typing import Any

from documents.views import Problem

from . import rules

Errors = list[dict[str, str]]
Check = Callable[[Any, str, Errors], Any]


def _refuse(errors: Errors, path: str, message: str) -> None:
    errors.append({"field": path, "code": "invalid", "message": message})


def text(longest: int, shortest: int = 0, trim: bool = False, pattern: str | None = None, message: str = "This is not in the right form.") -> Check:
    def check(value: Any, path: str, errors: Errors) -> Any:
        if not isinstance(value, str) or "\x00" in value or re.search("[\ud800-\udfff]", value):
            return _refuse(errors, path, "Text is expected.")
        value = value.strip() if trim else value
        if not shortest <= len(value) <= longest:
            return _refuse(errors, path, f"Use {shortest} to {longest} characters.")
        if pattern and not re.fullmatch(pattern, value):
            return _refuse(errors, path, message)
        return value
    return check


def number(whole: bool = False, low: float | None = None, high: float | None = None) -> Check:
    def check(value: Any, path: str, errors: Errors) -> Any:
        if isinstance(value, bool) or not isinstance(value, int | float):
            return _refuse(errors, path, "A number is expected.")
        value = int(value) if isinstance(value, float) and value.is_integer() else value  # 5.0 is 5, as in JavaScript
        if (whole and not isinstance(value, int)) or (low is not None and value < low) or (high is not None and value > high) or abs(value) > 9e15:
            return _refuse(errors, path, "This number is not possible here.")
        return value
    return check


def yes_or_no(value: Any, path: str, errors: Errors) -> Any:
    return value if isinstance(value, bool) else _refuse(errors, path, "Yes or no is expected.")


def one_of(choices: list[str]) -> Check:
    return lambda value, path, errors: value if isinstance(value, str) and value in choices else _refuse(errors, path, "Choose one from the list.")


def day(value: Any, path: str, errors: Errors) -> Any:
    try:
        if isinstance(value, str) and rules.DAY.fullmatch(value) and date.fromisoformat(value):
            return value
    except ValueError:
        pass
    return _refuse(errors, path, "A date like 2026-12-31 is expected.")


def maybe(check: Check) -> Check:
    return lambda value, path, errors: None if value is None else check(value, path, errors)


def many(check: Check, most: int) -> Check:
    def listed(value: Any, path: str, errors: Errors) -> Any:
        if not isinstance(value, list) or len(value) > most:
            return _refuse(errors, path, f"A list of at most {most} is expected.")
        return [check(v, f"{path}.{i}", errors) for i, v in enumerate(value)]
    return listed


class _Missing:
    pass


def shape(fields: dict[str, Check], optional: tuple[str, ...] = ()) -> Check:
    """Fields we do not know are left out, as they always were."""
    def check(value: Any, path: str, errors: Errors) -> Any:
        if not isinstance(value, dict):
            return _refuse(errors, path, "An object is expected.")
        return {k: None if k in optional and k not in value else field(value.get(k, _Missing()), f"{path}.{k}" if path else k, errors) for k, field in fields.items()}
    return check


def by_type(kinds: dict[str, dict[str, Check]]) -> Check:
    def check(value: Any, path: str, errors: Errors) -> Any:
        kind = value.get("type") if isinstance(value, dict) else None
        if not isinstance(kind, str) or kind not in kinds:
            return _refuse(errors, "type", "Choose one from the list.")
        return {"type": kind, **shape(kinds[kind])(value, path, errors)}
    return check


def read(check: Check, body: Any) -> dict[str, Any]:
    errors: Errors = []
    value = check(body, "", errors)
    if errors:
        raise Problem(400, "validation", "Request is not valid", "One or more fields are invalid.", errors)
    return value


category, note, some_id = one_of(rules.SERVICE_CATEGORIES), text(600), text(60)

PROFILE = shape({
    "businessName": text(120, trim=True), "contactName": text(80, trim=True), "phone": text(20, trim=True),
    "gstin": maybe(lambda v, path, errors: text(15, trim=True)(v.upper() if isinstance(v, str) else v, path, errors)),
    "categories": many(category, len(rules.SERVICE_CATEGORIES)), "cities": many(text(60, 2, trim=True), 20), "yearsInBusiness": maybe(number(whole=True)), "about": text(1200),
})
UPLOAD = shape({
    "purpose": one_of(["credential", "invoice", "completion"]), "fileName": text(160, 1, trim=True), "contentType": one_of(["application/pdf", "image/jpeg", "image/png"]),
    "sizeBytes": number(whole=True, low=1, high=20 * 1024 * 1024), "sha256": text(64, pattern="[a-f0-9]{64}"),
})
PAPER = shape({"fileId": some_id, "kind": one_of(rules.VENDOR_DOCUMENT_KINDS)})
DECISION = by_type({
    "VERIFY_BUSINESS": {"note": note}, "APPROVE": {"note": note}, "SUSPEND": {"reason": note}, "REINSTATE": {"note": note},
    "ADD_LICENCE": {"category": category, "number": some_id, "authority": text(120), "expiresOn": maybe(day), "note": note},
})
REQUEST = shape({
    "findingId": maybe(some_id), "category": category, "title": text(140), "scope": text(2400),
    "sharedEvidenceIds": many(text(80), rules.MAX_SHARED_PHOTOS + 4), "consent": yes_or_no,
})
ACCEPT = shape({"quoteId": some_id, "phone": maybe(text(20, trim=True, pattern=rules.PHONE.pattern, message="Use an Indian mobile number, like +919876543210."))}, optional=("phone",))
CLOSE = shape({"reason": text(300, trim=True)})
QUOTE = shape({
    "lines": many(shape({"description": text(200), "amountInr": number()}), 25), "gstIncluded": yes_or_no, "validUntil": text(10),
    "startWithinDays": number(), "durationDays": number(), "warrantyMonths": number(), "warrantyTerms": note, "notes": text(1200),
})
ACTION = by_type({
    "SET_MILESTONES": {"milestones": many(shape({"title": text(120), "amountInr": number(), "dueOn": text(10)}), 14)},
    "START": {}, "CONFIRM_COMPLETION": {}, "MILESTONE_DONE": {"milestoneId": some_id}, "CONFIRM_MILESTONE": {"milestoneId": some_id},
    "ADD_INVOICE": {"number": text(40), "milestoneId": maybe(some_id), "amountInr": number(), "gstInr": number(), "issuedOn": text(10), "fileId": maybe(some_id)},
    "MARK_INVOICE_PAID": {"invoiceId": some_id, "paidOn": text(10)}, "DISPUTE_INVOICE": {"invoiceId": some_id, "reason": note},
    "ADD_COMPLETION_FILE": {"fileId": some_id, "fileName": text(160), "note": text(300)}, "MARK_COMPLETED": {"note": text(1200)}, "DISPUTE": {"reason": text(1200)},
    "RESOLVE_DISPUTE": {"outcome": one_of(["CONTINUE", "CONFIRM_COMPLETION", "CANCEL"]), "note": text(1200)}, "CANCEL": {"reason": note},
})
