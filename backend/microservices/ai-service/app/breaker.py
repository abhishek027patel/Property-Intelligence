"""Circuit breaker (SSOT 74, A.42), with the same rules as backend/monolith/src/platform/circuit-breaker.ts.

A service that keeps failing is not called for a while; then one call tries it. A breaker never turns a failure into a
success. Each process keeps its own state. The copies in the other Python services are identical (CI compares them).
"""
import threading
import time
from collections import deque
from collections.abc import Callable

REMEMBERED = 20


class CircuitOpen(Exception):
    """The service was not called at all, so whatever was asked has certainly not happened."""


class CircuitBreaker:
    def __init__(self, name: str, failures: int = 5, window: float = 60, pause: float = 30, now: Callable[[], float] = time.monotonic):
        self.name, self.failures, self.window, self.pause, self.now = name, failures, window, pause, now
        self._recent: deque[tuple[float, bool]] = deque(maxlen=REMEMBERED)
        self._open_until: float | None = None
        self._trying = False
        self._round = 0  # goes up with every change: a slow call started before one does not count after it
        self._lock = threading.Lock()

    @property
    def paused(self) -> bool:
        with self._lock:
            return self._open_until is not None and self.now() < self._open_until

    def run[T](self, call: Callable[[], T], failed: Callable[[T], bool] = lambda _: False,
               counts: Callable[[BaseException], bool] = lambda _: True) -> T:
        """`failed` says which results, and `counts` which errors, mean that the service itself is unwell."""
        with self._lock:
            if self._open_until is not None:
                if self._trying or self.now() < self._open_until:
                    raise CircuitOpen(f"{self.name} is not answering; it will be tried again shortly.")
                self._trying = True
            started = self._round
        try:
            result = call()
        except BaseException as e:
            self._note(started, counts(e))
            raise
        self._note(started, failed(result))
        return result

    def _note(self, started: int, failed: bool) -> None:
        with self._lock:
            if started != self._round:
                return
            at = self.now()
            if self._trying:
                self._change(at + self.pause if failed else None)
                return
            self._recent.append((at, failed))
            recent = [f for t, f in self._recent if at - t < self.window]
            if sum(recent) >= self.failures and sum(recent) * 2 >= len(recent):
                self._change(at + self.pause)

    def _change(self, open_until: float | None) -> None:
        self._open_until, self._trying = open_until, False
        self._round += 1
        self._recent.clear()


def unwell(status: int) -> bool:
    """Server errors and "too many requests"; any other answer is the service doing its job."""
    return status >= 500 or status == 429
