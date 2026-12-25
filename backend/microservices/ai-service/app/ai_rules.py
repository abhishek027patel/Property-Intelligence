"""What the AI features send to a model and what they accept back (packages/domain/src/ai-*.ts). The shared cases are in
packages/domain/test/vectors/ai-help.json. A model's answer that claims what nobody may claim is never used."""
import json
import re

from .ai_data import DOCUMENT_FIELDS

ANY_CASE = re.IGNORECASE | re.ASCII
REPORT_FORBIDDEN = re.compile(r"\b(passed|certif(?:y|ies|ied)|guarantee(?:s|d)?|100% safe|structurally safe|title (?:is )?clear|no risk)\b", ANY_CASE)
DRAFT_FORBIDDEN = [re.compile(p, ANY_CASE) for p in (
    r"\b(professionally|independently)\s+verified\b", r"\bverified by (an? )?(engineer|professional|expert)\b", r"\b(engineer|professional)\s+(has\s+)?confirmed\b",
    r"\bsafe to (buy|purchase|proceed|occupy)\b", r"\bno (issues|problems|defects) (were )?(found|exist)\b", r"\b(all|every) systems? (are|were|is) (fine|ok|okay|in good (condition|order))\b")]
PHOTO_FORBIDDEN = [re.compile(p, ANY_CASE) for p in (
    r"\b(caused by|due to|because of|the cause is|result of)\b", r"\b(no (defects?|issues?|problems?|damage)|nothing wrong)\b",
    r"\b(verified|certif(?:y|ied|ies)|guarantee[sd]?|structurally (safe|sound)|safe to)\b")]
DOCUMENT_FORBIDDEN = [re.compile(p, ANY_CASE) for p in (
    r"\b(title|ownership)\b[^.]{0,40}\b(is|are|appears?|seems?)\s+(clear|clean|valid|good|marketable|free)", r"\bclear\s+(and\s+marketable\s+)?title\b", r"\bmarketable title\b",
    r"\bguarantee[sd]?\b", r"\blegally (valid|sound|safe|compliant)\b", r"\bsafe to (buy|purchase|proceed)\b", r"\bno legal (issues?|problems?|risks?)\b")]
ANSWER_FORBIDDEN = [re.compile(p, ANY_CASE) for p in (
    r"\b(title|ownership) is (clear|clean|valid|genuine)\b", r"\bclear title\b(?! (cannot|can't|is not|has not))", r"\b(is|are) (structurally )?(completely |perfectly )?safe\b",
    r"\byou (should|can) (definitely |safely )?buy\b", r"\b(eligible|approved) for a? ?(home )?(loan|insurance)\b")]
DENIED = re.compile(r"\b(cannot|can't|can not|unable to|could not|couldn't|whether)\b", ANY_CASE)
RECORD_ID = re.compile(r"\b(?:F|DOC|EV)-[A-Z0-9]+(?:-[A-Z0-9]+)*\b", re.ASCII)


class Unusable(Exception):
    """The model's answer cannot be used; the message says why, for staff."""


def _first(patterns: list[re.Pattern[str]], text: str) -> str | None:
    return next((m[0] for p in patterns if (m := p.search(text))), None)


def draft_forbidden(text: str) -> str | None:
    return _first([REPORT_FORBIDDEN, *DRAFT_FORBIDDEN], text)


def _text(value: object, most: int) -> str:
    return value.strip()[:most] if isinstance(value, str) else ""


def _refuse(_value: str) -> None:
    raise ValueError("not JSON")


def _object(output: str) -> dict:
    start, end = output.find("{"), output.rfind("}")
    if start < 0 or end <= start:
        raise Unusable("The model did not return JSON.")
    try:
        found = json.loads(output[start:end + 1], parse_constant=_refuse)
    except (ValueError, RecursionError) as e:
        raise Unusable("The model returned invalid JSON.") from e
    return found


def _list(value: object) -> list:
    return value if isinstance(value, list) else []


def _warnings(raw: dict) -> list[str]:
    return [w[:300] for w in _list(raw.get("warnings")) if isinstance(w, str)][:10]


# ---- Document review ----

def document_message(doc_type: str) -> str:
    fields = "\n".join(f"- {key}: {label}" for key, label in DOCUMENT_FIELDS[doc_type])
    return f"Document type (as labelled by the uploader): {doc_type}.\nFields to extract:\n{fields}\n\nThe document is attached."


def parse_document_review(output: str, doc_type: str) -> dict:
    raw = _object(output)
    summary = _text(raw.get("summary"), 1200)
    if len(summary) < 20:
        raise Unusable("The model returned no usable summary.")
    if claim := _first(DOCUMENT_FORBIDDEN, summary):
        raise Unusable(f'The summary makes a claim a document review cannot make: "{claim}".')
    labels, warnings, fields = dict(DOCUMENT_FIELDS[doc_type]), _warnings(raw), []
    for item in _list(raw.get("fields")):
        if not isinstance(item, dict):
            continue
        key = item.get("key")
        if not isinstance(key, str) or key not in labels:
            shown = key if isinstance(key, str) else "undefined" if "key" not in item else json.dumps(key)
            warnings.append(f"Ignored a detail this document type does not use ({shown[:40]}).")
            continue
        if any(f["key"] == key for f in fields):
            continue
        value, quote, page = _text(item.get("value"), 300), _text(item.get("quote"), 300), item.get("page")
        if not value or not quote:
            warnings.append(f'Ignored "{labels[key]}": no exact words from the document were given.')
            continue
        whole = isinstance(page, int | float) and not isinstance(page, bool) and page == int(page) and page >= 1
        fields.append({"key": key, "label": labels[key], "value": value, "page": int(page) if whole else None, "quote": quote})
    return {"summary": summary, "fields": fields, "warnings": warnings}


# ---- Report draft ----

def draft_lines(draft: dict) -> list[str]:
    """The facts the model may use, as plain lines."""
    return [
        f"Property: {draft['propertyTitle']}, {draft['location']}. Inspected on: {draft.get('inspectedOn') or 'not recorded'}.",
        *(f"System {s['system']}: {s.get('coverage') or 'coverage not chosen'}{f' ({s["note"]})' if s.get('note') else ''}" for s in draft["systems"]),
        *(f"Finding {f['id']} | {f['title']} | system {f['system']} | location {f.get('location') or 'not recorded'} | severity {f['severity']} | verification {f['verification']} "
          f"| observation: {f.get('summary') or 'none recorded'} | evidence: {f.get('confidenceBasis') or 'none recorded'}" for f in draft["findings"]),
    ]


def report_message(draft: dict) -> str:
    return "Inspection record:\n" + "\n".join(draft_lines(draft))


def parse_report_draft(output: str, draft: dict) -> dict:
    raw = _object(output)
    signal, summary, steps = _text(raw.get("decisionSignal"), 140), _text(raw.get("summary"), 1200), _text(raw.get("nextSteps"), 800)
    if not signal or len(summary) < 40 or not steps:
        raise Unusable("The model left out the decision signal, summary or next steps.")
    for label, value in (("decision signal", signal), ("summary", summary), ("next steps", steps)):
        if bad := draft_forbidden(value):
            raise Unusable(f'The {label} says "{bad}", which a report cannot claim.')
    known, seen, warnings, findings = {f["id"] for f in draft["findings"]}, set(), _warnings(raw), []
    for item in _list(raw.get("findings")):
        if not isinstance(item, dict | list):
            continue
        f = item if isinstance(item, dict) else {}
        finding_id = f["id"] if isinstance(f.get("id"), str) else ""
        if finding_id not in known:
            warnings.append(f"Ignored a suggestion for an unknown finding ({finding_id[:40] or 'no id'}).")
            continue
        if finding_id in seen:
            continue
        words = {k: _text(f.get(k), 600) for k in ("summary", "recommendation", "confidenceBasis")}
        if bad := draft_forbidden(" ".join(words.values())):
            warnings.append(f'Ignored the suggestion for {finding_id}: it says "{bad}".')
            continue
        seen.add(finding_id)
        findings.append({"id": finding_id, **words})
    return {"decisionSignal": signal, "summary": summary, "nextSteps": steps, "findings": findings, "warnings": warnings}


# ---- Photo check ----

def photo_message(item: dict) -> str:
    return f"Checklist item: {item['label']} ({item['category']}).\nInspector's observation: {item.get('observation') or 'none recorded'}\nThe photo is attached."


def parse_photo_note(output: str) -> dict:
    raw = _object(output)
    description = _text(raw.get("description"), 400)
    if len(description) < 10:
        raise Unusable("The model gave no description.")
    if bad := _first(PHOTO_FORBIDDEN, description):
        raise Unusable(f'The description says "{bad}": a photo note describes what is visible only.')
    matches, quality = raw.get("matchesItem"), raw.get("quality")
    if matches not in ("yes", "no", "unclear") or quality not in ("usable", "blurry", "too-dark", "not-the-property"):
        raise Unusable("The model did not say whether the photo fits the item and is usable.")
    warnings, concerns = [], []
    for c in _list(raw.get("visibleConcerns")):
        text = _text(c, 120)
        if not text:
            continue
        if claim := _first(PHOTO_FORBIDDEN, text):
            warnings.append(f'Ignored a concern that says "{claim}".')
        elif len(concerns) < 5:
            concerns.append(text)
    return {"description": description, "matchesItem": matches, "quality": quality, "visibleConcerns": concerns, "warnings": warnings}


# ---- The customer's assistant ----

def assistant_records(w: dict) -> dict:
    """What the assistant may know: a small part of this property's workspace (SSOT 27)."""
    report, records = w["report"], w["records"]
    return {
        "property": w["property"], "confidence": report["confidence"], "systems": report.get("systems", []), "findings": report.get("findings", []),
        "costs": [{"label": line["label"], **line["range"], "source": line["source"]} for line in records["costs"]["lines"]], "documents": records.get("documents", []),
    }


def assistant_context(r: dict, question: str) -> str:
    q, p, c = question.lower(), r["property"], r["confidence"]
    parts = [f"Property {p['id']}: {p['title']}, {p['location']}.", f"Report confidence: {c['band']} ({c['basis']}).",
             *(f"System {s['system']}: {s['coverage']}{f' ({s["note"]})' if s.get('note') else ''}" for s in r["systems"]),
             *(f"Finding {f['id']} [{f['severity']}, {f['verification']}, {f['issue']}]: {f['title']} — {f['summary']}" for f in r["findings"])]
    if re.search("cost|price|negotiat|spend|budget|repair|fix|money|year", q):
        parts += [f"Cost {x['label']}: ₹{x['min']}–₹{x['max']} ({x['source']}, an estimate)" for x in r["costs"]]
    if re.search("document|certificate|title|deed|paper|legal|owner", q):
        parts += [f"Document {d['id']} {d['type']}: {d['status']}" for d in r["documents"]]
    return "\n".join(parts)


def _figures(text: str, pattern: str) -> list[str]:
    return [n.replace(",", "").removesuffix(".") for n in re.findall(pattern, text, re.ASCII)]


def assistant_forbidden(text: str) -> str | None:
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", text):
        claim = draft_forbidden(sentence) or _first(ANSWER_FORBIDDEN, sentence)
        # "I cannot say that the title is clear" is a refusal, not a claim.
        if claim and not DENIED.search(sentence[:sentence.index(claim)]):
            return claim
    return None


def parse_answer(output: str, r: dict, question: str) -> dict:
    """The model's text as an answer with checked citations, or Unusable when it may not be shown."""
    body, context = output.strip(), assistant_context(r, question)
    if len(body) < 10:
        raise Unusable("The model gave no answer.")
    if claim := assistant_forbidden(body):
        raise Unusable(f'The answer says "{claim}", which nobody may claim.')
    ids = list(dict.fromkeys(RECORD_ID.findall(body)))
    known = {**{f["id"]: {"id": f["id"], "label": f["title"], "findingId": f["id"]} for f in r["findings"]}, **{d["id"]: {"id": d["id"], "label": d["type"]} for d in r["documents"]}}
    if unknown := [i for i in ids if i not in known and i not in context]:
        raise Unusable(f"The answer names records that do not exist: {', '.join(unknown)}.")
    have = set(_figures(f"{context} {question}", r"\d[\d,.]*\d|\d"))
    if invented := [n for n in _figures(body, r"\d[\d,.]*\d") if len(n) >= 2 and n not in have]:
        raise Unusable(f"The answer has figures that are not in the records: {', '.join(invented)}.")
    return {"headline": body.split("\n")[0][:160], "body": body, "citations": [known[i] for i in ids if i in known]}
