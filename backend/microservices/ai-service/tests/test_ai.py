import json
from pathlib import Path

import pytest
from app import ai_rules as rules
from app import events, main
from app.ai_data import FEATURES
from app.llm import Completion, Message, ProviderNotConfigured, model_for
from app.usage import ai_usage
from fastapi.testclient import TestClient


class FakeProvider:
    name = "fake"

    def __init__(self, text: str):
        self.text = text

    def complete(self, model, messages, max_output_tokens):
        assert messages[0].role == "system"
        self.asked = messages[1]
        return Completion(text=self.text, provider="fake", model="fake-mid", input_tokens=120, output_tokens=40, latency_ms=5)


SAMPLE_ID = "PI-IND-2026-000184"
ALICE = {"X-Actor-Id": "alice", "X-Actor-Role": "customer"}
BOB = {"X-Actor-Id": "bob", "X-Actor-Role": "customer"}
ADMIN = {"X-Actor-Id": "admin-1", "X-Actor-Role": "platform_admin"}
WORKSPACE = {
    "property": {"id": "P1", "title": "2 BHK Apartment", "location": "Indore", "type": "Apartment"}, "isSample": False,
    "report": {"confidence": {"band": "MEDIUM", "basis": "5 of 6 systems"}, "systems": [], "findings": [
        {"id": "F-014", "title": "Possible moisture intrusion", "summary": "North wall moisture reading 28.4%", "severity": "MEDIUM",
         "verification": "INSPECTOR_OBSERVED", "issue": "ISSUE_IDENTIFIED"}]},
    "records": {"documents": [{"id": "DOC-014", "type": "Completion certificate", "status": "INCOMPLETE"}], "evidence": [],
                "costs": {"lines": [{"label": "Damp", "findingId": "F-014", "range": {"min": 5000, "max": 12000}, "source": "PLATFORM_ESTIMATE"}]}, "assistant": []},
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


def test_answers_name_only_this_propertys_records_or_are_not_shown(client, monkeypatch):
    monkeypatch.setenv("LLM_MODEL", "fake-mid")
    monkeypatch.setenv("AI_ALLOW_UNEVALUATED", "true")
    main.app.dependency_overrides[main.get_provider] = lambda: FakeProvider("Damp on the north wall (F-014).")
    res = ask(client, "P1", "Is there moisture on the wall?", ALICE).json()
    assert [c["id"] for c in res["citations"]] == ["F-014"] and res["state"] == "PARTIAL_EVIDENCE" and res["confidence"]["band"] == "LOW"
    main.app.dependency_overrides[main.get_provider] = lambda: FakeProvider("Damp, see F-999. The building is safe.")
    res = ask(client, "P1", "Is there moisture on the wall?", ALICE).json()
    assert res["state"] == "INSUFFICIENT_DATA" and "F-999" not in res["body"]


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


VECTORS = json.loads((Path(__file__).resolve().parents[4] / "packages" / "domain" / "test" / "vectors" / "ai-help.json").read_text())


def outcome(call) -> dict:
    try:
        return {"expected": call()}
    except rules.Unusable as e:
        return {"error": str(e)}


def test_the_shared_rule_cases():
    draft = VECTORS["draft"]
    assert rules.draft_lines(draft) == VECTORS["draftLines"]
    parse = {"reportDrafts": lambda c: rules.parse_report_draft(c["output"], draft), "photoNotes": lambda c: rules.parse_photo_note(c["output"]),
             "documentReviews": lambda c: rules.parse_document_review(c["output"], c["type"]),
             "answers": lambda c: rules.parse_answer(c["output"], rules.assistant_records(VECTORS["workspace"]), c["question"])}
    for kind, run in parse.items():
        for c in VECTORS[kind]:
            assert outcome(lambda run=run, c=c: run(c)) == {k: c[k] for k in ("expected", "error") if k in c}, f"{kind}: {c['name']}"
    for c in VECTORS["contexts"]:
        assert rules.assistant_context(rules.assistant_records(VECTORS["workspace"]), c["question"]) == c["expected"]


FILE = {"mediaType": "image/png", "base64": "aGk=", "name": "a.png"}
CHECK = {"jobId": "JOB-1", "item": {"label": "Walls", "category": "Structure"}, "file": FILE}
TOKEN = {"X-Internal-Token": "secret"}


def test_help_needs_the_token_and_a_release(client, monkeypatch):
    monkeypatch.setenv("INTERNAL_TOKEN", "secret")
    assert client.get("/internal/ai/photo-check").status_code == 403
    no = client.get("/internal/ai/photo-check", headers=TOKEN)
    assert no.status_code == 503 and no.json()["type"].endswith("/ai-not-released") and "by eye" in no.json()["detail"]
    assert client.post("/internal/ai/photo-check", json=CHECK, headers=TOKEN).status_code == 503
    assert client.get("/internal/ai/design", headers=TOKEN).status_code == 404


def test_help_checks_the_answer_and_logs_every_call(client, monkeypatch):
    monkeypatch.setenv("INTERNAL_TOKEN", "secret")
    monkeypatch.setenv("AI_ALLOW_UNEVALUATED", "true")
    monkeypatch.setenv("LLM_MODEL", "fake")
    assert client.get("/internal/ai/photo-check", headers=TOKEN).json() == {"promptVersion": "photo-check-v1", "provider": "not-configured"}
    fake = FakeProvider('{"description": "A thin crack above a door.", "matchesItem": "yes", "quality": "usable"}')
    main.app.dependency_overrides[main.get_provider] = lambda: fake
    made = client.post("/internal/ai/photo-check", json=CHECK, headers=TOKEN).json()
    assert made["quality"] == "usable" and made["provider"] == "fake" and made["model"] == "fake-mid"
    assert fake.asked.attachments[0].base64 == "aGk=" and "none recorded" in fake.asked.content
    fake.text = "I see a wall."
    bad = client.post("/internal/ai/photo-check", json=CHECK, headers=TOKEN)
    assert bad.status_code == 502 and bad.json()["type"].endswith("/ai-output-unusable")
    paper = client.post("/internal/ai/document-review", json={"propertyId": "P1", "type": "Recipe", "file": FILE}, headers=TOKEN)
    assert paper.status_code == 404
    rows = client.get("/v1/admin/ai-usage", headers=ADMIN).json()["rows"]
    assert sum(r["calls"] for r in rows if r["feature"] == "photo-check") == 2


def test_the_studio_judges_the_answer_and_says_how_it_went(client, monkeypatch):
    monkeypatch.setenv("INTERNAL_TOKEN", "secret")
    fake = FakeProvider('{"changes": []}')
    main.app.dependency_overrides[main.get_provider] = lambda: fake
    ask = {"promptVersion": FEATURES["design-change"]["prompt_version"], "message": "The design now: …"}
    assert client.post("/internal/ai/design-change", json=ask, headers=TOKEN).status_code == 503
    monkeypatch.setenv("AI_ALLOW_UNEVALUATED", "true")
    monkeypatch.setenv("LLM_MODEL", "fake")
    assert client.get("/internal/ai/design-change", headers=TOKEN).json()["provider"] == "fake"
    assert client.post("/internal/ai/design-change", json={**ask, "promptVersion": "design-change-v0"}, headers=TOKEN).status_code == 409
    made = client.post("/internal/ai/design-change", json=ask, headers=TOKEN).json()
    assert made["text"] == '{"changes": []}' and fake.asked.content == ask["message"]
    call = {"feature": "design-change", "provider": "fake", "model": made["model"], "promptVersion": ask["promptVersion"], "inputTokens": 1, "outputTokens": 1, "latencyMs": 1, "status": "ok", "propertyId": "DES-1"}
    assert client.post("/internal/ai/calls", json=call).status_code == 403
    assert client.post("/internal/ai/calls", json={**call, "feature": "assistant"}, headers=TOKEN).status_code == 400
    assert client.post("/internal/ai/calls", json=call, headers=TOKEN).status_code == 201
    rows = client.get("/v1/admin/ai-usage", headers=ADMIN).json()["rows"]
    assert [r["calls"] for r in rows if r["feature"] == "design-change"] == [1]


def test_a_model_is_needed_once_a_provider_is_chosen(monkeypatch):
    for name in ("LLM_MODEL", "LLM_MODEL_MID"):
        monkeypatch.delenv(name, raising=False)
    with pytest.raises(ProviderNotConfigured):
        model_for(FakeProvider(""), "mid")
    monkeypatch.setenv("LLM_MODEL", "one")
    assert model_for(FakeProvider(""), "mid") == "one"
    monkeypatch.setenv("LLM_MODEL_MID", "two")
    assert model_for(FakeProvider(""), "mid") == "two" and Message("user", "x").attachments == ()
