"""Kafka consumer for ai-service, on only when KAFKA_ENABLED=true: keeps the delivered reports, property owners and AI
prices (app/events.py) from inspection.events, property.events and backoffice.events."""
import json
import logging
import os
import threading
from collections.abc import Callable

from sqlalchemy.orm import Session, sessionmaker

from . import events

log = logging.getLogger("ai-service.kafka")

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


def start(sessions: sessionmaker[Session], stop: threading.Event) -> threading.Thread:
    from confluent_kafka import Consumer  # only needed with Kafka on

    def consume() -> None:
        consumer = Consumer({"bootstrap.servers": os.environ.get("KAFKA_BROKERS", "localhost:9092"), "group.id": "ai-service",
                             "auto.offset.reset": "earliest", "enable.auto.commit": False, "topic.metadata.refresh.interval.ms": NEW_TOPICS_MS})
        consumer.subscribe(os.environ.get("KAFKA_CONSUME", "inspection.events,property.events,backoffice.events").split(","))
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

    thread = threading.Thread(target=keep_running, args=(consume, stop), name="consumer", daemon=True)
    thread.start()
    return thread
