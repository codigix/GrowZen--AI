"""The GMB Automation page: what runs by itself, what it did, what comes next, what a person has to do, and the strategy to be found in the target areas.

GET  /businesses/{id}/gmb-engine            the steps with their last result and next time, the calendar, the needs, the improvements and the strategy in short
GET  /businesses/{id}/gmb-engine/month      {month=YYYY-MM}  the month's plan: where it stands, the goals and every day (services/gmb_month.py)
GET  /businesses/{id}/gmb-engine/strategy   the position in every target area, how each is won, the area worked on, and what moves the position (services/gmb_strategy.py)
PUT  /businesses/{id}/gmb-engine/strategy   {area_ids?, searches?, confirm?}  choose the areas and searches; an empty list goes back to choosing by itself
GET  /businesses/{id}/gmb-engine/live       what is happening this moment: the run, the counts and the newest events (light: the page asks every few seconds)
POST /businesses/{id}/gmb-engine/start      {step?}  run a full round (or one step) in the background
POST /businesses/{id}/gmb-engine/stop       end the run after the step it is at
POST /businesses/{id}/gmb-engine/run        {step}   run one step and wait for it
Every figure is read from what is saved. Nothing here publishes to Google."""
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db
from ..deps import get_business
from ..models import AgentTask, Business, Post, Schedule
from ..services import ai, auto_publish, autopilot as ap, gmb_engine as engine, gmb_feed, gmb_month, gmb_strategy as strategy, growth_plan, localtime, photo_requests, review_requests
from ..services.activity import log
from ..services.task_kinds import DECISION
from . import gbp_local_seo as local

router = APIRouter(prefix="/businesses/{business_id}/gmb-engine", tags=["gmb-engine"])
_run_limit = growth_plan.RateLimit(30, name="gmb_engine_run")
AHEAD = 30  # days shown in the calendar
KIND = {"gbp_post": "Post", "gbp_photo": "Photo", "review_reply": "Review reply", "profile_edit": "Profile change", "keyword_add": "Keyword"}


def _iso(d: datetime | None) -> str | None:
    d = ap._aware(d)
    return d.isoformat() if d else None


def _steps(db: Session, b: Business, st: dict[str, Any], job: datetime | None) -> list[dict[str, Any]]:
    runs = engine.history(db, b)
    out = []
    for key, name, what, days, _ in engine.STEPS:
        last = runs[key][0] if runs[key] else None
        d = (last.detail or {}) if last else {}
        at = ap._aware(last.created_at) if last else None
        if key == "sync" and (seen := engine.synced_at(b)) and (at is None or (seen > at and d.get("status") != "failed") or seen > at + timedelta(minutes=5)):
            at, d = seen, {"status": "ok", "note": "Profile, reviews, figures and searches read from Google."}
        if key == "ask" and d.get("status") != "failed" and ap.linked(b):
            d = review_requests.state(db, b)  # it changes with every customer who is asked, so it is told as it is now
        if key == "photos" and d.get("status") != "failed" and ap.linked(b):
            d = photo_requests.state(db, b)  # likewise: a photo can come in at any moment
        out.append({"key": key, "name": name, "what": what, "every": engine.EVERY[days], "status": d.get("status") or "never", "note": d.get("note"), "last": _iso(at), "code": d.get("code"), "parts": d.get("parts"),
                    "next": _iso(engine.align(engine.due_at(key, b, runs[key]), job)) if st["enabled"] and ap.linked(b) else None})
    return out


def _coming(db: Session, b: Business, st: dict[str, Any], steps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """What happens in the next 30 days: approved items, items that wait with their planned time, the days still to be filled, and the checks."""
    now = datetime.now(timezone.utc)
    end = now + timedelta(days=AHEAD)
    out: list[dict[str, Any]] = []
    taken: set[str] = set()
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind.in_(("gbp_post", "gbp_photo")), AgentTask.status.in_(("pending", "scheduled")))):
        d = t.detail or {}
        if d.get("publish_at"):
            taken.add(d["publish_at"])
            at = ap.parse_when(d["publish_at"])
            if at and now - timedelta(days=2) < at <= end:
                p = db.get(Post, d.get("post_id")) if t.kind == "gbp_post" else None
                out.append({"at": at.isoformat(), "kind": KIND[t.kind], "title": (p.title or p.body[:70]) if p else (d.get("name") or t.title), "state": "approved" if t.status == "scheduled" else "waiting", "auto": bool(d.get("auto"))})
    if st["enabled"] and ap.linked(b):
        if st["posts_per_week"] and st["post_days"]:
            for s in ap._free_slots(b, st["post_days"], st["post_time"], 12, taken, per_week=int(st["posts_per_week"]), weeks=ap._by_week(db, b, "gbp_post"), horizon=AHEAD):
                out.append({"at": s.isoformat(), "kind": "Post", "title": "A new post is written for this day", "state": "planned", "auto": False})
        out += [{"at": s["next"], "kind": "Check", "title": s["name"], "state": "planned", "auto": True} for s in steps if s["next"] and s["every"] != "Every day" and datetime.fromisoformat(s["next"]) <= end]
    return sorted(out, key=lambda x: x["at"])


def _done(db: Session, b: Business) -> list[dict[str, Any]]:
    since = datetime.now(timezone.utc) - timedelta(days=30)
    rows = db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind.in_(ap.GATED_KINDS), AgentTask.status == "applied", AgentTask.applied_at >= since).order_by(AgentTask.applied_at.desc()).limit(40))
    return [{"at": _iso(t.applied_at), "kind": KIND.get(t.kind, "Change"), "title": t.title, "by": t.decided_by} for t in rows]


def _needs(db: Session, b: Business, st: dict[str, Any], counts: dict[str, int]) -> list[dict[str, Any]]:
    """What only a person can do, most important first. `urgent` is what stops the work or has lost something: the Overview warns of it at the top."""
    out: list[dict[str, Any]] = []

    def add(title: str, why: str, to: str, do: str, urgent: bool = False) -> None:
        out.append({"title": title, "why": why, "to": to, "do": do, "urgent": urgent})
    if not ap.linked(b):
        add("Connect this profile to Google", "Nothing can run by itself until it is connected.", "/gmb-profile/onboarding", "Connect")
        return out
    if b.connection is not None and b.connection.status != "active":
        add("Sign in to Google again", "Google ended the sign-in, so nothing can be read or sent.", "/gmb-profile/onboarding", "Sign in", urgent=True)
    if b.verification not in ("verified", "unknown"):
        add("Verify the profile with Google", f"Google shows it as {b.verification}, so customers may not see it.", "/gmb-profile/profile", "Open")
    if not st["enabled"]:
        add("Switch automation on", "The steps below run every day once it is on.", "?tab=settings", "Settings")
    if st["paused"]:
        add("Sending to Google is paused", "Approved posts are held until you resume it.", "?tab=settings", "Settings")
    if not ai.is_configured():
        add("Set up the AI on the server", "Without it no post or reply can be written.", "?tab=settings", "Settings", urgent=True)
    if counts["failed"]:
        add(f"{counts['failed']} item{'s' if counts['failed'] != 1 else ''} could not be sent", "Read the reason, then try again or dismiss.", "/google-posts", "Open", urgent=True)
    if counts["waiting"]:
        add(f"Approve {counts['waiting']} waiting item{'s' if counts['waiting'] != 1 else ''}", "They go to Google only after you say yes.", "?tab=queue", "Review")
    if not st["posts_per_week"]:
        add("Choose how many posts a week", "Posts are off, so nothing new appears on the profile.", "?tab=settings", "Settings")
    if not (st["auto_posts"] and st["auto_replies"]) and auto_publish.blocked(b) is None:
        off = [n for k, n in (("auto_posts", "routine posts"), ("auto_replies", "replies to 5★ praise")) if not st[k]]
        add(f"Let {' and '.join(off)} go out by themselves", "Anything with a price, offer, claim or complaint still waits for you.", "?tab=settings", "Settings")
    from . import citations_manage
    from ..services import gbp_audit
    job = review_requests.todo(db, b)
    if job and job["n"]:
        add(job["text"], "WhatsApp opens with the message ready, you press send.", "?tab=reviews", job["do"])
    elif job and review_requests.short_of_reviews(db, b):
        add(job["text"], f"{strategy.new_reviews(db, b)} new in the last 30 days, {int(b.review_count or 0)} in all. The aim is {local.review_target(b, db)}: steady new reviews move your place on Maps most.", "?tab=reviews", job["do"])
    if gbp_audit.open_all_day(b) and "open24" not in strategy.config(b)["confirmed"]:
        add("Check your opening hours", "Your profile says open 24 hours, every day. Set the real hours, or confirm it on the Strategy tab.", "/gmb-profile/profile?sub=hours", "Hours")
    if n := sum(1 for r in citations_manage.overview(b, db)["directories"] if r["account_page"]):
        add(f"Replace {n} listing link{'s' if n != 1 else ''}", f"{'They open' if n != 1 else 'It opens'} your own account page, so the public details cannot be compared.", "/off-page-seo/citations", "Fix")
    miss = photo_requests.missing(db, b) if st["photos_per_week"] else []
    if miss:
        add(f"Add {len(miss)} missing photo{'s' if len(miss) != 1 else ''}", f"Google has none of: {', '.join(miss)}. Take them with your phone, or pick them from your website.", "/media-management?ask=1", "Add")
    elif st["photos_per_week"] and not db.scalar(select(AgentTask.id).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_photo", AgentTask.status.in_(("pending", "scheduled"))).limit(1)):
        add("Upload real photos of the business", "The photo queue is empty. Google wants photos of the real place and work, so AI pictures are used only on posts.", "/media-management", "Upload")
    return out


def _strategy(db: Session, b: Business, st: dict[str, Any], steps: list[dict[str, Any]]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    last = {s["key"]: ap.parse_when(s["last"]) if s["last"] and s["status"] == "ok" else None for s in steps}
    d = strategy.board(db, b)
    return d, strategy.levers(db, b, st, last, d)


def _job(db: Session, b: Business) -> datetime | None:
    return ap._aware(db.scalar(select(Schedule.next_run_at).where(Schedule.business_id == b.id, Schedule.job == "autopilot", Schedule.every != "off")))


def _counts(db: Session, b: Business) -> dict[str, int]:
    by = dict(db.execute(select(AgentTask.status, func.count(AgentTask.id)).where(AgentTask.business_id == b.id, AgentTask.kind.in_(ap.GATED_KINDS), AgentTask.status.in_(("pending", "failed", "scheduled")), DECISION).group_by(AgentTask.status)).all())
    return {"waiting": by.get("pending", 0), "failed": by.get("failed", 0), "scheduled": by.get("scheduled", 0)}


@router.get("/live")
def live(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    st = ap.settings(b)
    return {"now": datetime.now(timezone.utc).isoformat(), "linked": ap.linked(b), "enabled": st["enabled"], "paused": st["paused"], "run": engine.current(db, b), "counts": _counts(db, b),
            "next_run": _iso(_job(db, b)) if st["enabled"] else None, "feed": gmb_feed.feed(db, b)}


@router.get("/feed")
def history_feed(b: Business = Depends(get_business), db: Session = Depends(get_db), limit: int = Query(default=200, ge=1, le=300)):
    """What happened on this profile, newest first, in plain sentences: the History tab."""
    return gmb_feed.feed(db, b, limit)


@router.get("")
def plan(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    st = ap.settings(b)
    job = _job(db, b)
    counts = _counts(db, b)
    seo = local.build(b, db)
    steps = _steps(db, b, st, job)
    done = _done(db, b)
    d, moves = _strategy(db, b, st, steps)
    return {"linked": ap.linked(b), "enabled": st["enabled"], "paused": st["paused"], "running": engine.is_running(b), "auto_posts": st["auto_posts"], "auto_replies": st["auto_replies"], "auto_blocked": auto_publish.blocked(b),
            "timezone": str(localtime.tz_of(b)), "next_run": _iso(job) if st["enabled"] else None, "counts": {**counts, "done": len(done)}, "steps": steps, "coming": _coming(db, b, st, steps), "done": done,
            "needs": _needs(db, b, st, counts), "improve": [{k: a.get(k) for k in ("key", "area", "level", "title", "fix", "to")} for a in seo["actions"]], "score": seo["score"],
            "strategy": {**{k: d[k] for k in ("won", "first3", "cells", "read", "at", "focus")}, "of": len(d["areas"]), "moves": [{k: m[k] for k in ("key", "title", "state", "done", "of")} for m in moves]}}


@router.get("/month")
def month_plan(month: str | None = Query(default=None, pattern=r"^20\d\d-(0[1-9]|1[0-2])$"), b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """One month: where the profile stands, the goals, and each day with what was done or is planned (services/gmb_month.py)."""
    return gmb_month.build(db, b, month)


@router.get("/strategy/ideas")
def strategy_ideas(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Other searches worth looking at, for the person who chooses."""
    now = strategy.searches(db, b)[0]
    return {"ideas": [w for w in strategy.ideas(db, b, 10) if w not in now]}


@router.get("/strategy")
def get_strategy(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from ..competitors import service
    st = ap.settings(b)
    steps = _steps(db, b, st, _job(db, b))
    d, moves = _strategy(db, b, st, steps)
    read = next(s for s in steps if s["key"] == "areas")
    return {**d, "linked": ap.linked(b), "enabled": st["enabled"], "ready": service.competitors_enabled(), "has_pin": b.lat is not None and b.lng is not None, "moves": moves, "website": strategy.website(db, b),
            "max_areas": strategy.MAX_AREAS, "max_searches": strategy.MAX_SEARCHES, "rings": [strategy.NEAR_KM, strategy.NEXT_KM], "last": {k: read[k] for k in ("status", "note", "last", "next")}}


class StrategyIn(BaseModel):
    area_ids: list[int] | None = Field(default=None, max_length=15)
    searches: list[str] | None = Field(default=None, max_length=6)
    confirm: Literal["open24", "areas"] | None = None


@router.put("/strategy")
def put_strategy(body: StrategyIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    try:
        strategy.save(db, b, body.area_ids, body.searches, body.confirm)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    log(db, user.name, "gmb_strategy_changed", b.id, **body.model_dump(exclude_none=True))
    db.commit()
    return get_strategy(b, db)


Step = Literal["sync", "audit", "maps", "areas", "competitors", "citations", "website", "drafts", "photos", "ask", "report"]


class RunIn(BaseModel):
    step: Step


class StartIn(BaseModel):
    step: Step | None = None


@router.post("/start", status_code=202)
def start(body: StartIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not ap.linked(b):
        raise HTTPException(409, "Connect this profile to Google first.")
    if body.step in (None, "drafts") and not ap.settings(b)["enabled"]:
        raise HTTPException(409, "Switch automation on first.")
    if not _run_limit.hit(user.id):
        raise HTTPException(429, "Too many runs in an hour. Try again later.")
    try:
        engine.start(db, b, body.step, user.name)
    except engine.Busy as exc:
        raise HTTPException(409, str(exc)) from exc
    return engine.current(db, b)


@router.post("/stop")
def stop(b: Business = Depends(get_business), db: Session = Depends(get_db), _: User = Depends(current_user)):
    if not engine.stop(db, b):
        raise HTTPException(409, "Nothing is running now.")
    return engine.current(db, b)


@router.post("/run")
def run(body: RunIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not ap.linked(b):
        raise HTTPException(409, "Connect this profile to Google first.")
    if body.step == "drafts" and not ap.settings(b)["enabled"]:
        raise HTTPException(409, "Switch automation on first.")
    if not _run_limit.hit(user.id):
        raise HTTPException(429, "Too many runs in an hour. Try again later.")
    try:
        return engine.run(db, b, body.step, user.name)[0]
    except engine.Busy as exc:
        raise HTTPException(409, str(exc)) from exc
