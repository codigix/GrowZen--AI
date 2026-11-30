"""Keyword reports kept in the database: read once from the outside services, shown again from here, read again only when asked (Update metrics)."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from fastapi.encoders import jsonable_encoder
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import SessionLocal
from ..models import KeywordReport

log = logging.getLogger("seo.report_cache")


def _key(keyword: str, country: str | None, places: list[str] | None) -> tuple[str, str, str]:
    return (" ".join((keyword or "").lower().split())[:255], (country or "").upper()[:2], ",".join(sorted(" ".join(p.lower().split()) for p in (places or []) if p))[:255])


def get(db: Session, business_id: int, kind: str, keyword: str, country: str | None, places: list[str] | None) -> dict[str, Any] | None:
    """The kept report with `saved_at` and `from_saved` added, or None when it was never read."""
    k, c, p = _key(keyword, country, places)
    row = db.scalar(select(KeywordReport).where(KeywordReport.business_id == business_id, KeywordReport.kind == kind, KeywordReport.keyword == k, KeywordReport.country == c, KeywordReport.places == p))
    if row is None or not isinstance(row.payload, dict):
        return None
    at = row.fetched_at if row.fetched_at.tzinfo else row.fetched_at.replace(tzinfo=timezone.utc)
    return {**row.payload, "saved_at": at.isoformat(), "from_saved": True}


def put(business_id: int, kind: str, keyword: str, country: str | None, places: list[str] | None, payload: dict[str, Any]) -> None:
    """Keeps (or replaces) a report. Uses its own session, so the request's connection is not needed after the slow reads. A failure to keep never fails the report."""
    k, c, p = _key(keyword, country, places)
    clean = jsonable_encoder({x: v for x, v in payload.items() if x not in ("saved_at", "from_saved")})
    try:
        with SessionLocal() as db:
            row = db.scalar(select(KeywordReport).where(KeywordReport.business_id == business_id, KeywordReport.kind == kind, KeywordReport.keyword == k, KeywordReport.country == c, KeywordReport.places == p))
            now = datetime.now(timezone.utc)
            if row is None:
                db.add(KeywordReport(business_id=business_id, kind=kind, keyword=k, country=c, places=p, payload=clean, fetched_at=now))
            else:
                row.payload, row.fetched_at = clean, now
            db.commit()
    except Exception as exc:  # noqa: BLE001 -- the report is still shown
        log.warning("keeping the %s report of %s failed: %s", kind, keyword, exc)
