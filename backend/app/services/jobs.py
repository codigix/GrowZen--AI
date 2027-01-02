"""Housekeeping for background work: runs that died with their process, and data that only grows.

Background work here runs inside the web process, so a restart or reload kills whatever was running. Its database
row says "running" forever and the page spins. These make that visible and recoverable.
"""
from datetime import datetime, timedelta, timezone

from sqlalchemy import case, delete, func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Audit
from . import durable

STALE = timedelta(minutes=20)  # a run that has not touched its row for this long is dead
_last_prune: list[datetime | None] = [None]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def recover_stale(db: Session, startup: bool = False) -> int:
    """Mark runs whose worker is gone as failed so pages stop waiting for them. At start-up nothing that this
    process did not start can be running (one instance only), so every unfinished run is dead."""
    q = select(Audit).where(Audit.status.in_(("queued", "running"))).with_for_update(skip_locked=True)  # a row another transaction is writing right now belongs to a live worker: skip it instead of waiting on its lock
    n = 0
    try:
        live = durable.live_refs()  # an audit that a job in ANY backend process is running (or is about to take over) is not dead
    except Exception:  # noqa: BLE001
        return 0
    for a in db.scalars(q):
        seen = a.updated_at or a.created_at
        if not startup and seen and (_now() - (seen if seen.tzinfo else seen.replace(tzinfo=timezone.utc))) < STALE:
            continue
        if f"audit:{a.id}" in live:
            continue  # a job is running it, or is about to be started again after a restart: the page keeps waiting for it
        a.status = "failed"
        a.error = a.error or "Interrupted: the server restarted (or the run stalled) before it finished. Run it again."
        a.finished_at = _now()
        n += 1
    if n:
        db.commit()
    return n


def prune(db: Session, force: bool = False) -> int:
    """Old audits past the retention period go, but the newest few of each kind per project always stay."""
    last = _last_prune[0]
    if not force and last and _now() - last < timedelta(hours=23):
        return 0
    _last_prune[0] = _now()
    cutoff = _now() - timedelta(days=get_settings().audit_retention_days)
    t = Audit.__table__
    group_target = case((t.c.business_id.is_(None), t.c.target), else_=None)
    ranked = (
        select(t.c.id, func.row_number().over(
            partition_by=[t.c.business_id, t.c.kind, group_target],
            order_by=t.c.id.desc(),
        ).label("rn"))
        .subquery()
    )
    keep_ids = select(ranked.c.id).where(ranked.c.rn <= 5)
    result = db.execute(
        delete(Audit).where(Audit.created_at < cutoff, ~Audit.id.in_(keep_ids))
    )
    n = result.rowcount or 0
    if n:
        db.commit()
    try:
        prune_history(db)
    except Exception as exc:  # noqa: BLE001 - housekeeping must never stop the scheduler
        db.rollback()
        import logging
        logging.getLogger("seo.jobs").warning("History pruning failed: %s", exc)
    return n


def prune_history(db: Session, today: datetime | None = None) -> dict[str, int]:
    """The tables that only ever grew. What a person looks at stays; what is only bulk is thinned:
    read notifications (90 days) and activity (180), the per-check search-results list of old rank checks (the position stays, so charts keep their history),
    finished growth tasks (a year), growth snapshots (two years) and expired rate-limit counters."""
    from sqlalchemy import delete, update

    from ..models import ActivityLog, GrowthAction, GrowthSnapshot, KeywordRankLog, Notification, RateHit
    now = today or datetime.now(timezone.utc)
    days = lambda n: now - timedelta(days=n)  # noqa: E731
    out = {}
    out["notifications"] = db.execute(delete(Notification).where(((Notification.read.is_(True)) & (Notification.created_at < days(90))) | (Notification.created_at < days(365)))).rowcount or 0
    out["activity"] = db.execute(delete(ActivityLog).where(ActivityLog.created_at < days(180))).rowcount or 0
    out["rank_serps"] = db.execute(update(KeywordRankLog).where(KeywordRankLog.day < days(90).date(), KeywordRankLog.serp.is_not(None)).values(serp=None)).rowcount or 0
    out["growth_tasks"] = db.execute(delete(GrowthAction).where(GrowthAction.status.in_(("verified", "skipped", "failed")), GrowthAction.due_on < days(365).date())).rowcount or 0
    out["snapshots"] = db.execute(delete(GrowthSnapshot).where(GrowthSnapshot.day < days(730).date())).rowcount or 0
    out["rate_hits"] = db.execute(delete(RateHit).where(RateHit.ends_at < int(now.timestamp()) - 86400)).rowcount or 0  # a window that ended a day ago counts for nothing
    db.commit()
    return out
