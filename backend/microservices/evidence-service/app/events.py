"""Local copies from other services' events (backend/contracts/events/README.md). Every event carries the current state of
what is copied, so applying one again is harmless."""
from typing import Any

from sqlalchemy.orm import Session

from .db import InspectorView, JobView


def apply(session: Session, envelope: dict[str, Any]) -> None:
    payload = envelope.get("payload") or {}
    event_type = envelope.get("eventType")
    if event_type == "InspectorChanged":
        inspector_id = payload.get("inspectorId")
        if inspector_id:
            session.merge(InspectorView(inspector_id=inspector_id, user_id=payload.get("userId")))
            session.commit()
        return
    # Every job event carries the job's current state.
    job_id, status = payload.get("jobId"), payload.get("status")
    if job_id and status and "propertyId" in payload:
        session.merge(JobView(job_id=job_id, inspector_id=payload.get("inspectorId"), customer_id=payload.get("customerId"), status=status))
        session.commit()
