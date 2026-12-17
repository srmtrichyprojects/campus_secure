from collections import defaultdict, deque
import threading
import time
from typing import Deque, Dict, Tuple


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter for sensitive endpoints."""

    def __init__(self, max_attempts: int = 10, window_seconds: int = 60):
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._buckets: Dict[Tuple[str, str], Deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _prune(self, bucket: Deque[float], now: float) -> None:
        cutoff = now - self.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def is_limited(self, ip: str, identifier: str) -> Tuple[bool, int]:
        key = ((ip or "unknown").strip(), (identifier or "").strip().lower())
        now = time.monotonic()
        with self._lock:
            bucket = self._buckets[key]
            self._prune(bucket, now)
            if len(bucket) >= self.max_attempts:
                retry_after = max(1, int(self.window_seconds - (now - bucket[0])))
                return True, retry_after
            return False, 0

    def record_failure(self, ip: str, identifier: str) -> None:
        key = ((ip or "unknown").strip(), (identifier or "").strip().lower())
        now = time.monotonic()
        with self._lock:
            bucket = self._buckets[key]
            self._prune(bucket, now)
            bucket.append(now)

    def reset(self, ip: str, identifier: str) -> None:
        key = ((ip or "unknown").strip(), (identifier or "").strip().lower())
        with self._lock:
            self._buckets.pop(key, None)


login_rate_limiter = SlidingWindowRateLimiter(max_attempts=10, window_seconds=60)
