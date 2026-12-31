"""Per-request timing: how long each API call took and how many database queries it made (each costs a round trip to the database).

Answers a `Server-Timing` header (visible in the browser's network panel) and logs every request slower than SLOW_MS, so a slow page can be traced to its call."""
import logging
import time
from contextvars import ContextVar

from sqlalchemy import event

from .db import engine

log = logging.getLogger("timing")
SLOW_MS = 1000
_count: ContextVar[list | None] = ContextVar("query_count", default=None)


@event.listens_for(engine, "before_cursor_execute")
def _count_query(conn, cursor, statement, parameters, context, executemany):  # noqa: ARG001
    box = _count.get()
    if box is not None:
        box[0] += 1


class TimingMiddleware:
    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.inner(scope, receive, send)
            return
        box = [0]
        token = _count.set(box)  # worker threads copy the context, so queries run for this request are counted here
        start = time.perf_counter()

        async def send_with_timing(message):
            if message["type"] == "http.response.start":
                ms = (time.perf_counter() - start) * 1000
                message.setdefault("headers", []).append((b"server-timing", f"app;dur={ms:.0f}, db;desc=\"{box[0]} queries\"".encode()))
                level = logging.WARNING if ms > SLOW_MS else logging.INFO
                qs = scope.get("query_string") or b""
                path = scope["path"] + (f"?{qs.decode('latin-1')}" if qs else "")  # query string is not sensitive here (place/rate/ids): kept for tracing
                log.log(level, "%s %s: %.0f ms, %d queries", scope["method"], path, ms, box[0])
            await send(message)

        try:
            await self.inner(scope, receive, send_with_timing)
        finally:
            _count.reset(token)
