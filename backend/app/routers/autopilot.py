"""Autopilot API: what is prepared, what waits for approval, what is scheduled, and the one-click decisions.

GET  /businesses/{id}/autopilot                     settings, the approval inbox, the schedule, results
PUT  /businesses/{id}/autopilot/settings
POST /businesses/{id}/autopilot/generate            {what: posts|replies|profile|all}   prepare drafts now (AI)
POST /businesses/{id}/autopilot/photos              {files: [{name, data, category}]}   queue photos
GET  /businesses/{id}/autopilot/photos/{task_id}    the queued photo (to preview)
PATCH /businesses/{id}/autopilot/items/{id}         edit the text or the time of a waiting item
POST /businesses/{id}/autopilot/items/{id}/approve  {publish_at?, now?, free?}   approve ONE item
POST /businesses/{id}/autopilot/items/{id}/reject | unschedule | retry
POST /businesses/{id}/autopilot/approve-posts       {ids}   approve several posts, each at its own proposed time
Nothing reaches Google except through an approval of that exact item.
"""
import re
import zlib
from datetime import date, datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db, release_connection
from ..deps import get_business
from ..models import AgentTask, Business, InsightDay, Post, Review, Schedule
from ..services.review_counts import UNANSWERED
from ..services import agent, approvals, auto_publish, autopilot as ap, client_notice, lessons, localtime, picture_check, post_image_host, post_offers, post_pictures, post_products, preflight, review_requests, season
from ..services import growth_plan as plan
from ..services.activity import log
from ..services.task_kinds import DECISION

router = APIRouter(prefix="/businesses/{business_id}/autopilot", tags=["autopilot"])
_gen_limit = plan.RateLimit(10, name="autopilot_generate")
_look_limit = plan.RateLimit(40, name="picture_check")
_photo_limit = plan.RateLimit(20, name="autopilot_photos")
OPEN = ("pending", "scheduled")


def _task(db: Session, b: Business, tid: int) -> AgentTask:
    t = db.get(AgentTask, tid)
    if not t or t.business_id != b.id or t.kind not in ap.GATED_KINDS:
        raise HTTPException(404, "Item not found")
    return t


def _item(db: Session, b: Business, t: AgentTask, guard: preflight.Guard | None = None) -> dict[str, Any]:
    """`guard`: one for the whole list, so the owner's other projects are read once."""
    d = t.detail or {}
    out: dict[str, Any] = {"id": t.id, "kind": t.kind, "status": t.status, "title": t.title, "publish_at": d.get("publish_at"), "approved_by": d.get("approved_by"), "approved_at": d.get("approved_at"),
                           "created_at": t.created_at.isoformat() if t.created_at else None, "result": t.result or {}, "source": d.get("source") or "agent", "auto": bool(d.get("auto")),
                           "decided_by": t.decided_by, "decided_at": t.decided_at.isoformat() if t.decided_at else None, "reject_note": d.get("reject_note"),
                           "applied_at": t.applied_at.isoformat() if t.applied_at else None, "retry_at": d.get("retry_at"), "drawing": post_pictures.being_drawn(t)}
    if t.status in ("pending", "scheduled", "failed"):
        out["risk"], out["risk_why"] = (guard or preflight.Guard(db, b)).risk(t)
    if t.kind == "gbp_post":
        p = db.get(Post, d.get("post_id"))
        out |= {"text": (p.body if p else d.get("body")) or "", "headline": p.title if p else None, "cta": p.cta_type if p else None, "image_url": p.image_url if p else None, "topic": d.get("topic"), "area": d.get("area"), "post_id": d.get("post_id"),
                "post_type": p.post_type if p else None, "cta_url": p.cta_url if p else None, "coupon_code": p.coupon_code if p else None,
                "starts_on": p.starts_on.isoformat() if p and p.starts_on else None, "ends_on": p.ends_on.isoformat() if p and p.ends_on else None,
                "published_at": p.published_at.isoformat() if p and p.published_at else None}
        out["needs_picture"] = t.status == "pending" and not out["drawing"] and post_pictures.needs_picture(t, p)
        out |= {"photo_from": d.get("photo_from"), "picture_own": bool(d.get("picture_own")), "fixed": d.get("fixed") or [], "product": (d.get("product") or {}).get("name"), "price": {k: d["price"].get(k) for k in ("amount", "label")} | {"own": not d["price"].get("page")} if d.get("price") else None, "picture_check": picture_check.current(t, p) if t.status == "pending" else None}
        out["picture_local"] = bool(p) and t.status in OPEN and post_image_host.only_on_one_computer(b, p.image_url)
        if p and not p.image_url and not out["needs_picture"] and t.status not in ("applied", "rejected", "handoff") and not out["drawing"]:  # sent like this it carries a card made from its own words: the person sees that card
            words = "|".join(str(x) for x in (p.title, p.body, p.post_type, p.coupon_code, p.starts_on, p.ends_on))
            out["card"] = f"/public/gbp-post-image/{post_image_host.token_for(p.id)}.jpg?v={zlib.crc32(words.encode()):08x}"
    elif t.kind == "review_reply":
        r = db.get(Review, d.get("review_id"))
        when = (r.review_at or r.review_date) if r else None
        out |= {"risk_flags": d.get("risk_flags") or [], "text": (r.reply_text if r and r.reply_text else d.get("text")) or "", "review": {"author": r.author, "rating": r.rating, "text": r.body, "at": str(when) if when else None} if r else None}
    elif t.kind == "profile_edit":
        out |= {"changes": d.get("changes"), "before": d.get("before"), "added_services": d.get("added_services"), "editable": bool(d.get("changes"))}
    elif t.kind == "keyword_add":
        out |= {"keyword": d.get("keyword"), "reason": d.get("reason")}
    elif t.kind == "gbp_photo":
        out |= {"category": d.get("category"), "name": d.get("name"), "width": d.get("width"), "height": d.get("height"), "preview": f"/businesses/{b.id}/autopilot/photos/{t.id}"}
    return out


def _results(db: Session, b: Business) -> dict[str, Any]:
    today = localtime.today(b)
    a0, p0 = today - timedelta(days=29), today - timedelta(days=59)

    def total(lo, hi):
        row = db.execute(select(func.coalesce(func.sum(InsightDay.calls), 0), func.coalesce(func.sum(InsightDay.directions), 0), func.coalesce(func.sum(InsightDay.website_clicks), 0),
                                func.coalesce(func.sum(InsightDay.views_search + InsightDay.views_maps), 0)).where(InsightDay.business_id == b.id, InsightDay.day >= lo, InsightDay.day <= hi)).one()
        return {"calls": int(row[0]), "directions": int(row[1]), "website_clicks": int(row[2]), "views": int(row[3])}
    now_, before = total(a0, today), total(p0, a0 - timedelta(days=1))
    since = datetime.now(timezone.utc) - timedelta(days=30)
    by = {"gbp_post": 0, "review_reply": 0, "gbp_photo": 0, "profile_edit": 0, "keyword_add": 0}
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.status == "applied", AgentTask.kind.in_(ap.GATED_KINDS), AgentTask.applied_at >= since)):
        by[t.kind] = by.get(t.kind, 0) + 1
    return {"period_days": 30, "now": now_, "before": before, "sent": by, "has_insights": any(now_.values()) or any(before.values()),
            "reviews": {"total": b.review_count, "rating": float(b.rating) if b.rating else None, "unanswered": db.query(Review).filter(Review.business_id == b.id, *UNANSWERED).count()}}


@router.get("")
def overview(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from ..services import ai
    # Whatever still needs something is read first and on its own, so an old waiting item is never pushed out by the newer history.
    mine = select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind.in_(ap.GATED_KINDS), DECISION)
    rows = [*db.scalars(mine.where(AgentTask.status.in_((*OPEN, "failed", "unknown", "approved"))).order_by(AgentTask.id.desc()).limit(300)),
            *db.scalars(mine.where(AgentTask.status.in_(("applied", "rejected", "handoff"))).order_by(func.coalesce(AgentTask.applied_at, AgentTask.decided_at, AgentTask.created_at).desc()).limit(25))]
    ids = lambda key: {int(x) for t in rows if str(x := (t.detail or {}).get(key)).isdigit()}  # noqa: E731
    loaded = [*db.scalars(select(Post).where(Post.id.in_(ids("post_id")))), *db.scalars(select(Review).where(Review.id.in_(ids("review_id"))))]  # noqa: F841 - read together, so _item finds them in the session
    guard = preflight.Guard(db, b)
    stale = approvals.changed(db, rows)
    items = [_item(db, b, t, guard) | {"changed": t.id in stale} for t in rows]
    order = {"gbp_post": 0, "review_reply": 1, "profile_edit": 2, "gbp_photo": 3, "keyword_add": 4}
    inbox = sorted([i for i in items if i["status"] == "pending"], key=lambda i: (order.get(i["kind"], 9), i["publish_at"] or "9"))
    scheduled = sorted([i for i in items if i["status"] == "scheduled"], key=lambda i: i["publish_at"] or "")
    failed = [i for i in items if i["status"] == "failed"][:20]  # these need a decision: try again, or dismiss
    checking = [i for i in items if i["status"] in ("approved", "unknown")]  # being sent now; or sent without an answer: read again from Google before anything is sent twice
    recent = [i for i in items if i["status"] in ("applied", "rejected", "handoff")]
    nxt = db.scalar(select(Schedule.next_run_at).where(Schedule.business_id == b.id, Schedule.job == "autopilot"))
    st = ap.settings(b)
    ask = review_requests.settings(b)
    rule = ap.RULE if not (st["auto_posts"] or st["auto_replies"]) else "Routine items you allowed are published without asking. Everything else waits for your approval."
    return {"rule": rule, "client_email": b.contact_email, "mail_ready": client_notice.mail_ready(), "auto_blocked": auto_publish.blocked(b), "settings": st, "ai_ready": ai.is_configured(), "linked": ap.linked(b), "timezone": str(localtime.tz_of(b)), "today": localtime.today(b).isoformat(), "inbox": inbox,
            "counts": {"inbox": len(inbox), "low": sum(i["risk"] == "low" for i in inbox), "high": sum(i["risk"] == "high" for i in inbox), "scheduled": len(scheduled), "failed": sum(i["status"] == "failed" for i in items), "ask": (review_requests.todo(db, b) or {}).get("n", 0) if ask["on"] else 0}, "ask": {"on": ask["on"], "days": ask["days"], "pace": review_requests.pace(b)}, "scheduled": scheduled, "failed": failed, "checking": checking, "recent": recent, "lessons": lessons.recent(db, b.id, limit=10), "results": _results(db, b), "next_run": nxt.isoformat() if nxt else None,
            "limits": {"max_posts": 3, "max_photos": 3}}


class SettingsIn(BaseModel):
    enabled: bool | None = None
    posts_per_week: int | None = Field(default=None, ge=0, le=3)
    post_days: list[str] | None = None
    post_time: str | None = Field(default=None, max_length=5)
    replies: bool | None = None
    profile: bool | None = None
    photos_per_week: int | None = Field(default=None, ge=0, le=3)
    photo_days: list[str] | None = None
    photo_time: str | None = Field(default=None, max_length=5)
    keywords: bool | None = None
    post_prices: bool | None = None  # a post about a product says its price, read from the website
    language: str | None = Field(default=None, max_length=30)
    auto_posts: bool | None = None
    auto_replies: bool | None = None
    paused: bool | None = None
    approval_email: bool | None = None  # ask the owner by email when new items wait
    client_notice: bool | None = None
    client_email: str | None = Field(default=None, max_length=255)


@router.put("/settings")
def put_settings(body: SettingsIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if (body.auto_posts or body.auto_replies) and auto_publish.blocked(b):
        raise HTTPException(409, auto_publish.blocked(b))
    if body.client_email is not None:
        email = body.client_email.strip()
        if email and not re.fullmatch(r"[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+", email):
            raise HTTPException(422, "That email address could not be read.")
        b.contact_email = email or None
    if body.client_notice and not b.contact_email:
        raise HTTPException(422, "Add the client's email first.")
    out = ap.save_settings(db, b, body.model_dump(exclude_unset=True), user.name)
    if out["enabled"]:  # make sure the daily job exists and runs soon
        from ..services import schedules
        schedules.ensure_jobs(db, b)
        s = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == "autopilot"))
        if s:
            if s.every == "off":
                s.every = "daily"
            s.next_run_at = datetime.now(timezone.utc)
        read = db.scalar(select(Schedule).where(Schedule.business_id == b.id, Schedule.job == "reviews"))
        if read and read.every == "off" and ap.linked(b):  # the daily read of Google: without it no new review ever arrives to be answered
            read.every, read.next_run_at = "daily", datetime.now(timezone.utc)
    log(db, user.name, "autopilot_settings", b.id, enabled=out["enabled"], auto_posts=out["auto_posts"], auto_replies=out["auto_replies"], paused=out["paused"])
    db.commit()
    return out


class OfferIn(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    percent: int | None = Field(default=None, ge=1, le=90)
    amount: int | None = Field(default=None, ge=1, le=1_000_000)
    starts_on: date
    ends_on: date
    pages: list[str] = Field(default_factory=list, max_length=50)  # the products it is for; empty = all
    code: str = Field(default="", max_length=58)
    terms: str = Field(default="", max_length=300)


def _offers(db: Session, b: Business) -> list[dict[str, Any]]:
    posts: dict[str, list[dict[str, Any]]] = {}
    for t in post_offers.cards(db, b):
        posts.setdefault(t.detail["offer"]["id"], []).append({"id": t.id, "status": t.status, "at": t.detail.get("publish_at")})
    return [{**x, "posts": posts.get(x["id"], [])} for x in post_offers.saved(b)]


@router.get("/offers")
def offers(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return {"offers": _offers(db, b)}


@router.get("/products")
def products(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The products on the business's website, each with its price as the page shows it now."""
    release_connection(db)
    rows = post_products.listed(b)
    found = post_products.prices(b, [x["page"] for x in rows])
    return {"products": [{"name": x["name"], "page": x["page"], "photo": x["photos"][0], "price": (found.get(x["page"]) or {}).get("amount"), "label": (found.get(x["page"]) or {}).get("label"), "typed": bool((found.get(x["page"]) or {}).get("typed"))} for x in rows]}


class PriceIn(BaseModel):
    page: str = Field(max_length=500)
    amount: int = Field(ge=0, le=10_000_000)  # 0 takes it away
    label: Literal["Rent", "Price"] = "Price"


@router.put("/product-price")
def put_price(body: PriceIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The price of a product whose page shows none. A price on the website always comes first."""
    release_connection(db)
    if body.page not in {x["page"] for x in post_products.listed(b)}:
        raise HTTPException(422, "This product is not on the website any more.")
    db.refresh(b)
    st = ap.settings(b)
    rest = {k: v for k, v in st["prices"].items() if k != body.page}
    b.autopilot = {**st, "prices": {**rest, body.page: {"amount": body.amount, "label": body.label}} if body.amount else rest}
    log(db, user.name, "product_price", b.id, page=body.page, amount=body.amount)
    db.commit()
    return {"amount": body.amount or None}


@router.post("/offers", status_code=201)
def add_offer(body: OfferIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Save a festival offer. This approves its posts: they are written from it and go out on their days."""
    if auto_publish.blocked(b):
        raise HTTPException(409, auto_publish.blocked(b))
    if not ap.linked(b):
        raise HTTPException(409, "Connect the Google profile first.")
    release_connection(db)
    known = {x["page"] for x in post_products.listed(b)}
    if not known or not set(body.pages) <= known:
        raise HTTPException(422, "No product with a page of its own was found on the website, so an offer post cannot show a real price." if not known else "One of these products is not on the website any more. Choose again.")
    try:
        post_offers.add(db, b, body.name, body.percent, body.amount, body.starts_on, body.ends_on, body.pages, body.code, body.terms, user.name)
    except ap.AutopilotError as exc:
        raise HTTPException(422, str(exc)) from exc
    post_offers.write_due(db, b)
    return {"offers": _offers(db, b)}


@router.delete("/offers/{offer_id}")
def remove_offer(offer_id: str, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    try:
        sent = post_offers.remove(db, b, offer_id, user.name)
    except ap.AutopilotError as exc:
        raise HTTPException(404, str(exc)) from exc
    return {"offers": _offers(db, b), "sent": sent}


@router.get("/season")
def season_view(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return season.view(db, b)


class SeasonIn(BaseModel):
    month: str = Field(pattern=r"^\d{4}-\d{2}$")
    on: bool


@router.put("/season")
def season_switch(body: SeasonIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Festival posts for one month on or off. Posts already written stay."""
    if not season.applies(b) or body.month not in season.MONTHS:
        raise HTTPException(422, "There is no festival calendar for that month.")
    season.switch(db, b, body.month, body.on, user.name)
    return season.view(db, b)


class GenerateIn(BaseModel):
    what: Literal["posts", "replies", "profile", "keywords", "all"] = "all"


@router.post("/generate")
def generate(body: GenerateIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Prepare drafts now. Only drafts: each one waits for approval."""
    if not _gen_limit.hit(user.id):
        raise HTTPException(429, "Too many requests: each one uses the AI service. Try again in a while.")
    out: dict[str, Any] = {}
    if body.what in ("posts", "all"):
        out["posts"] = ap.plan_posts(db, b)
    if body.what in ("replies", "all"):
        out["replies"] = ap.draft_replies(db, b)
    if body.what in ("keywords", "all"):
        out["keywords"] = ap.plan_keywords(db, b)
    if body.what in ("profile", "all"):
        out["profile"] = ap.propose_profile(db, b, force=body.what == "profile")
    log(db, user.name, "autopilot_generate", b.id, what=body.what)
    db.commit()
    return out


class EditIn(BaseModel):
    text: str | None = Field(default=None, min_length=1, max_length=1500)
    publish_at: str | None = None
    description: str | None = Field(default=None, max_length=750)
    headline: str | None = Field(default=None, max_length=90)  # the heading printed on a post's picture
    price: int | None = Field(default=None, ge=0, le=10_000_000)  # the price a person gives this post; 0 takes it off
    price_label: Literal["Rent", "Price"] = "Price"
    image_url: str | None = Field(default=None, max_length=1000)  # a post's photo: an address, or "" to take the photo off


@router.patch("/items/{task_id}")
def edit_item(task_id: int, body: EditIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    t = _task(db, b, task_id)
    if t.status != "pending":
        raise HTTPException(409, "Only an item that waits for approval can be edited. Unschedule it first.")
    d = dict(t.detail or {})
    try:
        when = ap.parse_when(body.publish_at) if body.publish_at else None
    except ap.AutopilotError as exc:
        raise HTTPException(422, str(exc)) from exc
    if body.text is not None:
        if t.kind == "gbp_post":
            p = db.get(Post, d.get("post_id"))
            if p:
                p.body = body.text
            d["body"] = body.text
        elif t.kind == "review_reply":
            r = db.get(Review, d.get("review_id"))
            if r:
                r.reply_text = body.text
            d["text"] = body.text
        else:
            raise HTTPException(422, "This item has no text to edit.")
    if body.price is not None:
        p = db.get(Post, d.get("post_id")) if t.kind == "gbp_post" else None
        if p is None or p.post_type == "Offer":
            raise HTTPException(422, "Only an ordinary post has one price. The price of an offer comes from the offer.")
        line = post_products.price_line({"amount": body.price, "label": body.price_label, "deposit": False}) if body.price else None
        p.body = d["body"] = post_products.with_price(p.body, line)
        d.pop("price", None)
        if line:
            d["price"] = {"amount": body.price, "label": body.price_label, "deposit": False, "line": line, "page": None, "by": user.name}
    if body.headline is not None:
        p = db.get(Post, d.get("post_id")) if t.kind == "gbp_post" else None
        words = " ".join(body.headline.split())
        if p is None or not words:
            raise HTTPException(422, "Write a heading first." if p else "Only a post has a heading.")
        p.title = words
    if body.image_url is not None:
        if t.kind != "gbp_post":
            raise HTTPException(422, "Only a post can have a photo.")
        url = body.image_url.strip()
        if url and not url.lower().startswith("https://"):
            raise HTTPException(422, "The photo address must start with https://")
        p = db.get(Post, d.get("post_id"))
        if p:
            p.image_url = url or None
    if body.description is not None and t.kind == "profile_edit" and d.get("changes"):
        d["changes"] = {**d["changes"], "description": " ".join(body.description.split())}
    if when:
        d["publish_at"] = when.isoformat()
    t.detail = d
    db.add(t)
    if when and t.kind in ("gbp_post", "gbp_photo"):
        ap._move(db, b, t, when)
    db.flush()
    preflight.require(preflight.Guard(db, b).task(t))  # nothing is saved: the edit names another project
    log(db, user.name, "autopilot_edited", b.id, task_id=t.id)
    db.commit()
    return _item(db, b, t)


@router.post("/items/{task_id}/check-picture")
def check_picture(task_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Look at a waiting post's picture again. One small AI request."""
    t = _task(db, b, task_id)
    if t.kind != "gbp_post" or t.status != "pending" or post_pictures.being_drawn(t):
        raise HTTPException(409, "Only the finished picture of a post that waits for approval is checked.")
    if not _look_limit.hit(user.id):
        raise HTTPException(429, "Too many requests: each one uses the AI service. Try again in a while.")
    p = db.get(Post, (t.detail or {}).get("post_id"))
    if p is None or picture_check.run(db, b, p, t) is None:
        raise HTTPException(502, "The picture could not be read just now. Try again in a minute.")
    return _item(db, b, db.get(AgentTask, t.id))


class ApproveIn(BaseModel):
    publish_at: str | None = None
    now: bool = False
    free: bool = False  # a post or photo: on the next posting day that has none yet


@router.post("/items/{task_id}/approve")
def approve_item(task_id: int, body: ApproveIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    t = _task(db, b, task_id)
    try:
        when = ap.parse_when(body.publish_at) if body.publish_at else None
        ap.approve(db, b, t, user.name, when, body.now, body.free)
    except ap.AutopilotError as exc:
        raise HTTPException(409, str(exc)) from exc
    db.refresh(t)
    return _item(db, b, t)


class MoveIn(BaseModel):
    publish_at: str
    swap: bool = False  # when that day already has one: the two change places


@router.post("/items/{task_id}/move")
def move_item(task_id: int, body: MoveIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Another day for a waiting or approved post or photo."""
    t = _task(db, b, task_id)
    try:
        when = ap.parse_when(body.publish_at)
        if when is None:
            raise ap.AutopilotError("Choose a day and time.")
        other = ap.reschedule(db, b, t, user.name, when, body.swap)
    except ap.AutopilotError as exc:
        db.rollback()
        raise HTTPException(409, str(exc)) from exc
    db.commit()
    return {"item": _item(db, b, t), "swapped": _item(db, b, other) if other else None}


class ManyIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=12)


@router.post("/approve-posts")
def approve_posts(body: ManyIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Approve several posts at once, each for its OWN proposed time (the person chose these exact items)."""
    done, errors = [], []
    for tid in body.ids:
        try:
            t = _task(db, b, tid)
            if t.kind != "gbp_post":
                raise ap.AutopilotError("Only posts can be approved together.")
            level, why = preflight.Guard(db, b).risk(t)
            if level == "high":
                raise ap.AutopilotError(f"Open this one and approve it by itself. {why}")
            ap.approve(db, b, t, user.name)
            done.append(tid)
        except (ap.AutopilotError, HTTPException) as exc:
            db.rollback()  # what was half done for this one is not saved with the next one
            errors.append({"id": tid, "error": exc.detail if isinstance(exc, HTTPException) else str(exc)})
    return {"approved": done, "errors": errors}


class LowRiskIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=40)


@router.post("/approve-low-risk")
def approve_low_risk(body: LowRiskIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Approve these exact items together. Each one's risk is worked out again here: a high-risk item is left for a decision of its own."""
    done, errors = [], []
    for tid in body.ids:
        try:
            t = _task(db, b, tid)
            level, why = preflight.Guard(db, b).risk(t)
            if level == "high":
                raise ap.AutopilotError(f"Open this one and approve it by itself. {why}")
            ap.approve(db, b, t, user.name, free=ap.needs_day(t))
            (errors.append({"id": tid, "error": (t.result or {}).get("error") or "It could not be sent."}) if t.status == "failed" else done.append(tid))
        except (ap.AutopilotError, HTTPException) as exc:
            db.rollback()  # what was half done for this one is not saved with the next one
            errors.append({"id": tid, "error": exc.detail if isinstance(exc, HTTPException) else str(exc)})
    return {"approved": done, "errors": errors}


class RejectIn(BaseModel):
    note: str | None = Field(default=None, max_length=500)


@router.post("/items/{task_id}/reject")
def reject_item(task_id: int, body: RejectIn | None = None, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    t = _task(db, b, task_id)
    if t.status not in (*OPEN, "failed"):
        raise HTTPException(409, ap.decided(t))
    d = dict(t.detail or {})
    if t.kind == "gbp_post":
        p = db.get(Post, d.get("post_id"))
        if p and p.status != "published":
            p.status, p.approved_at, p.approved_by = "draft", None, None
    t.status, t.result = "pending", None  # decide() works on a pending item; a result would mark this as closed by the system
    agent.decide(db, t, False, user.name)
    if body and body.note:
        lessons.keep(t, body.note)
        db.commit()
    return _item(db, b, t)


@router.post("/items/{task_id}/unschedule")
def unschedule(task_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Take an approved item, or one that could not be sent, back to 'waits for approval', where it can be changed: nothing is sent."""
    t = _task(db, b, task_id)
    if t.status not in ("scheduled", "failed"):
        raise HTTPException(409, "Only an approved item that is not sent yet can be taken back.")
    d = {k: v for k, v in (t.detail or {}).items() if k not in ("approved_by", "approved_at", "auto", "tries", "retry_at")}
    p = db.get(Post, d["post_id"]) if t.kind == "gbp_post" and d.get("post_id") else None
    r = db.get(Review, d["review_id"]) if t.kind == "review_reply" and d.get("review_id") else None
    if (p is not None and p.status == "published") or (r is not None and r.reply_status == "posted"):
        raise HTTPException(409, "This is already on Google.")
    if t.kind == "gbp_post" and p is None:
        raise HTTPException(409, "The post was deleted, so there is nothing to change.")
    t.detail, t.status, t.decided_by, t.decided_at, t.result = d, "pending", None, None, {}
    if r is not None:
        r.reply_status = "draft"
    if p:
        p.status, p.approved_at, p.approved_by, p.scheduled_for = "draft", None, None, None
    log(db, user.name, "autopilot_unscheduled", b.id, task_id=t.id)
    db.commit()
    return _item(db, b, t)


@router.post("/items/{task_id}/retry")
def retry(task_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Send an approved item that failed once more (it keeps its approval; without the approval record it must be approved again)."""
    t = _task(db, b, task_id)
    d = t.detail or {}
    if t.status != "failed" or not d.get("approved_by") or t.kind not in ("gbp_post", "gbp_photo", "review_reply"):
        raise HTTPException(409, "Only an approved item that failed can be retried; approve it again otherwise.")
    if t.kind == "review_reply":
        r = db.get(Review, d.get("review_id"))
        if r is None or r.reply_status == "posted":
            raise HTTPException(409, "This review has a reply already, or is no longer there.")
        t.status, t.result = "approved", {}
        db.commit()
        agent.apply(db, t, user.name)
        db.refresh(t)
        return _item(db, b, t)
    p = db.get(Post, d.get("post_id")) if t.kind == "gbp_post" else None
    if p is not None and p.status == "published":
        raise HTTPException(409, "This post is already live, so it is not sent again.")
    t.status, t.result = "scheduled", {}
    t.detail = {**{k: v for k, v in d.items() if k not in ("tries", "retry_at")}, "publish_at": datetime.now(timezone.utc).isoformat()}
    db.commit()
    ap.publish_due(db)
    db.refresh(t)
    return _item(db, b, t)


class PhotoFile(BaseModel):
    name: str = Field(max_length=120)
    data: str = Field(max_length=40_000_000)
    category: str = "ADDITIONAL"


class PhotosIn(BaseModel):
    files: list[PhotoFile] = Field(min_length=1, max_length=6)


@router.post("/photos", status_code=201)
def add_photos(body: PhotosIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not _photo_limit.hit(user.id):
        raise HTTPException(429, "Too many uploads: try again in a while.")
    try:
        out = ap.add_photos(db, b, [f.model_dump() for f in body.files])
    except ap.AutopilotError as exc:
        raise HTTPException(409, str(exc)) from exc
    log(db, user.name, "autopilot_photos_queued", b.id, count=len(out["added"]))
    db.commit()
    return out


@router.get("/approvals")
def approval_history(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Who approved what, newest first."""
    from ..services import approvals
    return approvals.history(db, b)


@router.get("/photos/{task_id}")
def photo(task_id: int, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    t = _task(db, b, task_id)
    path = ap.photo_path((t.detail or {}).get("file")) if t.kind == "gbp_photo" else None
    if path is None:
        raise HTTPException(404, "Photo not found")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff"})
