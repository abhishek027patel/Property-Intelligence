"""Vendor rules, word for word those of packages/domain/src/vendors.ts, checked against
packages/domain/test/vectors/vendors.json. Records are the API's own shapes (dicts with the names the apps use).

What must never blur: the five vendor states are separate facts, never one score; an estimate, a quote and what was paid
are three different things; every approved vendor has the same chance of a lead."""
import re
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from typing import Any

SERVICE_CATEGORIES = ["Waterproofing", "Electrical", "Plumbing", "Civil and structural repair", "Painting", "Carpentry", "Pest control", "Interior works"]
VENDOR_DOCUMENT_KINDS = ["GST certificate", "Trade licence", "Professional licence", "Insurance", "Other"]
LICENSED_CATEGORIES = ("Electrical",)
HISTORY_THRESHOLD = 3
LEAD_DAYS, MAX_INVITED, MAX_SHARED_PHOTOS = 14, 5, 6
QUOTE_DISCLOSURE = ("Vendors set their own prices. Property Intelligence does not do the work, take payments or guarantee the vendor's work, and receives no fee"
                    " from vendors in this version. Any future referral fee will be shown here before you accept.")
GSTIN = re.compile(r"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]")
PHONE = re.compile(r"\+91[6-9][0-9]{9}")
DAY = re.compile(r"[0-9]{4}-([0-9]{2})-([0-9]{2})")

Row = dict[str, Any]


def _whole(n: Any) -> bool:
    return isinstance(n, int) and not isinstance(n, bool)


def rupees(n: int) -> str:
    """₹1,26,000: the Indian grouping."""
    head, tail = str(n)[:-3], str(n)[-3:]
    return "₹" + (re.sub(r"\B(?=(\d\d)+$)", ",", head) + "," + tail if head else tail)


def parse_time(iso: str) -> datetime:
    return datetime.fromisoformat(iso.replace("Z", "+00:00"))


def iso(t: datetime) -> str:
    t = t.astimezone(UTC)
    return t.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t.microsecond // 1000:03d}Z"


def add_days(at: str, days: int) -> str:
    return iso(parse_time(at) + timedelta(days=days))


def day_in_india(at: str) -> str:
    return (parse_time(at) + timedelta(hours=5, minutes=30)).date().isoformat()


# ---------- vendors ----------


def vendor_profile_problems(p: Row) -> list[str]:
    years = p["yearsInBusiness"]
    return [message for wrong, message in (
        (len(p["businessName"].strip()) < 3, "Give the business name."),
        (len(p["contactName"].strip()) < 2, "Give a contact person's name."),
        (not PHONE.fullmatch(p["phone"]), "Give an Indian mobile number, like +91 98765 43210."),
        (p["gstin"] is not None and not GSTIN.fullmatch(p["gstin"]), "The GSTIN does not look right (15 characters, e.g. 23ABCDE1234F1Z5)."),
        (not p["categories"], "Choose at least one kind of work."),
        (any(c not in SERVICE_CATEGORIES for c in p["categories"]), "Choose kinds of work from the list."),
        (not p["cities"], "Choose at least one city you work in."),
        (years is not None and (not _whole(years) or not 0 <= years <= 100), "Years in business must be a whole number."),
        (len(p["about"]) > 1000, "Keep the description under 1,000 characters."),
    ) if wrong]


def _current(licence: Row, today: str) -> bool:
    return not licence["expiresOn"] or licence["expiresOn"] >= today


def vendor_states(v: Row, confirmed: int, today: str) -> Row:
    """The five states, each on its own (A.22)."""
    current = [x for x in v["licences"] if _current(x, today)]
    return {
        "registered": {"yes": True, "since": v["createdAt"]},
        "verified": {"yes": v["businessVerified"] is not None, "check": v["businessVerified"]},
        "licensed": {"categories": list(dict.fromkeys(x["category"] for x in current)), "expired": list(dict.fromkeys(x["category"] for x in v["licences"] if x not in current))},
        "platformApproved": {"yes": v["platformApproved"] is not None and v["suspended"] is None, "check": v["platformApproved"], "suspended": v["suspended"] is not None},
        "historicallyVerified": {"yes": confirmed >= HISTORY_THRESHOLD, "confirmedCompletions": confirmed, "needed": HISTORY_THRESHOLD},
    }


def _lacks_licence(v: Row, category: str, today: str) -> bool:
    return category in LICENSED_CATEGORIES and not any(x["category"] == category and _current(x, today) for x in v["licences"])


def lead_eligibility_problems(v: Row, category: str, city: str, today: str) -> list[str]:
    return [message for wrong, message in (
        (v["suspended"], "Suspended."),
        (v.get("dormantSince") or v.get("deletedAt"), "The account is not in use."),
        (not v["businessVerified"], "Business not verified yet."),
        (not v["platformApproved"], "Not approved yet."),
        (category not in v["categories"], f"Does not offer {category}."),
        (city.lower() not in [c.lower() for c in v["cities"]], f"Does not work in {city}."),
        (_lacks_licence(v, category, today), f"{category} needs a current professional licence."),
    ) if wrong]


def standing_problem(v: Row, category: str, today: str) -> str | None:
    """Why this vendor may not take on work now. Checked at every step, not only when a request is sent out."""
    if v["suspended"]:
        return "Your account is suspended."
    if not v["businessVerified"] or not v["platformApproved"]:
        return "Your business is not approved."
    return f"{category} needs a current professional licence." if _lacks_licence(v, category, today) else None


def vendor_decision_problem(v: Row, d: Row, today: str) -> str | None:
    if len((d["reason"] if d["type"] == "SUSPEND" else d["note"]).strip()) < 5:
        return "Say what you checked or why."
    match d["type"]:
        case "VERIFY_BUSINESS":
            return None if v["documents"] else "Check the business against an uploaded document (GST certificate or trade licence) first."
        case "ADD_LICENCE":
            if d["category"] not in v["categories"]:
                return f"The vendor does not offer {d['category']}."
            if len(d["number"].strip()) < 3 or len(d["authority"].strip()) < 3:
                return "Give the licence number and the authority that issued it."
            if d["expiresOn"] and d["expiresOn"] < today:
                return "That licence has expired."
            seen = any(x["kind"] in ("Professional licence", "Trade licence") for x in v["documents"])
            return None if seen else "Check the licence against an uploaded licence document first."
        case "APPROVE":
            if not v["businessVerified"]:
                return "Verify the business before approving."
            return "Already approved." if v["platformApproved"] and not v["suspended"] else None
        case "SUSPEND":
            return "Already suspended." if v["suspended"] else None
    return None if v["suspended"] else "Not suspended."


def apply_vendor_decision(v: Row, d: Row, by: str, at: str) -> Row:
    check = {"at": at, "by": by, "note": (d["reason"] if d["type"] == "SUSPEND" else d["note"]).strip()}
    match d["type"]:
        case "VERIFY_BUSINESS":
            change: Row = {"businessVerified": check}
        case "ADD_LICENCE":
            change = {"licences": [*(x for x in v["licences"] if x["category"] != d["category"]),
                                   {**check, "category": d["category"], "number": d["number"].strip(), "authority": d["authority"].strip(), "expiresOn": d["expiresOn"]}]}
        case "APPROVE":
            change = {"platformApproved": check, "suspended": None}
        case "SUSPEND":
            change = {"suspended": {**check, "reason": d["reason"].strip()}}
        case _:
            change = {"suspended": None}
    return {**v, **change, "updatedAt": at}


# ---------- quote requests ----------

HIDDEN_FROM_VENDORS = ("customerId", "customerEmail", "estimate", "estimateBasis", "invitedVendorIds", "consentAt", "designId", "design")


def lead_view(r: Row) -> Row:
    """What a vendor sees: never whose home it is, nor our estimate, so the price is the vendor's own."""
    design = r.get("design")
    return {**{k: x for k, x in r.items() if k not in HIDDEN_FROM_VENDORS}, "design": {"approximate": design["approximate"], "parts": design["parts"]} if design else None}


def looks_like_contact(text: str) -> bool:
    """A phone number (ten digits or more once spaces and dashes are gone) or an e-mail address."""
    if re.search(r"[0-9]{10}", re.sub(r"[\s-]", "", text)):
        return True
    for word in text.split():
        at = word.find("@")
        dot = word.find(".", at + 2)
        if at > 0 and at + 1 < dot < len(word) - 1:
            return True
    return False


def quote_request_problems(i: Row, allowed: list[str]) -> list[str]:
    photos = i["sharedEvidenceIds"]
    return [message for wrong, message in (
        (not i["consent"], "Agree to share the work description, the city, the property type and the chosen photos with up to five vendors."),
        (i["category"] not in SERVICE_CATEGORIES, "Choose the kind of work."),
        (len(i["title"].strip()) < 5, "Give the work a short title."),
        (len(i["scope"].strip()) < 20, "Describe the work in a sentence or two so vendors can price it."),
        (len(i["scope"]) > 2000, "Keep the description under 2,000 characters."),
        (looks_like_contact(i["scope"]) or looks_like_contact(i["title"]), "Leave out phone numbers and e-mail addresses: vendors get your contact only when you accept a quote."),
        (len(photos) > MAX_SHARED_PHOTOS, f"Share at most {MAX_SHARED_PHOTOS} photos."),
        (any(p not in allowed for p in photos), "Share only photos from this finding."),
    ) if wrong]


def _hash(text: str) -> int:
    """FNV-1a, so the order is the same on every run without favouring anyone."""
    h = 0x811C9DC5
    for c in text:
        h = ((h ^ ord(c)) * 0x01000193) & 0xFFFFFFFF
    return h


def match_vendors(vendors: list[Row], request_id: str, category: str, city: str, today: str) -> list[Row]:
    """Up to five who can do the work. Neutral (SSOT 137.10): no paid place and no rating; each request has its own order."""
    fit = [v for v in vendors if not lead_eligibility_problems(v, category, city, today)]
    return sorted(fit, key=lambda v: (_hash(f"{request_id}:{v['id']}"), v["id"]))[:MAX_INVITED]


def request_status(r: Row, now: str) -> str:
    return "EXPIRED" if r["status"] == "OPEN" and r["expiresAt"] < now else r["status"]


# ---------- quotes ----------


def quote_total(lines: list[Row]) -> int | float:
    return sum(x["amountInr"] for x in lines)


def quote_problems(q: Row, today: str) -> list[str]:
    def outside(key: str, low: int, high: int) -> bool:
        return not _whole(q[key]) or not low <= q[key] <= high

    lines, until = q["lines"], q["validUntil"]
    past = not DAY.fullmatch(until) or until < today
    return [message for wrong, message in (
        (not lines, "Add at least one line with what you will do and its price."),
        (len(lines) > 20, "Use at most 20 lines."),
        (any(len(x["description"].strip()) < 3 for x in lines), "Describe each line."),
        (any(not _whole(x["amountInr"]) or x["amountInr"] <= 0 for x in lines), "Each line needs a price in whole rupees."),
        (quote_total(lines) > 5_00_00_000, "The total looks too high; check the amounts."),
        (past, "The quote must be valid until today or later."),
        (not past and until > (date.fromisoformat(today) + timedelta(days=90)).isoformat(), "A quote can be valid for at most 90 days."),
        (outside("startWithinDays", 0, 180), "Say within how many days you can start (0–180)."),
        (outside("durationDays", 1, 365), "Say how many days the work takes (1–365)."),
        (outside("warrantyMonths", 0, 120), "Warranty must be 0–120 months."),
        (q["warrantyMonths"] > 0 and len(q["warrantyTerms"].strip()) < 10, "Say what the warranty covers."),
        (looks_like_contact(q["notes"]) or any(looks_like_contact(x["description"]) for x in lines), "Leave out phone numbers and e-mail addresses; the customer's choice shares contacts both ways."),
    ) if wrong]


def can_quote_problem(r: Row, v: Row, now: str, today: str) -> str | None:
    if v["id"] not in r["invitedVendorIds"]:
        return "This request was not sent to you."
    status = request_status(r, now)
    closed = None if status == "OPEN" else "This request has expired." if status == "EXPIRED" else "This request is no longer open."
    return standing_problem(v, r["category"], today) or closed


def against_estimate(total: int, estimate: Row | None) -> str | None:
    if not estimate:
        return None
    return "below" if total < estimate["min"] else "above" if total > estimate["max"] else "within"


def accept_problem(r: Row, q: Row, v: Row | None, now: str, today: str) -> str | None:
    if q["requestId"] != r["id"]:
        return "That quote is for another request."
    if request_status(r, now) != "OPEN":
        return "This request is no longer open."
    if q["status"] != "SUBMITTED":
        return "Only a current quote can be accepted."
    if q["validUntil"] < today:
        return "This quote has expired; ask the vendor to send a new one."
    if v is None or standing_problem(v, r["category"], today):
        return f"{q['vendorName']} cannot take on work through us right now. Please choose another quote."
    return None


# ---------- projects ----------

ACTIVE_PROJECT = ("AGREED", "IN_PROGRESS", "COMPLETED", "DISPUTED")
ACTORS = {
    "SET_MILESTONES": ("vendor",), "START": ("vendor",), "MILESTONE_DONE": ("vendor",), "CONFIRM_MILESTONE": ("customer",), "ADD_INVOICE": ("vendor",),
    "MARK_INVOICE_PAID": ("customer",), "DISPUTE_INVOICE": ("customer",), "ADD_COMPLETION_FILE": ("vendor",), "MARK_COMPLETED": ("vendor",),
    "CONFIRM_COMPLETION": ("customer", "staff"), "DISPUTE": ("customer",), "RESOLVE_DISPUTE": ("staff",), "CANCEL": ("customer", "vendor"),
}


def _is_date(day: str) -> bool:
    """As Date.parse reads it: the 30th of February passes, the 13th month does not."""
    m = DAY.fullmatch(day)
    return bool(m) and 1 <= int(m[1]) <= 12 and 1 <= int(m[2]) <= 31


def _find(rows: list[Row], row_id: str) -> Row | None:
    return next((x for x in rows if x["id"] == row_id), None)


def _first(*checks: tuple[Any, str]) -> str | None:
    return next((message for wrong, message in checks if wrong), None)


def _milestones_problem(p: Row, a: Row) -> str | None:
    if p["status"] != "AGREED":
        return "Milestones can be changed only before work starts."
    ms = a["milestones"]
    total = sum(m["amountInr"] for m in ms)
    return _first(
        (not 1 <= len(ms) <= 12, "Use 1 to 12 milestones."),
        (any(len(m["title"].strip()) < 3 for m in ms), "Name each milestone."),
        (any(not _whole(m["amountInr"]) or m["amountInr"] <= 0 for m in ms), "Each milestone needs an amount in whole rupees."),
        (any(not _is_date(m["dueOn"]) for m in ms), "Give each milestone a due date."),
    ) or (f"Milestones must add up to the agreed price, {rupees(p['contractInr'])} (now {rupees(total)})." if total != p["contractInr"] else None)


def _invoice_problem(p: Row, a: Row, today: str) -> str | None:
    if p["status"] not in ("IN_PROGRESS", "COMPLETED", "COMPLETION_CONFIRMED"):
        return "Invoices can be added once work has started."
    number, amount, gst = a["number"].strip(), a["amountInr"], a["gstInr"]
    with_gst = bool(p.get("gstIncluded"))  # the agreed price has the GST in it, so invoices count with theirs
    invoiced = sum(i["amountInr"] + (i["gstInr"] if with_gst else 0) for i in p["invoices"] if i["status"] != "DISPUTED")
    refused = _first(
        (not number or len(a["number"]) > 40, "Give the invoice number."),
        (not _whole(amount) or amount <= 0, "Give the amount in whole rupees."),
        (not _whole(gst) or gst < 0 or gst > amount * 0.28, "GST must be between 0 and 28% of the amount."),
        (not _is_date(a["issuedOn"]) or a["issuedOn"] > today, "Give the invoice date (not in the future)."),
        (any(i["number"].strip().lower() == number.lower() for i in p["invoices"]), "An invoice with that number is already recorded."),
        (a["milestoneId"] and not _find(p["milestones"], a["milestoneId"]), "Unknown milestone."),
        (a["milestoneId"] and any(i["milestoneId"] == a["milestoneId"] and i["status"] != "DISPUTED" for i in p["invoices"]), "This milestone is already invoiced."),
    )
    if refused:
        return refused
    return f"Invoices cannot exceed the agreed price, {rupees(p['contractInr'])} {'including' if with_gst else 'before'} GST." if invoiced + amount + (gst if with_gst else 0) > p["contractInr"] else None


def project_action_problem(p: Row, a: Row, actor: str, today: str) -> str | None:
    """Why this cannot happen now, or None."""
    status = p["status"]
    if actor not in ACTORS[a["type"]]:
        return "Not allowed for you."
    match a["type"]:
        case "SET_MILESTONES":
            return _milestones_problem(p, a)
        case "START":
            return _first((status != "AGREED", "Work has already started or ended."), (not p["milestones"], "Set the milestones first, so the customer can see the payment plan."))
        case "MILESTONE_DONE":
            m = _find(p["milestones"], a["milestoneId"])
            return _first((status != "IN_PROGRESS", "Work is not in progress."), (not m, "Unknown milestone."), (m and m["status"] != "PLANNED", "Already marked done."))
        case "CONFIRM_MILESTONE":
            m = _find(p["milestones"], a["milestoneId"])
            return _first((not m, "Unknown milestone."), (m and m["status"] != "DONE", "The vendor has not marked this milestone done."))
        case "ADD_INVOICE":
            return _invoice_problem(p, a, today)
        case "MARK_INVOICE_PAID":
            i = _find(p["invoices"], a["invoiceId"])
            return _first((not i, "Unknown invoice."), (i and i["status"] != "ISSUED", "Only an open invoice can be marked paid."),
                          (i and not (_is_date(a["paidOn"]) and i["issuedOn"] <= a["paidOn"] <= today), "Give the date you paid (on or after the invoice date, not in the future)."))
        case "DISPUTE_INVOICE":
            i = _find(p["invoices"], a["invoiceId"])
            return _first((not i, "Unknown invoice."), (i and i["status"] != "ISSUED", "Only an open invoice can be disputed."), (len(a["reason"].strip()) < 10, "Say what is wrong with the invoice."))
        case "ADD_COMPLETION_FILE":
            return _first((status not in ("IN_PROGRESS", "COMPLETED"), "Completion photos and documents can be added while work is in progress or awaiting confirmation."),
                          (len(p["completion"]) >= 20, "At most 20 completion files."))
        case "MARK_COMPLETED":
            return _first((status != "IN_PROGRESS", "Work is not in progress."), (any(m["status"] == "PLANNED" for m in p["milestones"]), "Mark every milestone done first."),
                          (not p["completion"], "Add at least one completion photo or document, so the customer can check the work."), (len(a["note"].strip()) < 10, "Say what was done."))
        case "CONFIRM_COMPLETION":
            return None if status == "COMPLETED" else "The vendor has not marked the work completed."
        case "DISPUTE":
            return _first((status not in ("IN_PROGRESS", "COMPLETED"), "Only work in progress or awaiting confirmation can be disputed."), (len(a["reason"].strip()) < 10, "Say what is wrong."))
        case "RESOLVE_DISPUTE":
            return _first((status != "DISPUTED", "There is no open dispute."), (a["outcome"] == "CONFIRM_COMPLETION" and not p["completion"], "There is no completion evidence to confirm."),
                          (len(a["note"].strip()) < 10, "Record how it was resolved."))
    return _first((status != "AGREED", "A project can be cancelled only before work starts; after that, raise a dispute."), (len(a["reason"].strip()) < 5, "Say why."))


def _confirmed(p: Row, today: str) -> Row:
    """The work is confirmed, and the warranty starts that day."""
    months, warranty = p["warrantyMonths"], None
    if months > 0:
        start = date.fromisoformat(today)
        ahead = start.month - 1 + months
        # A day the last month does not have runs on into the next one, as in JavaScript.
        end = date(start.year + ahead // 12, ahead % 12 + 1, 1) + timedelta(days=start.day - 1)
        warranty = {"months": months, "terms": p["warrantyTerms"], "startsOn": today, "endsOn": end.isoformat()}
    return {"status": "COMPLETION_CONFIRMED", "warranty": warranty}


def apply_project_action(p: Row, a: Row, by: str, at: str, new_id: Callable[[], str]) -> Row:
    """Applies an action that project_action_problem allowed."""
    def edited(rows: str, row_id: str, change: Row) -> Row:
        return {rows: [{**x, **change} if x["id"] == row_id else x for x in p[rows]]}

    match a["type"]:
        case "SET_MILESTONES":
            ms = [{"id": new_id(), "title": m["title"].strip(), "amountInr": m["amountInr"], "dueOn": m["dueOn"], "status": "PLANNED"} for m in a["milestones"]]
            change, what = {"milestones": ms}, "Milestones set"
        case "START":
            change, what = {"status": "IN_PROGRESS"}, "Work started"
        case "MILESTONE_DONE":
            change, what = edited("milestones", a["milestoneId"], {"status": "DONE"}), "Milestone marked done"
        case "CONFIRM_MILESTONE":
            change, what = edited("milestones", a["milestoneId"], {"status": "CONFIRMED"}), "Milestone confirmed by the customer"
        case "ADD_INVOICE":
            invoice = {"id": new_id(), "number": a["number"].strip(), **{k: a[k] for k in ("milestoneId", "amountInr", "gstInr", "issuedOn", "fileId")}, "status": "ISSUED", "paidOn": None}
            change, what = {"invoices": [*p["invoices"], invoice]}, f"Invoice {invoice['number']} added"
        case "MARK_INVOICE_PAID":
            change, what = edited("invoices", a["invoiceId"], {"status": "PAID", "paidOn": a["paidOn"]}), "Invoice marked paid by the customer"
        case "DISPUTE_INVOICE":
            change, what = edited("invoices", a["invoiceId"], {"status": "DISPUTED"}), f"Invoice disputed: {a['reason'].strip()}"
        case "ADD_COMPLETION_FILE":
            change, what = {"completion": [*p["completion"], {"fileId": a["fileId"], "fileName": a["fileName"], "note": a["note"].strip(), "uploadedAt": at}]}, "Completion file added"
        case "MARK_COMPLETED":
            change, what = {"status": "COMPLETED", "completionNote": a["note"].strip()}, "Work marked completed by the vendor"
        case "CONFIRM_COMPLETION":
            change, what = _confirmed(p, day_in_india(at)), "Completion confirmed"
        case "DISPUTE":
            change, what = {"status": "DISPUTED", "disputeReason": a["reason"].strip()}, "Disputed by the customer"
        case "RESOLVE_DISPUTE":
            outcome = a["outcome"]
            end = _confirmed(p, day_in_india(at)) if outcome == "CONFIRM_COMPLETION" else {"status": "IN_PROGRESS" if outcome == "CONTINUE" else "CANCELLED"}
            change, what = {**end, "disputeReason": None}, f"Dispute resolved ({outcome.lower().replace('_', ' ')}): {a['note'].strip()}"
        case _:
            change, what = {"status": "CANCELLED"}, f"Cancelled: {a['reason'].strip()}"
    return {**p, **change, "history": [*p["history"], {"at": at, "by": by, "action": what}]}


def project_to_passport_event(p: Row) -> Row:
    """Confirmed work for the property's Passport. The owner confirmed it; nobody of ours checked it, so it stays owner reported."""
    done = next((h for h in reversed(p["history"]) if h["action"] == "Completion confirmed" or h["action"].startswith("Dispute resolved (confirm")), None)
    paid = [i for i in p["invoices"] if i["status"] == "PAID"]
    w = p["warranty"]
    return {
        "id": f"PP-{p['id']}", "date": day_in_india(done["at"] if done else p["createdAt"]), "title": p["title"],
        "kind": "Renovation" if p["category"] in ("Interior works", "Carpentry") else "Repair", "verification": "OWNER_REPORTED", "provider": p["vendorName"],
        "actualCost": sum(i["amountInr"] + i["gstInr"] for i in paid) if paid else None, "documents": [c["fileId"] for c in p["completion"]], "evidenceCount": len(p["completion"]),
        "warranty": f"{w['months']} months, until {w['endsOn']}: {w['terms']}" if w else None,
    }


# ---------- unused accounts, and deleting one ----------


def vendor_account_holds(projects: list[Row], quotes: list[Row], today: str, deleting: bool) -> list[str]:
    """What keeps an unused vendor account as it is. A running warranty only stops its deletion: the customer may need the vendor."""
    return [
        *(f"Project {p['id']} is still open." for p in projects if p["status"] not in ("COMPLETION_CONFIRMED", "CANCELLED")),
        *(f"Quote {q['id']} waits for the customer until {q['validUntil']}." for q in quotes if q["status"] == "SUBMITTED" and q["validUntil"] >= today),
        *(f"The warranty for {p['id']} runs until {p['warranty']['endsOn']}." for p in projects
          if deleting and p["status"] == "COMPLETION_CONFIRMED" and p["warranty"] and p["warranty"]["endsOn"] >= today),
    ]


def vendor_deletion_plan(vendor: Row | None, projects: list[Row], quotes: list[Row], credentials: int, today: str) -> Row:
    """What deleting a vendor's account does, as staff and the vendor see it first. `credentials`: files uploaded for checks."""
    own = bool(vendor and not vendor.get("deletedAt"))

    def many(n: int, what: str) -> str:
        return f"{n} {what}{'' if n == 1 else 's'}"

    return {
        "holds": vendor_account_holds(projects, quotes, today, True) if own else [],
        "erase": ["Business profile: contact person, phone, e-mail, GSTIN, description, licences and our checks of them.", f"{many(credentials, 'file')} uploaded for our checks."] if own else [],
        "anonymise": [],
        "retain": [{"what": f"{many(len(projects), 'project')} and {many(len(quotes), 'quote')}, with the business name, invoices and warranty",
                    "why": "They are the customers' records of work on their homes."}] if own else [],
        "counts": {"jobsAnonymised": 0, "casesAnonymised": 0, "documentsErased": credentials if own else 0, "propertiesUnlinked": 0, "consentsUnlinked": 0},
    }


def erased_vendor(v: Row, at: str) -> Row:
    """The record without anything about a person. Projects keep the business name: the customer's record of who did the work."""
    return {"id": v["id"], "userId": f"deleted:{v['id']}", "email": None, "businessName": "Deleted vendor", "contactName": "Deleted vendor", "phone": "", "gstin": None,
            "categories": v["categories"], "cities": v["cities"], "yearsInBusiness": None, "about": "", "createdAt": v["createdAt"], "updatedAt": at, "documents": [],
            "businessVerified": None, "licences": [], "platformApproved": None, "suspended": None, "dormantSince": None, "deletedAt": at}
