"""One question to another service, over /internal with INTERNAL_TOKEN: AI help, or what a photo should show. SERVICE_URLS
lists the services as name=url pairs. A refusal comes back with the other service's own words, so staff see why. The copy in
document-service is identical (CI compares)."""
import json
import os
import urllib.error
import urllib.request

from .breaker import CircuitBreaker, CircuitOpen

_breakers: dict[str, CircuitBreaker] = {}


class Refused(Exception):
    def __init__(self, status: int, code: str, title: str, detail: str, errors: list[dict] | None = None):
        super().__init__(detail)
        self.status, self.code, self.title, self.detail, self.errors = status, code, title, detail, errors or []


def _away(peer: str) -> Refused:
    return Refused(503, "service-unavailable", "This is not available right now", f"The {peer} service did not answer. Try again in a minute.")


def _send(request: urllib.request.Request, timeout: float) -> tuple[int, dict]:
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310  (configured internal URL)
            return response.status, json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read())
        except ValueError:
            return e.code, {}


def call(peer: str, method: str, path: str, body: dict | None = None, timeout: float = 75, theirs: bool = False) -> dict:
    """An answer of another service, even a refusal, means that it works: only silence pauses it. `theirs`: the body is what
    the reader sent, so "this is not valid" is for them."""
    pairs = (p.split("=", 1) for p in os.environ.get("SERVICE_URLS", "").split(",") if "=" in p)
    base = {name.strip(): url.strip().rstrip("/") for name, url in pairs}.get(peer)
    token = os.environ.get("INTERNAL_TOKEN", "")
    if not base or not token:
        raise Refused(503, "not-configured", "This is not set up yet", f"SERVICE_URLS needs the {peer} service, and INTERNAL_TOKEN must be set.")
    request = urllib.request.Request(f"{base}{path}", data=None if body is None else json.dumps(body).encode(), method=method,  # noqa: S310
                                     headers={"X-Internal-Token": token, "content-type": "application/json"})
    try:
        status, answer = _breakers.setdefault(peer, CircuitBreaker(peer)).run(lambda: _send(request, timeout))
    except (CircuitOpen, OSError, ValueError) as e:
        raise _away(peer) from e
    if status >= 400:
        code = str(answer.get("type", "")).rsplit("/", 1)[-1]
        if not code or status == 403 or (status == 400 and not theirs):  # our own mistake, not something the reader can act on
            raise _away(peer)
        raise Refused(status, code, str(answer.get("title", "")), str(answer.get("detail", "")), answer.get("errors"))
    return answer
