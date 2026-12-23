"""Did a website change help? The page's Search Console figures for the weeks before and after the change, side by side.
Only readings that exist are used; a missing reading says "not measured". Search figures lag by days, so nothing is said before WINDOW days have passed."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import PageRankLog, SiteChange

WINDOW = 14  # days read before and after the change


def _sum(rows: list[Any], key: str) -> int | None:
    vals = [getattr(r, key) for r in rows if getattr(r, key) is not None]
    return sum(vals) if vals else None


def _avg_pos(rows: list[Any]) -> float | None:
    pts = [(r.position, r.impressions or 1) for r in rows if r.position is not None]
    return round(sum(p * w for p, w in pts) / sum(w for _, w in pts), 1) if pts else None


def _slice(rows: list[Any]) -> dict[str, Any]:
    return {"days": len(rows), "clicks": _sum(rows, "clicks"), "impressions": _sum(rows, "impressions"), "position": _avg_pos(rows)}


def _norm(u: str) -> str:
    return u.rstrip("/").lower()


def impact(logs: list[Any], ch: SiteChange, today: date | None = None) -> dict[str, Any] | None:
    """None until the change has been live for WINDOW days. Then {before, after, verdict}: the verdict is only a plain reading of the numbers, never a promise of cause."""
    if ch.status not in ("applied", "verified") or not ch.applied_at:
        return None
    today = today or datetime.now(timezone.utc).date()
    day = (ch.applied_at if ch.applied_at.tzinfo else ch.applied_at.replace(tzinfo=timezone.utc)).date()
    if (today - day).days < WINDOW:
        return {"ready": False, "note": f"Search figures can be compared {WINDOW} days after the change ({(day + timedelta(days=WINDOW)).isoformat()})."}
    mine = [r for r in logs if _norm(r.url) == _norm(ch.url) and day - timedelta(days=WINDOW) <= r.day < day + timedelta(days=WINDOW)]
    before, after = _slice([r for r in mine if r.day < day]), _slice([r for r in mine if r.day >= day])
    if not before["days"] or not after["days"]:
        return {"ready": True, "before": before, "after": after, "verdict": "Not measured: Search Console has no readings for this page on one side of the change."}
    b_i, a_i = before["impressions"] or 0, after["impressions"] or 0
    notes = []
    if b_i or a_i:
        notes.append(f"impressions {b_i} → {a_i}")
    if before["clicks"] is not None and after["clicks"] is not None:
        notes.append(f"clicks {before['clicks']} → {after['clicks']}")
    if before["position"] is not None and after["position"] is not None:
        notes.append(f"average position {before['position']} → {after['position']}")
    better = sum([a_i > b_i, (after["clicks"] or 0) > (before["clicks"] or 0), (after["position"] or 99) < (before["position"] or 99)])
    worse = sum([a_i < b_i, (after["clicks"] or 0) < (before["clicks"] or 0), (after["position"] or 0) > (before["position"] or 0) > 0])
    word = "Up" if better > worse else "Down" if worse > better else "Flat"
    return {"ready": True, "before": before, "after": after, "verdict": f"{word}: " + ", ".join(notes) + ". Other things also move search figures, so this is a reading, not proof."}


def impacts(db: Session, rows: list[SiteChange]) -> dict[int, dict[str, Any] | None]:
    """The impact of every change in the list with ONE read of the page log (and none at all while no change is old enough)."""
    today = datetime.now(timezone.utc).date()
    old = [r for r in rows if r.status in ("applied", "verified") and r.applied_at and (today - r.applied_at.date()).days >= WINDOW]
    logs: list[Any] = []
    if old:
        first = min(r.applied_at.date() for r in old) - timedelta(days=WINDOW)
        logs = list(db.scalars(select(PageRankLog).where(PageRankLog.business_id == old[0].business_id, PageRankLog.day >= first)))
    return {r.id: impact(logs, r, today) for r in rows}
