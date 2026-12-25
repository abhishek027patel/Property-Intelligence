"""AI help for staff (SSOT 24-28, 84): reading a document, wording a report, checking a photo. The service that owns the record
asks here, over /internal; it checks who may ask, and keeps the result. This service alone knows the model provider and its
key, checks that the feature passed its evaluation, checks the answer, and logs every call without its content."""
import os
from collections.abc import Callable

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .ai_data import DOCUMENT_FIELDS, FEATURES
from .ai_rules import (
    Unusable,
    document_message,
    parse_document_review,
    parse_photo_note,
    parse_report_draft,
    photo_message,
    report_message,
)
from .db import AiRequest, get_session
from .internal import internal_only
from .llm import Attachment, Completion, LLMProvider, Message, ProviderNotConfigured, get_provider, model_for
from .problems import Problem, not_found

router = APIRouter(prefix="/internal/ai", dependencies=[Depends(internal_only)])

NOT_RELEASED = {
    "assistant": ("The assistant is not ready yet", "The assistant cannot answer questions yet. Your report and its evidence have the details; our team can help from Help."),
    "document-review": ("AI document review is not released", "It has not passed its evaluation for the current prompt yet (SSOT 25). Review the document by hand."),
    "report-draft": ("AI report drafting is not released", "It has not passed its evaluation for the current prompt yet (SSOT 25). Write the report by hand."),
    "photo-check": ("AI photo check is not released", "It has not passed its evaluation for the current prompt yet (SSOT 25). Check the photo by eye."),
}
UNUSABLE = {
    "document-review": ("The AI review could not be used", "Try again or review the document by hand."),
    "report-draft": ("The AI draft could not be used", "Try again or write the report by hand."),
    "photo-check": ("The AI photo note could not be used", "Try again or check the photo by eye."),
}


def require_released(feature: str) -> None:
    if not FEATURES[feature]["released"] and os.environ.get("AI_ALLOW_UNEVALUATED") != "true":
        raise Problem(503, "ai-not-released", *NOT_RELEASED[feature])


def ask(session: Session, provider: LLMProvider, feature: str, subject: str, message: Message, use: Callable[[Completion], dict]) -> dict:
    """One question to the model, logged whatever happens. `use` checks the answer and may raise Unusable."""
    f = FEATURES[feature]
    log = AiRequest(feature=feature, provider=provider.name, model=None, prompt_version=f["prompt_version"], status="error", property_id=subject)
    try:
        completion = provider.complete(model_for(provider, f["tier"]), [Message("system", f["prompt"]), message], f["max_output_tokens"])
        log.provider, log.model = completion.provider, completion.model
        log.input_tokens, log.output_tokens, log.latency_ms = completion.input_tokens, completion.output_tokens, completion.latency_ms
        result = use(completion)
        log.status = "ok"
        return result
    except ProviderNotConfigured:
        log.status = "not-configured"
        raise
    finally:
        session.add(log)
        session.commit()


class File(BaseModel):
    mediaType: str = Field(pattern=r"^(application/pdf|image/jpeg|image/png)$")
    base64: str
    name: str


class DocumentReview(BaseModel):
    propertyId: str
    type: str
    file: File


class ReportDraft(BaseModel):
    draft: dict


class PhotoItem(BaseModel):
    label: str
    category: str
    observation: str = ""


class PhotoCheck(BaseModel):
    jobId: str
    item: PhotoItem
    file: File


def _help(session: Session, provider: LLMProvider, feature: str, subject: str, text: str, file: File | None, parse: Callable[[str], dict]) -> dict:
    require_released(feature)
    attachments = (Attachment(file.mediaType, file.base64, file.name),) if file else ()
    try:
        return ask(session, provider, feature, subject, Message("user", text, attachments), lambda c: {
            **parse(c.text), "promptVersion": FEATURES[feature]["prompt_version"], "provider": c.provider, "model": c.model})
    except Unusable as e:
        title, advice = UNUSABLE[feature]
        raise Problem(502, "ai-output-unusable", title, f"{e} {advice}") from e


@router.get("/{feature}")
def released(feature: str):
    """Asked first, so nobody reads a file for a feature that is switched off."""
    if feature not in FEATURES:
        raise not_found(f"AI feature {feature}")
    require_released(feature)
    return {"promptVersion": FEATURES[feature]["prompt_version"]}


@router.post("/document-review")
def document_review(body: DocumentReview, session: Session = Depends(get_session), provider: LLMProvider = Depends(get_provider)):
    if body.type not in DOCUMENT_FIELDS:
        raise not_found(f"Document type {body.type}")
    return _help(session, provider, "document-review", body.propertyId, document_message(body.type), body.file, lambda t: parse_document_review(t, body.type))


@router.post("/report-draft")
def report_draft(body: ReportDraft, session: Session = Depends(get_session), provider: LLMProvider = Depends(get_provider)):
    return _help(session, provider, "report-draft", body.draft["propertyId"], report_message(body.draft), None, lambda t: parse_report_draft(t, body.draft))


@router.post("/photo-check")
def photo_check(body: PhotoCheck, session: Session = Depends(get_session), provider: LLMProvider = Depends(get_provider)):
    return _help(session, provider, "photo-check", body.jobId, photo_message(body.item.model_dump()), body.file, parse_photo_note)
