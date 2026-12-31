"""What was read from Google for this profile: how fresh it is, each part with what changed since an earlier day, and the searches Google reported.

GET /businesses/{id}/gbp/sync-status    saved data only; reading from Google again is POST /businesses/{id}/sync
POST /businesses/{id}/gbp/history/{entry}/undo    put back what one change replaced
"""
from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business
from ..models import ActivityLog, Business, InsightDay, Review, Schedule
from ..schemas import BusinessPatch
from ..services import change_log, failures, google_changes
from .gbp_local_seo import _EDIT, keyword_plan

router = APIRouter(prefix="/businesses/{business_id}/gbp", tags=["gbp-sync"])

NEW_DAYS = 30


def _aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _months(at: datetime) -> dict[str, str]:
    """The full months Google's search terms cover when they are read on this day (see GbpClient.search_keywords)."""
    end = at.date().replace(day=1) - timedelta(days=1)
    return {"from": (end.replace(day=1) - timedelta(days=62)).replace(day=1).isoformat(), "to": end.isoformat()}


def _newest(items: list[dict[str, Any]]) -> str | None:
    return max((str(i["created"]) for i in items if isinstance(i, dict) and i.get("created")), default=None)


@router.post("/history/{entry_id}/undo")
def undo(entry_id: int, background: BackgroundTasks, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Put back what one change replaced. It goes the same way as an edit by hand: Google first, then here, and it is a history entry of its own."""
    entry = db.get(ActivityLog, entry_id)
    if entry is None or entry.business_id != b.id:
        raise HTTPException(404, "This entry is not in the history of this project.")
    try:
        old = change_log.values_to_restore(b, entry)
    except change_log.UndoError as exc:
        raise HTTPException(409, str(exc)) from exc
    from .businesses import update
    out = update(BusinessPatch(**old), background, b, db, user)
    entry.detail = {**(entry.detail or {}), "undone": {"by": user.name, "at": datetime.now(timezone.utc).isoformat()}}
    db.commit()
    return out


@router.get("/sync-status")
def show(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    status = b.gbp_status or {}
    live = status.get("live") or {}
    c = b.connection
    logs = list(db.scalars(select(ActivityLog).where(ActivityLog.business_id == b.id, ActivityLog.action == "gbp_synced").order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc()).limit(200)))
    failed = db.scalar(select(ActivityLog).where(ActivityLog.business_id == b.id, ActivityLog.action == "gbp_sync_failed").order_by(ActivityLog.created_at.desc()).limit(1))
    synced = live.get("synced_at") or (_aware(logs[0].created_at).isoformat() if logs else None)
    at = _aware(datetime.fromisoformat(synced)) if synced else None
    # Compared with the last sync of an earlier day: two syncs within minutes always say "no change"
    earlier = next((x for x in logs if at and _aware(x.created_at).date() < at.date()), None)
    old = (earlier.detail or {}) if earlier else {}
    errors = live.get("errors") or {}

    reviews = db.scalar(select(func.count(Review.id)).where(Review.business_id == b.id, Review.gone_at.is_(None))) or 0
    last_review = db.scalar(select(func.max(Review.review_date)).where(Review.business_id == b.id, Review.gone_at.is_(None)))
    first_day, last_day, days = db.execute(select(func.min(InsightDay.day), func.max(InsightDay.day), func.count()).where(InsightDay.business_id == b.id)).one()

    def part(key: str, label: str, count: int | None, to: str, log_key: str | None = None, error: str | None = None, **extra: Any) -> dict[str, Any]:
        return {"key": key, "label": label, "count": count, "to": to, "before": old.get(log_key) if log_key else None, "error": errors.get(error) if error else None, **extra}
    parts = [] if not at else [
        part("reviews", "Reviews", reviews, "/reviews", "reviews", latest=last_review.isoformat() if last_review else None),
        part("photos", "Photos", len(live.get("media") or []), "/media-management", "photos", "media", latest=_newest(live.get("media") or [])),
        part("customer_photos", "Photos by customers", len(live.get("customer_media") or []), "/media-management", None, "customer_media", latest=_newest(live.get("customer_media") or [])),
        part("posts", "Posts", len(live.get("posts") or []), "/google-posts", "posts", "posts", latest=_newest(live.get("posts") or [])),
        part("searches", "Search terms", len(live.get("search_keywords") or []), "/gmb-profile/local-seo", "keywords", "search_keywords"),
        part("services", "Services", len(live.get("service_items") or []), f"{_EDIT}&step=services"),
        part("attributes", "Attributes", len(live.get("attributes") or []), f"{_EDIT}&step=highlights", None, "attributes"),
        part("performance", "Days of calls, clicks and views", days, "/gmb-profile/performance", latest=last_day.isoformat() if last_day else None, first=first_day.isoformat() if first_day else None),
    ]

    plan = keyword_plan(b, db)
    known = {r["keyword"]: r for r in plan["rows"]}
    fresh = datetime.now(timezone.utc) - timedelta(days=NEW_DAYS)
    new = {" ".join(str(k).lower().split()) for x in logs if _aware(x.created_at) >= fresh for k in (x.detail or {}).get("new_searches") or []}
    searches = []
    for k in live.get("search_keywords") or []:
        name = " ".join(str(k.get("keyword") or "").lower().split())
        r = known.get(name)
        searches.append({"keyword": name, "impressions": k.get("impressions"), "below": k.get("below"), "new": name in new, "fits": r is not None, "tracked": bool(r and r["group"] == "tracked"), "maps": r["maps"] if r else None, "used": r["used"] if r else None})
    searches.sort(key=lambda s: (not s["fits"], -(s["impressions"] or 0), s["keyword"]))

    job = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == "reviews"))
    watch = b.google_watch or {}
    return {"alerts_to": failures.alerts_to(db, b), "linked": bool(b.gbp_location and c), "account": c.email if c else None, "account_ok": bool(c and c.status == "active"), "account_error": c.last_error if c else None,
            "synced_at": at.isoformat() if at else None, "automatic": job.every if job and job.every != "off" else None, "next": _aware(job.next_run_at).isoformat() if job and job.every != "off" and job.next_run_at else None,
            "failed": {"at": _aware(failed.created_at).isoformat(), "error": (failed.detail or {}).get("error"), "code": (failed.detail or {}).get("code")} if failed and (at is None or _aware(failed.created_at) > at) else None,
            "verification": status.get("verification"), "open_status": status.get("open_status"), "maps_url": status.get("maps_url"),
            "reviewing": {"what": google_changes.describe(watch.get("fields") or []), "since": watch.get("since")} if watch.get("fields") and not watch.get("notified") else None,
            "earlier": _aware(earlier.created_at).isoformat() if earlier else None, "parts": parts, "searches": searches, "months": _months(at) if at else None, "today": date.today().isoformat()}
