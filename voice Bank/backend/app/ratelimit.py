"""Small in-memory sliding-window rate limiter (per process; resets on restart)."""
import threading
import time
from collections import deque

from fastapi import Request

from .errors import AppError


class RateLimiter:
    def __init__(self):
        self._hits: dict[str, deque] = {}
        self._lock = threading.Lock()

    def _recent(self, key: str, window: int) -> deque:
        q = self._hits.get(key)
        if q is None:
            if len(self._hits) >= 10_000:          # keep memory bounded
                self._hits.clear()
            q = self._hits[key] = deque()
        cutoff = time.monotonic() - window
        while q and q[0] < cutoff:
            q.popleft()
        return q

    def check(self, key: str, limit: int, window: int) -> None:
        with self._lock:
            if len(self._recent(key, window)) >= limit:
                raise AppError("RATE_LIMITED", 429)

    def hit(self, key: str, window: int) -> None:
        with self._lock:
            self._recent(key, window).append(time.monotonic())

    def take(self, key: str, limit: int, window: int) -> None:
        """Check and count in one step."""
        with self._lock:
            q = self._recent(key, window)
            if len(q) >= limit:
                raise AppError("RATE_LIMITED", 429)
            q.append(time.monotonic())

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = RateLimiter()


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "?"
