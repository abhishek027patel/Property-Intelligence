"""Deletes what arrived of documents that were never finished (decided 25 Dec 2026: after seven days), as in
backend/monolith/src/platform/upload-cleanup.ts. The record stays and says when it was cleared; a finished document is never
touched. Runs in `python manage.py kafka`, every six hours."""
import logging
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from partners.models import PartnerFile
from partners.router import PARTNERS
from partners.rules import iso

from .models import Document
from .storage import ObjectStorage

log = logging.getLogger("document-service.cleanup")
UNFINISHED = timedelta(days=7)
EVERY_SECONDS = 6 * 60 * 60


def clear_unfinished(storage: ObjectStorage) -> int:
    if storage.provider == "none":
        return 0
    at, cleared = timezone.now(), 0
    waiting = Document.objects.filter(stored=False, cleared_at=None, uploaded_at__lt=at - UNFINISHED)
    for doc in list(waiting):
        # Marked first and only while it is still unfinished. Someone who finishes it at this moment has a checked copy under
        # another name, so deleting this one does no harm.
        if not Document.objects.filter(id=doc.id, stored=False, cleared_at=None).update(cleared_at=at):
            continue
        try:
            storage.delete(doc.object_key)
            cleared += 1
        except Exception:
            log.exception("An unfinished document was not deleted; will retry")
            Document.objects.filter(id=doc.id).update(cleared_at=None)
    for row in list(PartnerFile.objects.filter(stored=False, cleared_at=None, uploaded_at__lt=iso(at - UNFINISHED))):
        if not mark(row.id, iso(at)):
            continue
        try:
            storage.delete(row.body["objectKey"])
            cleared += 1
        except Exception:
            log.exception("An unfinished vendor file was not deleted; will retry")
            mark(row.id, None)
    return cleared


def mark(file_id: str, at: str | None) -> bool:
    """Says when a vendor's file was cleared, only while it is still unfinished."""
    with transaction.atomic(using=PARTNERS):
        row = PartnerFile.objects.select_for_update().filter(id=file_id, stored=False).first()
        if row is None or (at and row.cleared_at):
            return False
        row.put({**{k: v for k, v in row.body.items() if k != "clearedAt"}, **({"clearedAt": at} if at else {})})
        return True
