"""Kafka for this service, on only when KAFKA_ENABLED=true (SSOT 49, 50).

- Relay: publishes outbox rows to evidence.events in order, marking each published (at-least-once; consumers are idempotent).
- Consumer: keeps the local copies (app/events.py) from inspection.events.
Envelope: backend/contracts/events/README.md. Message key = aggregate id, so one aggregate's events stay in order.
"""
import json
import logging
import os
import threading
import uuid
from collections.abc import Callable
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from . import events
from .db import OutboxEvent, utcnow

log = logging.getLogger("evidence-service.kafka")
PRODUCER = "evidence-service"

# A topic that another service has not published to yet is looked for this often. The client's own five minutes would leave a
# new installation without, say, the switches an admin just set.
NEW_TOPICS_MS = 10_000


def enabled() -> bool:
    return os.environ.get("KAFKA_ENABLED", "false") == "true"


def keep_running(work: Callable[[], None], stop: threading.Event, pause: float = 5) -> None:
    """A database or broker that is away for a moment must not end this for good: write it down, wait, start again."""
    while not stop.is_set():
        try:
            work()
        except Exception:
            log.exception("%s stopped; starting again", work.__name__)
            stop.wait(pause)


def envelope(row: OutboxEvent) -> dict:
    return {
        "eventId": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{PRODUCER}/{row.id}")),
        "eventType": row.event_type,
        "eventVersion": 1,
        "occurredAt": (row.created_at or datetime.now(UTC)).isoformat(),
        "producer": PRODUCER,
        "aggregateId": row.aggregate_id,
        "correlationId": None,
        "payload": row.payload,
    }


def relay_once(session: Session, send) -> int:
    """Publishes pending outbox rows in order; stops at the first failure so order is kept. Returns how many were sent."""
    sent = 0
    for row in session.scalars(select(OutboxEvent).where(OutboxEvent.published_at.is_(None)).order_by(OutboxEvent.id).limit(100)):
        try:
            send(row.aggregate_id, json.dumps(envelope(row)))
        except Exception:
            log.warning("Publishing outbox row %s failed; will retry", row.id, exc_info=True)
            break
        row.published_at = utcnow()
        session.commit()
        sent += 1
    return sent


def start(sessions: sessionmaker[Session], stop: threading.Event) -> list[threading.Thread]:
    from confluent_kafka import Consumer, Producer  # only needed with Kafka on

    brokers = os.environ.get("KAFKA_BROKERS", "localhost:9092")
    topic = os.environ.get("KAFKA_TOPIC", "evidence.events")
    producer = Producer({"bootstrap.servers": brokers, "acks": "all", "enable.idempotence": True})

    def send(key: str, value: str) -> None:
        producer.produce(topic, key=key, value=value)
        if producer.flush(10) > 0:
            raise RuntimeError("Kafka did not acknowledge the event")

    def relay() -> None:
        while not stop.is_set():
            with sessions() as session:
                relay_once(session, send)
            stop.wait(1)

    def consume() -> None:
        consumer = Consumer({"bootstrap.servers": brokers, "group.id": "evidence-service", "auto.offset.reset": "earliest",
                             "enable.auto.commit": False, "topic.metadata.refresh.interval.ms": NEW_TOPICS_MS})
        consumer.subscribe(os.environ.get("KAFKA_CONSUME", "inspection.events").split(","))
        try:
            while not stop.is_set():
                message = consumer.poll(1.0)
                if message is None:
                    continue
                if message.error():
                    log.warning("Kafka error: %s", message.error())
                    continue
                with sessions() as session:
                    events.apply(session, json.loads(message.value()))
                consumer.commit(message=message, asynchronous=False)
        finally:
            consumer.close()

    threads = [threading.Thread(target=keep_running, args=(relay, stop), name="outbox-relay", daemon=True), threading.Thread(target=keep_running, args=(consume, stop), name="consumer", daemon=True)]
    for t in threads:
        t.start()
    return threads
