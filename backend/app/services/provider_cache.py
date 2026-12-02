"""Paid reads kept once for every project: `get` returns a kept read that is still fresh, `put` keeps (or replaces) one. Nothing here raises: a store that cannot be used only means asking again."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi.encoders import jsonable_encoder
from sqlalchemy import select

from ..db import SessionLocal
from ..models import ProviderCache

log = logging.getLogger("seo.provider_cache")


def get(kind: str, key: str, days: float) -> dict[str, Any] | None:
    try:
        with SessionLocal() as db:
            row = db.scalar(select(ProviderCache).where(ProviderCache.kind == kind, ProviderCache.key == key[:255]))
            if row is None or not isinstance(row.payload, dict):
                return None
            at = row.fetched_at if row.fetched_at.tzinfo else row.fetched_at.replace(tzinfo=timezone.utc)
            if datetime.now(timezone.utc) - at > timedelta(days=days):
                return None
            return {**row.payload, "saved_at": at.isoformat()}
    except Exception as exc:  # noqa: BLE001
        log.debug("kept read not available: %s", exc)
        return None


def get_many(kind: str, keys: list[str], days: float) -> dict[str, dict[str, Any]]:
    """Several kept reads of one kind in a single query (a loop of `get` costs one database round trip each). Answers {key: payload} for the fresh ones."""
    if not keys:
        return {}
    try:
        with SessionLocal() as db:
            rows = db.scalars(select(ProviderCache).where(ProviderCache.kind == kind, ProviderCache.key.in_([k[:255] for k in keys])))
            out: dict[str, dict[str, Any]] = {}
            limit = datetime.now(timezone.utc) - timedelta(days=days)
            for row in rows:
                at = row.fetched_at if row.fetched_at.tzinfo else row.fetched_at.replace(tzinfo=timezone.utc)
                if isinstance(row.payload, dict) and at >= limit:
                    out[row.key] = {**row.payload, "saved_at": at.isoformat()}
            return out
    except Exception as exc:  # noqa: BLE001
        log.debug("kept reads not available: %s", exc)
        return {}


def put(kind: str, key: str, payload: dict[str, Any]) -> None:
    try:
        clean = jsonable_encoder({k: v for k, v in payload.items() if k != "saved_at"})
        with SessionLocal() as db:
            row = db.scalar(select(ProviderCache).where(ProviderCache.kind == kind, ProviderCache.key == key[:255]))
            now = datetime.now(timezone.utc)
            if row is None:
                db.add(ProviderCache(kind=kind, key=key[:255], payload=clean, fetched_at=now))
            else:
                row.payload, row.fetched_at = clean, now
            db.commit()
    except Exception as exc:  # noqa: BLE001
        log.debug("read not kept: %s", exc)
