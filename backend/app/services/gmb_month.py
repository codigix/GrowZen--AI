"""The month on the GMB Automation page: where the profile stands, the plan for the month, and what happens on each day.

A day behind today shows what was done, from the records. Today and the days ahead show what is planned: approved and waiting items at their times, the days a post is still to be written for
and a photo is still to be added, the weekly and monthly checks, and the customers to ask, counted from the customer list at the app's own pace. Nothing is guessed about Google's results.

The plan of the month running is saved: how many posts and photos, the areas aimed at, and every improvement the profile needs, with the figures it started from. What was aimed at stays,
how far it is gets read again, and a month that is over shows its plan as it was last read. Nothing here reads Google or publishes."""
from __future__ import annotations

import re
from calendar import monthrange
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import ActivityLog, AgentTask, Business, InsightDay, Post, Review, ReviewCustomer, Schedule, SearchSnapshot
from . import approvals, autopilot as ap, gmb_engine as engine, gmb_strategy as strategy, localtime, photo_requests, post_image_host, post_pictures, review_requests, season
from .review_counts import UNANSWERED
from .task_kinds import DECISION

BACK = 12  # months that can be looked back at
ORDER = {"failed": 0, "waiting": 1, "approved": 2, "planned": 3, "done": 4}  # inside a day: what needs attention first
KIND = {"gbp_post": "post", "gbp_photo": "photo", "review_reply": "reply", "profile_edit": "profile", "keyword_add": "search"}
CHECK = {"audit": "Profile check", "maps": "Maps check", "areas": "Area check", "competitors": "Competitors", "citations": "Listings check", "website": "Website check", "photos": "Photo reminder", "report": "Report"}
KEEP = "gmb_plan:"  # a saved plan's kind in search_snapshots, one row a month (the monthly report keeps its words there too)
IMPROVE = ("profile", "website", "listings")  # the rows of the strategy whose checks are the month's profile improvements
QUEUE = "?tab=queue"


def _many(n: int, one: str, more: str | None = None) -> str:
    return f"{n} {one if n == 1 else more or one + 's'}"


def add_months(d: date, n: int) -> date:
    """The first day of the month `n` months from `d`."""
    y, m = divmod(d.year * 12 + d.month - 1 + n, 12)
    return date(y, m + 1, 1)


def _local(b: Business, at: datetime | None) -> datetime | None:
    at = ap._aware(at)
    return at.astimezone(localtime.tz_of(b)) if at else None


def _when(value: Any) -> datetime | None:
    try:
        return ap.parse_when(value)
    except ap.AutopilotError:
        return None


def _item(kind: str, state: str, short: str, text: str, at: datetime | None = None, to: str | None = None, you: bool = False, note: str | None = None, **more: Any) -> dict[str, Any]:
    """`more`: for a post or photo with its own place on the calendar: its name, exact time (`when`), id, picture, and what could stop it (`warn`)."""
    return {"type": kind, "state": state, "short": short, "text": text, "time": f"{at:%H:%M}" if at else None, "to": to, "you": you, "note": note, **more}


class _Month:
    """The days of one month, filled one source at a time."""

    def __init__(self, b: Business, first: date, today: date):
        self.b, self.first, self.today = b, first, today
        self.last = first.replace(day=monthrange(first.year, first.month)[1])
        tz = localtime.tz_of(b)
        self.lo = datetime.combine(first, time.min, tzinfo=tz).astimezone(timezone.utc)
        self.hi = datetime.combine(self.last + timedelta(days=1), time.min, tzinfo=tz).astimezone(timezone.utc)
        self.items: dict[date, list[dict[str, Any]]] = defaultdict(list)
        self.n: Counter[str] = Counter()

    def add(self, day: date | None, item: dict[str, Any]) -> None:
        if day and self.first <= day <= self.last:
            self.items[day].append(item)

    def has(self, day: date) -> bool:
        return self.first <= day <= self.last


# ------------------------------------------------------------------------------------------------------------------- what was done, and what is prepared
def _tasks(db: Session, m: _Month) -> None:
    b = m.b
    sent = and_(AgentTask.status == "applied", AgentTask.applied_at >= m.lo, AgentTask.applied_at < m.hi)
    held = and_(AgentTask.status.in_(("pending", "scheduled", "approved", "unknown", "failed")), DECISION)
    rows = list(db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind.in_(ap.GATED_KINDS), or_(sent, held)).order_by(AgentTask.id)))
    ids = {int(x) for t in rows if str(x := (t.detail or {}).get("post_id")).isdigit()}
    posts = {p.id: p for p in db.scalars(select(Post).where(Post.id.in_(ids)))} if ids else {}
    replies: Counter[date] = Counter()
    undated: Counter[str] = Counter()
    stale = approvals.changed(db, rows)  # approved, then changed: they will not be sent without a new yes
    for t in rows:
        d, kind = t.detail or {}, KIND[t.kind]
        p = posts.get(int(d["post_id"])) if kind == "post" and str(d.get("post_id")).isdigit() else None
        name = (p.title or p.body[:70]) if p else photo_requests.NAMES.get(d.get("category") or "ADDITIONAL", "Other") if kind == "photo" else t.title
        if t.status == "applied":
            at = _local(b, t.applied_at)
            m.n[f"{kind}_done"] += 1
            if p is not None:
                m.n[f"post_seen_{p.id}"] += 1
            if kind == "reply":
                replies[at.date()] += 1
                continue
            text = {"post": f"Post published: {name}", "photo": f"Photo added to Google: {name}", "profile": "Profile updated on Google", "search": f"Started tracking “{d.get('keyword') or t.title}”"}[kind]
            m.add(at.date(), _item(kind, "done", {"post": "Post", "photo": "Photo", "profile": "Profile", "search": "Search"}[kind], text, at, "/google-posts" if kind == "post" else None))
        elif t.status == "failed":
            at = _local(b, _when((t.result or {}).get("at")) or t.created_at)
            m.add(at.date() if at else None, _item(kind, "failed", "Not sent", f"Could not be sent: {name}", at, f"{QUEUE}&show=failed", True, (t.result or {}).get("error")))
        elif kind in ("post", "photo"):
            at = _local(b, _when(d.get("publish_at")))
            if at is None:
                undated[kind] += t.status == "pending"
                continue
            again = t.id in stale
            ok = t.status != "pending" and not again
            if m.has(at.date()):
                m.n[f"{kind}_ahead"] += 1
                m.n[f"{kind}_{'approved' if ok else 'waiting'}"] += 1
            label = "Post" if kind == "post" else "Photo"
            late = not ok and at.date() < m.today
            bare = not ok and post_pictures.needs_picture(t, p)
            warn = ("It changed after you approved it, so it will not be sent. Take it back in Approvals and approve it again." if again
                    else "Its picture is only on the computer where it was made. Keep the app running there at this time, or make the picture again on the live site." if p is not None and post_image_host.only_on_one_computer(b, p.image_url) else None)
            m.add(at.date(), _item(kind, "approved" if ok else "waiting", label, f"{label}: {name}", at, f"{QUEUE}&item={t.id}" + ("&show=approved" if ok or again else ""), not ok,
                                   "Approved: it goes out at this time." if ok else "Needs your approval again." if again else "Its day has passed. Approve it and it goes out on the next free day." if late else "Needs its picture first." if bare else "Waits for your approval.",
                                   id=t.id if t.status in ("pending", "scheduled") else None, name=name, when=at.isoformat(), warn=warn, again=again,
                                   image=None if bare else p.image_url if p is not None else f"/businesses/{b.id}/autopilot/photos/{t.id}" if kind == "photo" else None))
        elif t.status == "pending":
            undated[kind] += 1
    for day, n in replies.items():
        m.add(day, _item("reply", "done", _many(n, "reply", "replies"), f"{_many(n, 'review reply', 'review replies')} posted"))
    if total := sum(undated.values()):
        words = {"post": ("post", "posts"), "photo": ("photo", "photos"), "reply": ("reply", "replies"), "profile": ("profile change", "profile changes"), "search": ("search idea", "search ideas")}
        what = ", ".join(_many(v, *words[k]) for k, v in undated.items() if v)
        m.add(m.today, _item("approve", "waiting", f"Approve {total}", f"Approve what waits: {what}", to=QUEUE, you=True))


def _posts_elsewhere(db: Session, m: _Month) -> None:
    """Posts that went out without an approval card: published here by hand, or written on Google itself (read at the last sync)."""
    b = m.b
    for p in db.scalars(select(Post).where(Post.business_id == b.id, Post.status == "published", Post.published_at >= m.lo, Post.published_at < m.hi)):
        if not m.n[f"post_seen_{p.id}"]:
            at = _local(b, p.published_at)
            m.n["post_done"] += 1
            m.add(at.date(), _item("post", "done", "Post", f"Post published: {p.title or p.body[:70]}", at, "/google-posts"))
    known = set(db.scalars(select(Post.external_id).where(Post.business_id == b.id, Post.external_id.is_not(None))))
    for g in ((b.gbp_status or {}).get("live") or {}).get("posts") or []:
        at = _when(g.get("created"))
        if at and m.lo <= at < m.hi and g.get("id") not in known:
            at = _local(b, at)
            m.n["post_done"] += 1
            m.add(at.date(), _item("post", "done", "Post", f"Post on Google: {' '.join(str(g.get('summary') or '').split())[:70]}", at, "/google-posts"))


def _reviews_and_asks(db: Session, m: _Month) -> None:
    b = m.b
    stars: dict[date, list[int]] = defaultdict(list)
    for day, rating in db.execute(select(Review.review_date, Review.rating).where(Review.business_id == b.id, Review.gone_at.is_(None), Review.review_date >= m.first, Review.review_date <= m.last)):
        stars[day].append(rating)
    for day, rows in stars.items():
        m.n["review"] += len(rows)
        m.add(day, _item("review", "done", _many(len(rows), "review"), f"{_many(len(rows), 'new review')}: {', '.join(f'{r}★' for r in rows)}", to="/reviews"))
    C = ReviewCustomer
    for column, kind, word in ((C.asked_at, "ask", "Asked"), (C.reminded_at, "remind", "Reminded")):
        days: Counter[date] = Counter(_local(b, at).date() for at in db.scalars(select(column).where(C.business_id == b.id, column >= m.lo, column < m.hi)))
        for day, n in days.items():
            m.n[kind] += n
            m.add(day, _item(kind, "done", f"{word} {n}", f"{word} {_many(n, 'customer')} for a review", to="?tab=reviews"))


def _runs(db: Session, m: _Month) -> None:
    """The weekly and monthly checks that ran, what the daily run wrote, and photos added on the Photos page."""
    b = m.b
    weekly = {k for k, _, _, every, _ in engine.STEPS if every >= 7}
    latest: dict[tuple[date, str], tuple[datetime, dict[str, Any]]] = {}
    for r in db.scalars(select(ActivityLog).where(ActivityLog.business_id == b.id, ActivityLog.action == engine.ACTION, ActivityLog.created_at >= m.lo, ActivityLog.created_at < m.hi).order_by(ActivityLog.id)):
        d, at = r.detail or {}, _local(b, r.created_at)
        latest[(at.date(), d.get("step"))] = (at, d)
    for (day, step), (at, d) in latest.items():
        status, note = d.get("status"), d.get("note")
        if step in weekly:
            state = {"ok": "done", "failed": "failed", "waiting": "waiting"}.get(status)
            if state:
                m.add(day, _item("check", state, CHECK.get(step, step), CHECK.get(step, step), at, None, state == "waiting", note))
        elif step == "drafts" and status == "ok" and str(note).startswith("Written:"):
            m.add(day, _item("draft", "done", "Written", str(note).rstrip("."), at, QUEUE, note="Prepared for your approval."))
        elif step == "sync" and status == "failed":
            m.add(day, _item("check", "failed", "Google not read", "Google could not be read", at, "/gmb-profile/sync", True, note))
    for r in db.scalars(select(ActivityLog).where(ActivityLog.business_id == b.id, ActivityLog.action == "gbp_media_added", ActivityLog.created_at >= m.lo, ActivityLog.created_at < m.hi)):
        at = _local(b, r.created_at)
        m.n["photo_done"] += 1
        m.add(at.date(), _item("photo", "done", "Photo", "Photo added to Google", at, "/media-management"))


def _figures(db: Session, m: _Month) -> dict[date, dict[str, int]]:
    rows = db.scalars(select(InsightDay).where(InsightDay.business_id == m.b.id, InsightDay.day >= m.first, InsightDay.day <= m.last))
    return {r.day: {"views": r.views_search + r.views_maps, "calls": r.calls, "directions": r.directions, "website_clicks": r.website_clicks} for r in rows}


# ------------------------------------------------------------------------------------------------------------------- what is planned
def _free_days(db: Session, m: _Month, st: dict[str, Any], word: str) -> list[datetime]:
    """The coming times up to the end of the month that a new post or photo (`word`) can take, at the settings' pace: counted from today, past weeks' own items included."""
    b, kind = m.b, f"gbp_{word}"
    per, days = st[f"{word}s_per_week"], st[f"{word}_days"]
    if not (per and days) or m.last < m.today:
        return []
    taken = {(t.detail or {}).get("publish_at") for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == kind, AgentTask.status.in_(("pending", "scheduled"))))} - {None}
    return [_local(b, s) for s in ap._free_slots(b, days, st[f"{word}_time"], 99, taken, per_week=int(per), weeks=ap._by_week(db, b, kind), horizon=(m.last - m.today).days + 1)]


def _post_days(db: Session, m: _Month, st: dict[str, Any]) -> None:
    how = "A routine post goes out without asking, as you allowed. Any other waits for your yes." if st["auto_posts"] else "It waits for your yes before it goes out."
    for at in _free_days(db, m, st, "post"):
        if m.has(at.date()):
            m.n["post_ahead"] += 1
            m.add(at.date(), _item("post", "planned", "New post", "Not written yet: press Run now, or the daily round writes it" if (at.date() - m.today).days < ap.AHEAD else "A new post, written about a month before this day", at, note=how, when=at.isoformat()))


def _photo_days(db: Session, m: _Month, st: dict[str, Any], missing: list[str]) -> None:
    """The days a photo can go out and none waits yet: a person has to add one. What the profile is missing comes first, in Google's order."""
    for i, at in enumerate(_free_days(db, m, st, "photo")):  # counted from today, so a later month names what is then still missing
        if m.has(at.date()):
            want = missing[i] if i < len(missing) else None
            m.n["photo_ahead"] += 1
            m.add(at.date(), _item("photo", "planned", "Add photo", f"Add a photo: {want}" if want else "Add a real photo of your work", to="/media-management?ask=1" if want else "/media-management", you=True, when=at.isoformat()))


def _checks_ahead(db: Session, m: _Month, st: dict[str, Any], job: datetime | None) -> None:
    b = m.b
    runs = engine.history(db, b)
    for key, name, what, every, _ in engine.STEPS:
        if every < 7 or (key == "photos" and not (st["photos_per_week"] and photo_requests.missing(db, b))):
            continue
        newest = (runs[key][0].detail or {}) if runs[key] else {}
        needs = newest.get("note") if newest.get("status") == "waiting" and key != "photos" else None
        day = _local(b, engine.align(engine.due_at(key, b, runs[key]), job)).date()
        while day <= m.last:
            if day >= max(m.first, m.today):
                m.add(day, _item("check", "waiting" if needs else "planned", CHECK.get(key, name), CHECK.get(key, name), note=needs or what, you=bool(needs)))
            day = add_months(day, 1).replace(day=3) if key == "report" else day + timedelta(days=every)


def _asks_ahead(db: Session, m: _Month) -> None:
    """Whom there is to ask on each coming day, if every message of the days before it is sent: the list's own order and pace."""
    b = m.b
    cfg = review_requests.settings(b)
    if not cfg["on"] or review_requests.no_link(b) or m.last < m.today:
        return
    C, pace = ReviewCustomer, review_requests.pace(b)
    midnight = datetime.combine(m.today, time.min, tzinfo=localtime.tz_of(b)).astimezone(timezone.utc)
    ask: dict[date, Counter[str]] = defaultdict(Counter)
    for channel in ("whatsapp", "email"):
        if channel == "email" and review_requests.not_ready():
            continue
        mine = (C.business_id == b.id, C.channel == channel)
        queue = [served + timedelta(days=cfg["days"]) if served else m.today for served in db.scalars(select(C.served_on).where(*mine, C.status == "waiting").order_by(*review_requests.TURN))]
        asked = db.scalar(select(func.count(C.id)).where(*mine, C.asked_at >= midnight)) or 0
        day = m.today
        while queue and day <= m.last:
            room = max(0, pace - (asked if day == m.today else 0))
            take = set([i for i, ready in enumerate(queue) if ready <= day][:room])
            if take:
                ask[day][channel] += len(take)
                queue = [ready for i, ready in enumerate(queue) if i not in take]
            day += timedelta(days=1)
        for at in db.scalars(select(C.asked_at).where(*mine, C.status == "asked")):
            sent = _local(b, at).date()
            day = max(sent + timedelta(days=review_requests.REMIND_AFTER), m.today)
            if day <= sent + timedelta(days=review_requests.REMIND_UNTIL):
                ask[day][f"{channel}_remind"] += 1
    for day, by in ask.items():
        if n := by["whatsapp"]:
            m.add(day, _item("ask", "planned", f"Ask {n}", f"Ask {_many(n, 'customer')} for a review on WhatsApp (you press send)", to="?tab=reviews", you=True))
        if n := by["email"]:
            m.add(day, _item("ask", "planned", f"Email {n}", f"{_many(n, 'review request')} go out by email", to="?tab=reviews"))
        if n := by["whatsapp_remind"]:
            m.add(day, _item("remind", "planned", f"Remind {n}", f"Remind {_many(n, 'customer')} on WhatsApp (you press send)", to="?tab=reviews", you=True))
        if n := by["email_remind"]:
            m.add(day, _item("remind", "planned", f"Remind {n}", f"{_many(n, 'reminder')} go out by email", to="?tab=reviews"))


# ------------------------------------------------------------------------------------------------------------------- where it stands
def _stand(db: Session, b: Business, board: dict[str, Any], missing: list[str]) -> dict[str, Any]:
    from ..routers import gbp_local_seo as local
    return {"score": local.build(b, db)["score"],
            "reviews": {"count": int(b.review_count or 0), "rating": float(b.rating) if b.rating else None, "target": local.review_target(b, db), "new30": strategy.new_reviews(db, b),
                        "unanswered": db.query(Review).filter(Review.business_id == b.id, *UNANSWERED).count()},
            "maps": {"first3": board["first3"], "cells": board["cells"], "won": board["won"], "areas": len(board["areas"]), "read": board["read"], "focus": board["focus"]["name"] if board["focus"] else None},
            "missing_photos": missing}


# ------------------------------------------------------------------------------------------------------------------- the month's plan, as saved
def _checks(levers: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Every check of the profile, the website and the listings, under a name that stays when the numbers in it change. Google's verification belongs with the profile: without it nothing else shows.
    A verification Google has not told us about is not asked for, as in the list of what needs a person."""
    out = {}
    rows = {key: levers[key]["checks"] for key in IMPROVE}
    rows["profile"] = [c for c in levers["connect"]["checks"] if c["text"] == "Verified by Google" and c["value"] != "unknown"] + rows["profile"]
    for key in IMPROVE:
        for c in rows[key]:
            you = c["you"] or {}
            name = re.sub(r"\d[\d,]*", "#", c["text"])
            out[f"{key}:{name}"] = {"lever": key, "title": c["text"], "done": c["ok"], "value": c["value"], "todo": you.get("text"), "to": you.get("to"), "do": you.get("do")}
    return out


def _plan_now(m: _Month, st: dict[str, Any], board: dict[str, Any], stand: dict[str, Any], checks: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """The month's plan as things are now."""
    return {"basis": [bool(st["enabled"]), st["posts_per_week"], st["post_days"], st["photos_per_week"], st["photo_days"]],
            "posts": m.n["post_done"] + m.n["post_ahead"], "photos": m.n["photo_done"] + m.n["photo_ahead"], "reviews": strategy.STEADY,
            "areas": [{"id": a["id"], "name": a["name"], "km": a["km"], "top": None if a["state"] == "new" else a["top"], "of": a["of"]} for a in board["areas"]],
            "improvements": [{"id": k, **c} for k, c in checks.items() if not c["done"] and c["todo"]],  # a check with nothing for anyone to do is the app's own round
            "types": [{"name": n, "done": False} for n in stand["missing_photos"]],
            "figures": {"score": stand["score"], "reviews": stand["reviews"]["count"], "first3": board["first3"] if board["read"] else None, "cells": board["cells"]}}


def _follow(old: dict[str, Any] | None, now: dict[str, Any], checks: dict[str, dict[str, Any]], missing: list[str], today: date) -> dict[str, Any]:
    """The saved plan brought up to date: what was aimed at stays, how far it is is read again, and what is newly wrong joins it. Posts and photos change only with the settings."""
    figures = now["figures"]
    if not old:
        return {"made": today.isoformat(), **{k: now[k] for k in ("basis", "posts", "photos", "reviews", "improvements", "types")},
                "areas": [{**a, "start": a["top"]} for a in now["areas"]], "start": figures, "end": figures}
    began = {a["id"]: a.get("start") for a in old["areas"]}
    kept = [{**i, **checks[i["id"]]} for i in old["improvements"] if i["id"] in checks]
    have = {i["id"] for i in kept}
    types = [{"name": t["name"], "done": t["name"] not in missing} for t in old["types"]]
    changed = now["basis"][0] and now["basis"] != old["basis"]  # new settings while automation is on; switching it off keeps the aim
    return {**old, **({k: now[k] for k in ("basis", "posts", "photos")} if changed else {}), "reviews": now["reviews"],
            "areas": [{**a, "start": a["top"] if began.get(a["id"]) is None else began[a["id"]]} for a in now["areas"]],
            "improvements": kept + [i for i in now["improvements"] if i["id"] not in have],
            "types": types + [t for t in now["types"] if t["name"] not in {x["name"] for x in types}],
            "start": {k: v if old["start"].get(k) is None else old["start"][k] for k, v in figures.items()}, "end": figures}


def _saved(db: Session, b: Business, month: str) -> SearchSnapshot | None:
    return db.scalar(select(SearchSnapshot).where(SearchSnapshot.business_id == b.id, SearchSnapshot.kind == KEEP + month))


def _save(db: Session, b: Business, month: str, row: SearchSnapshot | None, data: dict[str, Any]) -> None:
    if row is not None and row.payload == data:
        return
    row = row or SearchSnapshot(business_id=b.id, kind=KEEP + month)
    row.payload = data  # fetched_at stays empty: this is not a reading of Google, and the sidebar counts those
    db.add(row)
    try:
        db.commit()
    except IntegrityError:  # another request saved it at the same moment
        db.rollback()


def _plan(db: Session, m: _Month, st: dict[str, Any], board: dict[str, Any], stand: dict[str, Any], kind: str, linked: bool, levers: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    """The plan of this month: the running one is saved and followed, a coming one is only shown, a past one is as it was last read (None when none was saved)."""
    b, month = m.b, f"{m.first:%Y-%m}"
    row = _saved(db, b, month)
    data = row.payload if row is not None else None
    focus = None
    if kind != "past":
        if not linked:
            return None
        checks = _checks(levers)
        keep = kind == "current" and (data is not None or st["enabled"])
        data = _follow(data if keep else None, _plan_now(m, st, board, stand, checks), checks, stand["missing_photos"], m.today)
        if keep:
            _save(db, b, month, row, data)
        else:
            data = {**data, "made": None}
        focus = board["focus"]["id"] if board["focus"] else None
    if not data:
        return None
    n = m.n
    return {"saved": data["made"],
            "posts": {"planned": data["posts"], "done": n["post_done"], "approved": n["post_approved"], "waiting": n["post_waiting"]},
            "photos": {"planned": data["photos"], "done": n["photo_done"], "approved": n["photo_approved"], "waiting": n["photo_waiting"], "types": data["types"]},
            "reviews": {"planned": data["reviews"], "done": n["review"]},
            "areas": [{**a, "focus": a["id"] == focus} for a in data["areas"]],
            "improvements": data["improvements"], "start": data["start"], "end": data["end"]}


# ------------------------------------------------------------------------------------------------------------------- the month
def build(db: Session, b: Business, month: str | None = None) -> dict[str, Any]:
    """One month for the page. Reading the month that is running also saves its plan, or brings the saved one up to date."""
    today = localtime.today(b)
    this = today.replace(day=1)
    first = date(int(month[:4]), int(month[5:7]), 1) if month else this
    earliest, latest = add_months(this, -BACK), add_months(this, 1)
    first = min(max(first, earliest), latest)
    m = _Month(b, first, today)
    st = ap.settings(b)
    linked = ap.linked(b)
    job = ap._aware(db.scalar(select(Schedule.next_run_at).where(Schedule.business_id == b.id, Schedule.job == "autopilot", Schedule.every != "off"))) if st["enabled"] else None
    missing = photo_requests.missing(db, b)

    _tasks(db, m)
    _posts_elsewhere(db, m)
    _reviews_and_asks(db, m)
    _runs(db, m)
    if linked and st["enabled"]:
        _post_days(db, m, st)
        _photo_days(db, m, st, missing)
        _checks_ahead(db, m, st, job)
    if linked:
        _asks_ahead(db, m)

    figures = _figures(db, m)
    totals = {k: sum(f[k] for f in figures.values()) for k in ("views", "calls", "directions", "website_clicks")}
    board = strategy.board(db, b)
    stand = _stand(db, b, board, missing)
    runs = engine.history(db, b)
    levers = {r["key"]: r for r in strategy.levers(db, b, st, {k: engine.last_ok(k, b, runs[k]) for k in engine.KEYS}, board)}
    kind = "past" if m.last < this else "next" if first > today else "current"
    special = season.on_days(b, first, m.last)
    days = []
    for i in range((m.last - first).days + 1):
        d = first + timedelta(days=i)
        days.append({"date": d.isoformat(), "items": sorted(m.items.get(d, []), key=lambda x: (ORDER[x["state"]], x["time"] or "99", x["type"])), "figures": figures.get(d), "festival": special.get(d)})
    out = {"month": f"{first:%Y-%m}", "label": f"{first:%B %Y}", "kind": kind, "today": today.isoformat(), "timezone": str(localtime.tz_of(b)),
           "prev": f"{add_months(first, -1):%Y-%m}" if first > earliest else None, "next": f"{add_months(first, 1):%Y-%m}" if first < latest else None,
           "linked": linked, "enabled": st["enabled"], "paused": st["paused"], "run_at": f"{_local(b, job):%H:%M}" if job else None,
           "per_week": {"posts": ap.a_week(st, "post"), "photos": ap.a_week(st, "photo")},
           "times": {"posts": {"days": st["post_days"], "time": st["post_time"]}, "photos": {"days": st["photo_days"], "time": st["photo_time"]}},
           "stand": stand, "levers": {k: {"title": levers[k]["title"], "effect": levers[k]["effect"], "does": levers[k]["does"]} for k in IMPROVE},
           "results": {"posts": m.n["post_done"], "replies": m.n["reply_done"], "photos": m.n["photo_done"], "reviews": m.n["review"], "asked": m.n["ask"], "figure_days": len(figures), **totals},
           "days": days}
    return {**out, "plan": _plan(db, m, st, board, stand, kind, linked, levers)}  # last: saving it ends the transaction


def remember(db: Session, b: Business) -> None:
    """Save the plan of the month running, or bring it up to date: the daily run calls this, so a month has its plan even when nobody opens the page."""
    if ap.linked(b):
        build(db, b)
