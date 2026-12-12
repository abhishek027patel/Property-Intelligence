import json

from app import kafka
from app.db import OutboxEvent, make_sessionmaker


def test_relay_publishes_in_order_and_stops_at_the_first_failure(tmp_path):
    sessions = make_sessionmaker(f"sqlite:///{tmp_path}/k.db")
    with sessions() as s:
        for i in range(3):
            s.add(OutboxEvent(event_type="EvidenceStored", aggregate_id=f"EV-{i}", payload={"n": i}))
        s.commit()
    sent: list[tuple[str, dict]] = []

    def flaky(key: str, value: str) -> None:
        if key == "EV-1" and not sent[1:]:
            sent.append(("fail", {}))
            raise RuntimeError("broker down")
        sent.append((key, json.loads(value)))

    with sessions() as s:
        assert kafka.relay_once(s, flaky) == 1
    with sessions() as s:
        assert kafka.relay_once(s, flaky) == 2  # retried, in order
    published = [(k, v["eventType"], v["producer"]) for k, v in sent if k != "fail"]
    assert published == [("EV-0", "EvidenceStored", "evidence-service"), ("EV-1", "EvidenceStored", "evidence-service"),
                         ("EV-2", "EvidenceStored", "evidence-service")]
    with sessions() as s:
        assert kafka.relay_once(s, flaky) == 0
