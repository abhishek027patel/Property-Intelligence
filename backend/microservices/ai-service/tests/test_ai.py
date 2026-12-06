import pytest
from fastapi.testclient import TestClient

from app import main
from app.grounding import build_context, valid_citations
from app.llm import Completion, route

RECORDS = [
    {"id": "F-014", "title": "Possible moisture intrusion", "text": "North wall moisture reading 28.4%"},
    {"id": "DOC-014", "title": "Completion certificate", "text": "Incomplete — page 1 only"},
]


class FakeProvider:
    name = "fake"

    def __init__(self, text: str):
        self.text = text

    def complete(self, model, messages, max_output_tokens):
        assert messages[0].role == "system"
        return Completion(text=self.text, provider="fake", model="fake-mid", input_tokens=120, output_tokens=40, latency_ms=5)


@pytest.fixture()
def client(tmp_path):
    sessions = main.make_sessionmaker(f"sqlite:///{tmp_path}/ai.db")

    def session_override():
        with sessions() as s:
            yield s

    main.app.dependency_overrides[main.get_session] = session_override
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


def test_routing_uses_human_review_for_customer_facing_features():
    assert route("assistant")["human_review"] is True
    assert route("document-classification")["tier"] == "small"
    with pytest.raises(KeyError):
        route("unknown")


def test_context_puts_relevant_records_first():
    assert build_context(RECORDS, "Is there moisture on the wall?").splitlines()[0].startswith("F-014")


def test_invented_citations_are_separated():
    cited, invented = valid_citations("See F-014 and F-999.", RECORDS)
    assert cited == ["F-014"]
    assert invented == ["F-999"]


def test_not_configured_provider_returns_503_and_is_logged(client):
    res = client.post("/v1/properties/PI-IND-2026-000184/assistant", json={"question": "Is the roof waterproof?", "records": RECORDS})
    assert res.status_code == 503
    usage = client.get("/v1/ai/usage").json()
    assert usage == [{"feature": "assistant", "status": "not-configured", "requests": 1, "inputTokens": 0, "outputTokens": 0}]


def test_answer_is_grounded_and_never_verified(client, monkeypatch):
    monkeypatch.setenv("LLM_MODEL_MID", "fake-mid-model")  # tier models come from configuration
    main.app.dependency_overrides[main.get_provider] = lambda: FakeProvider("Moisture needs a specialist (F-014). Also F-777.")
    res = client.post("/v1/properties/PI-IND-2026-000184/assistant", json={"question": "What about moisture?", "records": RECORDS})
    assert res.status_code == 200
    body = res.json()
    assert [c["id"] for c in body["citations"]] == ["F-014"]
    assert body["unverifiedCitations"] == ["F-777"]
    assert body["state"] == "REVIEW_REQUIRED"
    assert body["confidence"]["band"] == "LOW"
    assert body["needsProfessionalReview"] is True


def test_no_records_means_insufficient_data(client):
    res = client.post("/v1/properties/PI-X/assistant", json={"question": "Anything?", "records": []})
    assert res.json()["state"] == "INSUFFICIENT_DATA"


def test_configured_provider_without_tier_model_is_503(client, monkeypatch):
    monkeypatch.delenv("LLM_MODEL_MID", raising=False)
    main.app.dependency_overrides[main.get_provider] = lambda: FakeProvider("x")
    res = client.post("/v1/properties/PI-IND-2026-000184/assistant", json={"question": "What about moisture?", "records": RECORDS})
    assert res.status_code == 503
