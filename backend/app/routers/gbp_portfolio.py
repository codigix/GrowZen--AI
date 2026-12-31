"""One page for every project: what is connected to Google, what was posted, photographed, replied to and updated, and how the profile performed.

GET /gbp/portfolio          one row per project the signed-in user may open, with totals. Everything comes from what is stored for the project (Google data is brought in by each project's sync):
                            nothing here calls Google, so the page is quick however many projects there are.
POST /gbp/portfolio/refresh reads every connected project from Google now (a project synced in the last `max_age` minutes is skipped), so the page shows live figures.
"""
from datetime import date, datetime, timedelta, timezone

from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import SessionLocal, get_db
from ..deps import only_mine
from ..models import ActivityLog, AgentTask, Business, InsightDay, Post, Review
from ..services import localtime
from ..services.review_counts import UNANSWERED
from ..services.task_kinds import DECISION

router = APIRouter(prefix="/gbp", tags=["gbp-portfolio"])


def _sum(db: Session, bid: int, a: date, z: date) -> dict[str, int]:
    r = db.execute(select(func.coalesce(func.sum(InsightDay.calls), 0), func.coalesce(func.sum(InsightDay.directions), 0), func.coalesce(func.sum(InsightDay.website_clicks), 0),
                          func.coalesce(func.sum(InsightDay.views_search + InsightDay.views_maps), 0)).where(InsightDay.business_id == bid, InsightDay.day.between(a, z))).one()
    return dict(zip(("calls", "directions", "website_clicks", "views"), (int(x) for x in r)))


def _months(db: Session, bid: int, n: int = 6) -> list[dict]:
    """The last n calendar months (oldest first, this month last) of saved Google insights: profile views and customer actions (calls, directions, website clicks).
    A month with no saved day is null: it was not measured, never zero."""
    today = date.today()
    first = date(today.year, today.month, 1)
    starts = []
    y, m = first.year, first.month
    for _ in range(n):
        starts.append(date(y, m, 1))
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    starts.reverse()
    acc = {st: [0, 0, 0] for st in starts}  # views, actions, days saved
    for d in db.scalars(select(InsightDay).where(InsightDay.business_id == bid, InsightDay.day >= starts[0])):
        key = date(d.day.year, d.day.month, 1)
        if key in acc:
            a = acc[key]
            a[0] += (d.views_search or 0) + (d.views_maps or 0)
            a[1] += (d.calls or 0) + (d.directions or 0) + (d.website_clicks or 0)
            a[2] += 1
    return [{"month": st.strftime("%Y-%m"), "views": acc[st][0] if acc[st][2] else None, "actions": acc[st][1] if acc[st][2] else None} for st in starts]


_WEEKDAYS = ("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY")


def _clock(t) -> str:
    return f"{int((t or {}).get('hours') or 0):02d}:{int((t or {}).get('minutes') or 0):02d}"


def _hours_line(h, day: date | None = None) -> str | None:
    """Today's opening hours as one short line, or None when none are saved. Hours are saved as Google's opening periods (a synced profile) or as its weekday descriptions (read from Maps)."""
    if not isinstance(h, dict):
        return None
    day = day or date.today()
    periods = h.get("periods") or []
    if periods:
        spans = sorted((_clock(p.get("openTime")), _clock(p.get("closeTime"))) for p in periods if p.get("openDay") == _WEEKDAYS[day.weekday()])
        if not spans:
            return "Closed"
        if spans == [("00:00", "24:00")]:
            return "Open 24 hours"
        return ", ".join(f"{a} – {b}" for a, b in spans)
    lines = h.get("weekdayDescriptions")
    if not lines:
        return None
    line = str(lines[day.weekday() % len(lines)])
    return line.split(":", 1)[1].strip() if ":" in line else line


def _count(db: Session, model, *where) -> int:
    return int(db.scalar(select(func.count()).select_from(model).where(*where)) or 0)


def row_for(db: Session, b: Business) -> dict:
    today = date.today()
    now = datetime.now(timezone.utc)
    since = now - timedelta(days=30)
    linked = bool(b.gbp_location and b.connection_id)
    conn = b.connection
    cur, prev = _sum(db, b.id, today - timedelta(days=29), today), _sum(db, b.id, today - timedelta(days=59), today - timedelta(days=30))
    days = {d.day: d for d in db.scalars(select(InsightDay).where(InsightDay.business_id == b.id, InsightDay.day > today - timedelta(days=30)))}
    series = [(lambda d: (d.calls + d.directions + d.website_clicks) if d else 0)(days.get(today - timedelta(days=29 - i))) for i in range(30)]
    views = [(lambda d: (d.views_search + d.views_maps) if d else 0)(days.get(today - timedelta(days=29 - i))) for i in range(30)]
    live = Review.business_id == b.id, Review.gone_at.is_(None)
    waiting = _count(db, Review, Review.business_id == b.id, *UNANSWERED)
    posts30 = _count(db, Post, Post.business_id == b.id, Post.status == "published", Post.published_at >= since)
    scheduled = _count(db, Post, Post.business_id == b.id, Post.status == "scheduled")
    drafts = _count(db, Post, Post.business_id == b.id, Post.status == "draft")
    last_post = db.scalar(select(func.max(Post.published_at)).where(Post.business_id == b.id, Post.status == "published"))
    photos30 = _count(db, ActivityLog, ActivityLog.business_id == b.id, ActivityLog.action == "gbp_media_added", ActivityLog.created_at >= since)
    updates30 = _count(db, ActivityLog, ActivityLog.business_id == b.id, ActivityLog.action == "business_updated", ActivityLog.created_at >= since)
    last_update = db.scalar(select(func.max(ActivityLog.created_at)).where(ActivityLog.business_id == b.id, ActivityLog.action == "business_updated"))
    pending = _count(db, AgentTask, AgentTask.business_id == b.id, AgentTask.status == "pending", DECISION)  # what the profile's Approval Queue lists
    attention: list[str] = []
    if not linked:
        attention.append("Not connected to Google")
    elif conn is not None and conn.status != "active":
        attention.append("Google connection needs to be renewed")
    if b.verification not in ("verified", "unknown") and linked:
        attention.append(f"Profile is {b.verification}")
    if waiting:
        attention.append(f"{waiting} review{'s' if waiting != 1 else ''} without a reply")
    if linked and (last_post is None or now - (last_post if last_post.tzinfo else last_post.replace(tzinfo=timezone.utc)) > timedelta(days=14)) and not scheduled:
        attention.append("No post in the last 14 days")
    if b.google_watch:
        attention.append("A change is under Google's review")
    if pending:
        attention.append(f"{pending} item{'s wait' if pending != 1 else ' waits'} for approval")
    return {
        "id": b.id, "name": b.name, "logo": b.logo, "category": b.primary_category, "city": b.city, "website": b.website,
        "address": b.address, "phone": b.phone, "hours": _hours_line(b.hours, localtime.today(b)),
        "google": {"linked": linked, "email": conn.email if conn else None, "status": conn.status if conn else None, "verification": b.verification, "open_status": b.open_status,
                   "last_sync": conn.last_sync_at.isoformat() if conn and conn.last_sync_at else None, "under_review": bool(b.google_watch)},
        "profile": {"rating": b.rating, "reviews": b.review_count, "photos": b.photo_count, "services": len(b.services or []), "score": b.last_audit_score},
        "reviews": {"waiting": waiting, "replied_30d": _count(db, Review, *live, Review.replied_at >= since), "new_30d": _count(db, Review, *live, Review.review_date >= today - timedelta(days=30))},
        "posts": {"published_30d": posts30, "scheduled": scheduled, "drafts": drafts, "last": last_post.isoformat() if last_post else None},
        "photos": {"total": b.photo_count, "added_30d": photos30},
        "updates": {"count_30d": updates30, "last": last_update.isoformat() if last_update else None},
        "insights": {"now": cur, "before": prev, "actions": series, "views": views},
        "months": _months(db, b.id),
        "pending": pending, "attention": attention,
    }


@router.get("/portfolio")
def portfolio(db: Session = Depends(get_db), user: User = Depends(current_user)):
    # only projects whose Google Business Profile is connected: a linked profile is a GMB project, whatever the service list says (SEO-only and not-yet-connected ones are not part of this dashboard)
    mine = db.scalars(only_mine(select(Business).where(Business.status != "paused"), user).order_by(Business.name))
    # can_manage: only the owner or an admin may offboard or delete (the same rule the delete endpoints apply), so the page does not offer it to anyone else
    rows = [r for r in ({**row_for(db, b), "can_manage": bool(user.sees_all or b.owner_id == user.id)} for b in mine) if r["google"]["linked"]]
    tot = {
        "projects": len(rows), "connected": sum(1 for r in rows if r["google"]["linked"]),
        "reviews_waiting": sum(r["reviews"]["waiting"] for r in rows), "replied_30d": sum(r["reviews"]["replied_30d"] for r in rows),
        "posts_30d": sum(r["posts"]["published_30d"] for r in rows), "scheduled": sum(r["posts"]["scheduled"] for r in rows),
        "photos_added_30d": sum(r["photos"]["added_30d"] for r in rows), "updates_30d": sum(r["updates"]["count_30d"] for r in rows),
        "needs_attention": sum(1 for r in rows if r["attention"]),
        "views": [sum(r["insights"]["now"]["views"] for r in rows), sum(r["insights"]["before"]["views"] for r in rows)],
        "actions": [sum(r["insights"]["now"][k] for r in rows for k in ("calls", "directions", "website_clicks")), sum(r["insights"]["before"][k] for r in rows for k in ("calls", "directions", "website_clicks"))],
    }
    return {"totals": tot, "projects": rows, "generated_at": datetime.now(timezone.utc).isoformat()}


def _sync_one(bid: int) -> dict:
    from ..services import gbp
    from ..services.activity import log
    db = SessionLocal()
    try:
        b = db.get(Business, bid)
        try:
            out = gbp.sync_business(db, b)
            log(db, "automatic", "gbp_synced", bid, **out)
            db.commit()
            return {"id": bid, "ok": True}
        except Exception as exc:  # one project's Google error must not stop the others
            db.rollback()
            from ..services import failures
            failures.sync_failed(db, db.get(Business, bid), "automatic", exc)
            return {"id": bid, "ok": False, "error": str(exc)[:200]}
    finally:
        db.close()


@router.post("/portfolio/refresh")
def refresh(max_age: int = 0, db: Session = Depends(get_db), user: User = Depends(current_user)):
    now = datetime.now(timezone.utc)
    due = []
    for b in db.scalars(only_mine(select(Business).where(Business.status != "paused"), user)):
        if not (b.gbp_location and b.gbp_account and b.connection_id and b.connection is not None and b.connection.status == "active"):
            continue
        last = b.connection.last_sync_at
        if max_age and last and now - (last if last.tzinfo else last.replace(tzinfo=timezone.utc)) < timedelta(minutes=max_age):
            continue
        due.append(b.id)
    db.close()
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(_sync_one, due[:40]))
    return {"synced": sum(1 for r in results if r["ok"]), "failed": [r for r in results if not r["ok"]], "at": now.isoformat()}
