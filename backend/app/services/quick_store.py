"""Quick audits (any website, no project) are kept in memory only: the report is never written to the database. An audit lives here for an hour so the page can show it and
build the PDF, then it is gone; a server restart clears them too. Each belongs to the person who ran it."""
import secrets
import threading
import time
from typing import Any

TTL = 3600.0   # seconds an audit is kept
LIMIT = 300    # audits kept at most, across all users

_lock = threading.Lock()
_items: dict[str, dict[str, Any]] = {}


def _prune(now: float) -> None:
    for k in [k for k, v in _items.items() if now - v["at"] > TTL]:
        del _items[k]
    while len(_items) > LIMIT:
        del _items[min(_items, key=lambda k: _items[k]["at"])]


def put(owner: str, audit: Any) -> str:
    """Keep an audit (an Audit object that is not in the database) for its owner and return the token that opens it."""
    token = secrets.token_urlsafe(16)
    now = time.time()
    with _lock:
        _prune(now)
        _items[token] = {"owner": str(owner), "audit": audit, "at": now}
    return token


def get(owner: str, token: str) -> Any | None:
    """The audit, only for the person who ran it; None once it has expired or for anyone else."""
    now = time.time()
    with _lock:
        _prune(now)
        v = _items.get(token)
    return v["audit"] if v and v["owner"] == str(owner) else None
