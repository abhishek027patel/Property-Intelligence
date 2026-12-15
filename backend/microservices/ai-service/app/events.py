"""Local copies from other services' events (backend/contracts/events/README.md). Replays are harmless."""
from typing import Any

from sqlalchemy.orm import Session

from .db import AiPriceRow, FeatureRow, PropertyOwner, WorkspaceView


def apply(session: Session, envelope: dict[str, Any]) -> None:
    payload = envelope.get("payload") or {}
    event_type = envelope.get("eventType")
    if event_type == "PropertyCreated" and payload.get("propertyId"):
        session.merge(PropertyOwner(property_id=payload["propertyId"], created_by=payload.get("createdBy", "")))
    elif event_type == "ReportPublished" and isinstance(payload.get("workspace"), dict) and payload.get("propertyId"):
        current = session.get(WorkspaceView, payload["propertyId"])
        if current is not None and current.is_sample:
            return  # the public sample is never replaced
        session.merge(WorkspaceView(property_id=payload["propertyId"], body=payload["workspace"], is_sample=False))
    elif event_type == "SettingsChanged" and isinstance(payload.get("aiPrices"), list):
        session.query(AiPriceRow).delete()
        for p in payload["aiPrices"]:
            session.add(AiPriceRow(provider=p["provider"], model=p["model"], input_per_million_inr=p["inputPerMillionInr"],
                                   output_per_million_inr=p["outputPerMillionInr"]))
        # The assistant switch (Admin · Site): refused here while off.
        if isinstance(payload.get("features"), dict) and "assistant" in payload["features"]:
            session.merge(FeatureRow(name="assistant", enabled=bool(payload["features"]["assistant"])))
    else:
        return
    session.commit()
