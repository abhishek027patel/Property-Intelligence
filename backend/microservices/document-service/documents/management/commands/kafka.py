"""python manage.py kafka — the outbox relay and the event consumer for document-service (SSOT 49, 50), and the clean-up
of documents nobody finished.

Runs as its own process beside the web server (compose: document-events). Publishes outbox rows to backoffice.events
in order (at-least-once; consumers are idempotent) and keeps the local copies from property.events and inspection.events.
"""
import json
import logging
import os
import threading
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections, transaction
from django.utils import timezone
from partners import models as partners
from partners.router import PARTNERS

from documents import cleanup, events
from documents.models import OutboxEvent
from documents.storage import storage_from_env

log = logging.getLogger("document-service.kafka")
PRODUCER = "document-service"


def envelope(row: OutboxEvent | partners.OutboxEvent) -> dict:
    return {"eventId": str(row.event_id), "eventType": row.event_type, "eventVersion": 1, "occurredAt": row.created_at.isoformat(),
            "producer": PRODUCER, "aggregateId": row.aggregate_id, "correlationId": None, "payload": row.payload}


def relay_once(send, events_of=OutboxEvent, database: str = "default") -> int:
    """Publishes pending rows in order; stops at the first failure so order is kept. Returns how many were sent."""
    sent = 0
    with transaction.atomic(using=database):
        rows = list(events_of.objects.select_for_update(skip_locked=True).filter(published_at__isnull=True).order_by("id")[:100])
        for row in rows:
            try:
                send(row.aggregate_id, json.dumps(envelope(row)))
            except Exception:
                log.warning("Publishing outbox row %s failed; will retry", row.id, exc_info=True)
                break
            row.published_at = timezone.now()
            row.save(update_fields=["published_at"])
            sent += 1
    return sent


class Command(BaseCommand):
    help = "Publish the outbox to Kafka and consume the events document-service copies from."

    def handle(self, *args, **options):
        if os.environ.get("KAFKA_ENABLED", "false") != "true":
            self.stdout.write("KAFKA_ENABLED is not true; nothing to do.")
            return
        from confluent_kafka import Consumer, Producer

        brokers = os.environ.get("KAFKA_BROKERS", "localhost:9092")
        topic = os.environ.get("KAFKA_TOPIC", "backoffice.events")
        producer = Producer({"bootstrap.servers": brokers, "acks": "all", "enable.idempotence": True})

        def send(key: str, value: str) -> None:
            producer.produce(topic, key=key, value=value)
            if producer.flush(10) > 0:
                raise RuntimeError("Kafka did not acknowledge the event")

        def relay() -> None:
            while True:
                try:
                    relay_once(send)
                    relay_once(send, partners.OutboxEvent, PARTNERS)  # vendors' events, kept in their own database
                except Exception:  # the database is away for a moment: this thread must not end for good
                    log.exception("The outbox was not read; trying again")
                    close_old_connections()
                    time.sleep(5)
                time.sleep(1)

        def clean() -> None:
            time.sleep(300)
            while True:
                try:
                    n = cleanup.clear_unfinished(storage_from_env())
                    if n:
                        log.info("unfinished documents deleted: %s", n)
                except Exception:
                    log.exception("The document clean-up failed; will retry")
                close_old_connections()
                time.sleep(cleanup.EVERY_SECONDS)

        threading.Thread(target=relay, name="outbox-relay", daemon=True).start()
        threading.Thread(target=clean, name="document-cleanup", daemon=True).start()
        consumer = Consumer({"bootstrap.servers": brokers, "group.id": "document-service", "auto.offset.reset": "earliest", "enable.auto.commit": False,
                             "topic.metadata.refresh.interval.ms": 10_000})  # see NEW_TOPICS_MS in evidence-service
        consumer.subscribe(os.environ.get("KAFKA_CONSUME", "property.events,inspection.events").split(","))
        try:
            while True:
                message = consumer.poll(1.0)
                if message is None:
                    continue
                if message.error():
                    log.warning("Kafka error: %s", message.error())
                    continue
                with transaction.atomic():
                    events.apply(json.loads(message.value()))
                consumer.commit(message=message, asynchronous=False)
        finally:
            consumer.close()
