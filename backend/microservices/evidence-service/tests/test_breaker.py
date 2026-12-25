import io
import urllib.error

import pytest
from app import storage
from app.breaker import CircuitBreaker, CircuitOpen


class Service:
    """Answers what the test says, and counts how often it was asked."""

    def __init__(self):
        self.up, self.calls, self.time = False, 0, 1000.0
        self.breaker = CircuitBreaker("Test", now=lambda: self.time)

    def ask(self):
        def call():
            self.calls += 1
            if not self.up:
                raise OSError("no answer")
            return "fine"

        return self.breaker.run(call)


def fail(service: Service, times: int):
    for _ in range(times):
        with pytest.raises(OSError):
            service.ask()


def test_five_failures_pause_and_one_call_tries_again():
    s = Service()
    fail(s, 5)
    with pytest.raises(CircuitOpen):
        s.ask()
    assert s.calls == 5 and s.breaker.paused
    s.time += 30
    fail(s, 1)
    with pytest.raises(CircuitOpen):
        s.ask()
    s.time += 30
    s.up = True
    assert s.ask() == "fine" and not s.breaker.paused
    fail_again = Service()
    for _ in range(12):  # never five within a minute
        fail(fail_again, 1)
        fail_again.time += 20
    assert not fail_again.breaker.paused


def test_only_one_call_tries_while_the_others_are_told_at_once():
    s = Service()
    fail(s, 5)
    s.time += 30

    def slow():
        with pytest.raises(CircuitOpen):
            s.ask()
        return "back"

    assert s.breaker.run(slow) == "back" and not s.breaker.paused


@pytest.mark.parametrize(("code", "calls"), [(500, 5), (403, 7)])
def test_storage_is_paused_when_it_is_down_but_not_when_it_refuses(monkeypatch, code, calls):
    asked = []

    def urlopen(request, timeout):
        asked.append(timeout)
        raise urllib.error.HTTPError(request.full_url, code, "", {}, io.BytesIO())

    monkeypatch.setattr(storage.urllib.request, "urlopen", urlopen)
    s3 = storage.S3Storage("b", "r", "id", "key", breaker=CircuitBreaker("File storage"))
    for _ in range(7):
        with pytest.raises(storage.StorageError):
            s3.read("a/b")
    assert len(asked) == calls
    assert s3.create_upload_slot("a/b", "image/jpeg", 1).upload_url  # upload links need no call
