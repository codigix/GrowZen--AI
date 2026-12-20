"""Keyword reports kept in the server's MEMORY only, for a short while, so a repeated search does not ask Google again (Google Ads calls cost quota).

Nothing a person searches is written to the database: only what they choose to save (My Keywords and the like) is. The kept copy is lost when the server restarts, and each one is dropped
after TTL seconds. The same get/put calls as before, so the callers did not change."""
from __future__ import annotations

import copy
import threading
import time
from datetime import datetime, timezone
from typing import Any

from fastapi.encoders import jsonable_encoder
from sqlalchemy.orm import Session

TTL = 3600  # seconds a search is remembered
MAX_ENTRIES = 300
_lock = threading.Lock()
_store: dict[tuple, tuple[float, dict[str, Any]]] = {}


def _key(business_id: int, kind: str, keyword: str, country: str | None, places: list[str] | None) -> tuple:
    return (business_id, kind, " ".join((keyword or "").lower().split())[:255], (country or "").upper()[:2], ",".join(sorted(" ".join(p.lower().split()) for p in (places or []) if p))[:255])


def get(db: Session | None, business_id: int, kind: str, keyword: str, country: str | None, places: list[str] | None) -> dict[str, Any] | None:
    """The remembered report with `saved_at` and `from_saved` added, or None when it was not read lately."""
    k = _key(business_id, kind, keyword, country, places)
    with _lock:
        hit = _store.get(k)
        if hit is None:
            return None
        at, payload = hit
        if time.time() - at > TTL:
            _store.pop(k, None)
            return None
        out = copy.deepcopy(payload)
    return {**out, "saved_at": datetime.fromtimestamp(at, timezone.utc).isoformat(), "from_saved": True}


def put(business_id: int, kind: str, keyword: str, country: str | None, places: list[str] | None, payload: dict[str, Any]) -> None:
    """Remembers a report in memory. Never touches the database."""
    clean = jsonable_encoder({x: v for x, v in payload.items() if x not in ("saved_at", "from_saved")})
    with _lock:
        if len(_store) >= MAX_ENTRIES:
            for old in sorted(_store, key=lambda x: _store[x][0])[: MAX_ENTRIES // 4]:
                _store.pop(old, None)
        _store[_key(business_id, kind, keyword, country, places)] = (time.time(), clean)
