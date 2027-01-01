"""One button to drop what the software only remembers, so a screen shows the project as it is now.

Only things that are rebuilt by themselves are dropped:
  - the saved Search Console / Analytics / site-file / speed readings (read from Google or the site again on the next visit),
  - the website audits kept in memory (the next audit builds them again). The small audit overview kept after each audit (when it ran, the score, the problem counts) stays,
  - pages the website no longer has (taken out of its sitemap, or answering 404/410) with their saved X-Ray reports and Google position history,
  - the remembered Google look-ups of this server.
Nothing the person saved is touched: keywords, articles, fixes and plans, reports, reviews, history and its trend, connections, runs of the autopilot.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..models import Audit, Business, IndexPage, PageRankLog, PageXRayRun, SearchSnapshot

class Busy(RuntimeError):
    pass


def _drop_gone_pages(db: Session, b: Business) -> int:
    """Forget the pages that no longer exist on the site, so lists and reports stop showing them. A page added by hand is kept."""
    gone: list[str] = []
    for p in db.scalars(select(IndexPage).where(IndexPage.business_id == b.id)):
        st = (p.tech or {}).get("status")
        if p.source != "manual" and (p.in_sitemap is False or st in (404, 410)):
            gone.append(p.url)
    if not gone:
        return 0
    for i in range(0, len(gone), 400):
        part = gone[i:i + 400]
        db.execute(delete(PageXRayRun).where(PageXRayRun.business_id == b.id, PageXRayRun.url.in_(part)))
        db.execute(delete(PageRankLog).where(PageRankLog.business_id == b.id, PageRankLog.url.in_(part)))
        db.execute(delete(IndexPage).where(IndexPage.business_id == b.id, IndexPage.url.in_(part)))
    return len(gone)


def clear(db: Session, b: Business) -> dict[str, Any]:
    """Drop the project's caches. Raises Busy while the SEO autopilot is running: an audit it is using must not vanish under it."""
    ap = b.seo_autopilot or {}
    if (ap.get("live") or {}).get("running"):
        raise Busy("The SEO autopilot is running for this project. Wait until it finishes, then clear the cache.")
    out: dict[str, int] = {}
    from .gmb_month import KEEP
    snaps = db.execute(delete(SearchSnapshot).where(SearchSnapshot.business_id == b.id, ~SearchSnapshot.kind.startswith(KEEP, autoescape=True))).rowcount or 0  # a saved month's plan is a record, not a reading
    out["google_readings"] = int(snaps)
    n = len(list(db.scalars(select(Audit.id).where(Audit.business_id == b.id, Audit.status.in_(("done", "failed"))))))
    if n:
        db.execute(delete(Audit).where(Audit.business_id == b.id, Audit.status.in_(("done", "failed"))))
    out["audits_in_memory"] = n
    out["removed_pages"] = _drop_gone_pages(db, b)
    try:  # this server's remembered Google look-ups and refresh markers
        from .. import access
        access.forget()
        from . import search_insights
        with search_insights._run_lock:
            for key in [k for k in search_insights._running if k[0] == b.id]:
                search_insights._running.pop(key, None)
    except Exception:  # noqa: BLE001
        pass
    db.flush()
    return out
