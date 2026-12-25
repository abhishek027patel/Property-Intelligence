import json
from pathlib import Path

import pytest
from app import events, main
from app.grounding import build_context, valid_citations
from app.llm import Completion, route
from app.usage import ai_usage
from fastapi.testclient import TestClient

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


SAMPLE_ID = "PI-IND-2026-000184"
ALICE = {"X-Actor-Id": "alice", "X-Actor-Role": "customer"}
BOB = {"X-Actor-Id": "bob", "X-Actor-Role": "customer"}
ADMIN = {"X-Actor-Id": "admin-1", "X-Actor-Role": "platform_admin"}
WORKSPACE = {
    "property": {"id": "P1", "title": "2 BHK Apartment", "location": "Indore", "type": "Apartment"}, "isSample": False,
    "report": {"confidence": {"band": "MEDIUM", "basis": "5 of 6 systems"}, "findings": [
        {"id": "F-014", "title": "Possible moisture intrusion", "summary": "North wall moisture reading 28.4%", "severity": "MEDIUM",
         "verification": "INSPECTOR_OBSERVED", "issue": "ISSUE_IDENTIFIED"}]},
    "records": {"documents": [{"id": "DOC-014", "type": "Completion certificate", "status": "INCOMPLETE"}], "evidence": [],
                "costs": {"lines": [{"findingId": "F-014", "range": {"min": 5000, "max": 12000}, "source": "PLATFORM_ESTIMATE"}]}, "assistant": []},
}


@pytest.fixture()
def sessions(tmp_path):
    made = main.make_sessionmaker(f"sqlite:///{tmp_path}/ai.db")

    def session_override():
        with made() as s:
            yield s

    main.app.dependency_overrides[main.get_session] = session_override
    with made() as s:
        events.apply(s, {"eventType": "PropertyCreated", "payload": {"propertyId": "P1", "createdBy": "alice"}})
        events.apply(s, {"eventType": "ReportPublished", "payload": {"propertyId": "P1", "workspace": WORKSPACE}})
    yield made
    main.app.dependency_overrides.clear()


@pytest.fixture()
def client(sessions):
    return TestClient(main.app)


def ask(client, property_id, question, headers):
    return client.post(f"/v1/properties/{property_id}/assistant", json={"question": question}, headers=headers)


def test_customers_ask_only_about_their_own_properties(client):
    assert ask(client, "P1", "Is there damp?", {}).status_code == 401
    assert ask(client, "P1", "Is there damp?", BOB).status_code == 404
    assert ask(client, "P404", "Is there damp?", ADMIN).status_code == 404


def test_the_sample_answers_prepared_questions_and_is_public(client):
    res = ask(client, SAMPLE_ID, "Is this property worth buying?", BOB)
    assert res.status_code == 200 and res.json()["isSample"] is True


def test_no_ai_answer_before_the_evaluation(client):
    main.app.dependency_overrides[main.get_provider] = lambda: FakeProvider("The roof is fine.")
    res = ask(client, "P1", "Is the roof waterproof?", ALICE)
    assert res.status_code == 503 and res.json()["type"].endswith("/ai-not-released")


def test_not_configured_provider_returns_503_and_is_logged(client, monkeypatch):
    monkeypatch.setenv("AI_ALLOW_UNEVALUATED", "true")
    assert ask(client, "P1", "Is the roof waterproof?", ALICE).status_code == 503
    assert ask(client, SAMPLE_ID, "Is this property worth buying?", ALICE).status_code == 200
    assert client.get("/v1/admin/ai-usage", headers=ALICE).status_code == 403
    usage = client.get("/v1/admin/ai-usage", headers=ADMIN).json()
    assert {(r["provider"], r["calls"]) for r in usage["rows"]} == {("not-configured", 1), ("sample", 1)}
    assert usage["unpricedCalls"] == 0 and usage["pricesSetFor"] == 0


def test_answers_cite_only_this_propertys_records(client, monkeypatch):
    monkeypatch.setenv("LLM_MODEL_MID", "fake-mid")
    monkeypatch.setenv("AI_ALLOW_UNEVALUATED", "true")
    main.app.dependency_overrides[main.get_provider] = lambda: FakeProvider("Damp on the north wall (F-014); see DOC-014 and F-999.")
    res = ask(client, "P1", "Is there moisture on the wall?", ALICE).json()
    assert [c["id"] for c in res["citations"]] == ["F-014", "DOC-014"]
    assert res["unverifiedCitations"] == ["F-999"]
    assert res["state"] == "REVIEW_REQUIRED" and res["confidence"]["band"] == "LOW" and res["isSample"] is False


def test_a_delivery_never_replaces_the_sample(sessions):
    with sessions() as s:
        events.apply(s, {"eventType": "ReportPublished", "payload": {"propertyId": SAMPLE_ID, "workspace": WORKSPACE}})
        assert s.get(main.WorkspaceView, SAMPLE_ID).is_sample is True


def test_usage_matches_the_shared_rule_cases():
    vectors = json.loads((Path(__file__).resolve().parents[4] / "packages" / "domain" / "test" / "vectors" / "ai.json").read_text())
    for c in vectors["aiUsage"]:
        assert ai_usage(c["calls"], c["prices"], c["from"], c["to"]) == c["expected"], c["name"]


def test_internal_privacy_erase_unlinks_the_owner(client, monkeypatch):
    url = "/internal/privacy/customers/alice/erase"
    monkeypatch.delenv("INTERNAL_TOKEN", raising=False)
    assert client.post(url, json={"requestId": "DEL-ABCDEF12"}).status_code == 503
    monkeypatch.setenv("INTERNAL_TOKEN", "secret")
    assert client.post(url, json={"requestId": "DEL-ABCDEF12"}, headers={"X-Internal-Token": "nope"}).status_code == 403
    ok = {"X-Internal-Token": "secret"}
    assert client.post(url, json={"requestId": "DEL-ABCDEF12"}, headers=ok).json() == {"unlinked": 1}
    assert client.post(url, json={"requestId": "DEL-ABCDEF12"}, headers=ok).json() == {"unlinked": 0}


def test_internal_integrations_report_the_model_without_the_key(client, monkeypatch):
    monkeypatch.setenv("INTERNAL_TOKEN", "secret")
    monkeypatch.setenv("LLM_PROVIDER", "openai-compatible")
    monkeypatch.setenv("LLM_API_KEY", "sk-should-never-appear")
    monkeypatch.setenv("LLM_MODEL_SMALL", "small-1")
    monkeypatch.delenv("LLM_MODEL_MID", raising=False)
    monkeypatch.delenv("LLM_MODEL_ADVANCED", raising=False)
    monkeypatch.setenv("LLM_BASE_URL", "https://llm.example.test/v1")
    res = client.get("/internal/integrations", headers={"X-Internal-Token": "secret"})
    assert "sk-should-never-appear" not in res.text
    assert res.json() == [{"area": "AI model", "provider": "openai-compatible", "configured": True, "detail": "Model small-1 at llm.example.test"}]


def test_the_assistant_switch_from_settings_refuses_questions(client, sessions):
    assert ask(client, SAMPLE_ID, "Is this property worth buying?", ALICE).status_code == 200
    with sessions() as s:
        events.apply(s, {"eventType": "SettingsChanged", "payload": {"aiPrices": [], "features": {"assistant": False}}})
    off = ask(client, SAMPLE_ID, "Is this property worth buying?", ALICE)
    assert (off.status_code, off.json()["detail"]) == (503, "The assistant is not available right now.")
    with sessions() as s:
        events.apply(s, {"eventType": "SettingsChanged", "payload": {"aiPrices": [], "features": {"assistant": True}}})
    assert ask(client, SAMPLE_ID, "Is this property worth buying?", ALICE).status_code == 200
