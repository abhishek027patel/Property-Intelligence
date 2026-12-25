"""Deletes what arrived of uploads that were started and never finished (decided 25 Dec 2026: after seven days), as in
backend/monolith/src/platform/upload-cleanup.ts. The record stays and says when it was cleared. The inspector's phone keeps
its own copy until the server has the file, so it starts such a file again. A finished upload is never touched."""
import logging
import threading
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.orm.exc import StaleDataError

from .db import Evidence, utcnow
from .storage import ObjectStorage

log = logging.getLogger("evidence-service.cleanup")
UNFINISHED = timedelta(days=7)
EVERY_SECONDS = 6 * 60 * 60


def _remove(storage: ObjectStorage, item: Evidence) -> None:
    if item.upload_id and not item.joined:
        storage.abort_multipart(item.object_key, item.upload_id)
    storage.delete(item.object_key)
    if item.thumbnail:
        storage.delete(item.thumbnail["objectKey"])


def clear_unfinished(session: Session, storage: ObjectStorage, now: datetime | None = None) -> int:
    if storage.provider == "none":
        return 0
    now = now or utcnow()
    cleared = 0
    ids = session.scalars(select(Evidence.id).where(Evidence.status == "UPLOAD_PENDING", Evidence.cleared_at.is_(None), Evidence.created_at < now - UNFINISHED)).all()
    for evidence_id in ids:
        item = session.get(Evidence, evidence_id, populate_existing=True)
        if item is None or item.status != "UPLOAD_PENDING" or item.cleared_at:
            continue
        # Marked first: if somebody finishes the upload at this moment, one of the two saves is refused.
        item.cleared_at = now
        try:
            session.commit()
        except StaleDataError:
            session.rollback()
            continue
        try:
            _remove(storage, item)
            cleared += 1
        except Exception:
            log.exception("An unfinished upload was not deleted; will retry")
            item.cleared_at = None
            session.commit()
    return cleared


def start(sessions: sessionmaker[Session], storage: ObjectStorage, stop: threading.Event, first: float = 300) -> threading.Thread:
    """Every six hours, starting a few minutes after the start. Several copies may run it: each file is cleared once."""
    def run() -> None:
        wait = first
        while not stop.wait(wait):
            wait = EVERY_SECONDS
            try:
                with sessions() as session:
                    n = clear_unfinished(session, storage)
                if n:
                    log.info("unfinished uploads deleted: %s", n)
            except Exception:
                log.exception("The upload clean-up failed; will retry")

    thread = threading.Thread(target=run, name="upload-cleanup", daemon=True)
    thread.start()
    return thread
