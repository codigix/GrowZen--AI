"""Autopilot: the software prepares the work on a schedule, a person approves it, and only then does anything reach Google.

What it prepares (all from the real profile, never invented):
  - Google posts for the coming week, at the days and time chosen in the settings
  - a reply to every review that waits
  - a monthly rewrite of the profile description and services
  - a photo schedule for the photos the owner uploads
THE RULE: nothing is posted, replied, uploaded or changed on Google without an explicit approval of that exact item. An approved post or photo goes out at the time it was approved for
(or at once, if "publish now" was chosen). The code enforces it in three places: these kinds always need approval (agent.ALWAYS_ASK), the autopilot-off switch only stops preparing,
and the publisher refuses any item without an approval record.
"""
import hashlib
import io
import re
import logging
from datetime import date, datetime, time as dtime, timedelta, timezone
from typing import Any, Callable

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..models import AgentTask, Business, Post, Review
from . import agent, ai, gbp, localtime
from .activity import log

logger = logging.getLogger("seo.autopilot")

GATED_KINDS = ("gbp_post", "review_reply", "profile_edit", "gbp_photo", "keyword_add")
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
GAP = re.compile(r"\[[^\]]{2,}\]|\{[^}]{2,}\}|lorem ipsum", re.I)  # a place left to fill in
DEFAULTS = {"enabled": False, "posts_per_week": 2, "post_days": ["mon", "wed", "fri"], "post_time": "10:00", "replies": True, "profile": True, "photos_per_week": 2,
            "photo_days": ["tue", "sat"], "photo_time": "12:00", "keywords": True, "language": "English",
            "auto_posts": False, "auto_replies": False, "auto_by": "", "auto_since": "", "paused": False, "approval_email": True, "client_notice": False, "client_notice_after": 0, "client_notice_sent_at": "", "photo_link": 0, "post_prices": True, "offers": [], "prices": {}, "season_months": ["2027-01"]}  # publishing without asking: services/auto_publish.py. photo_link: services/photo_requests.py
AHEAD = 31  # days ahead the posts are written for: the whole month is on the calendar with its words and pictures
MAX_PENDING_POSTS = 14  # a month at three a week
MAX_PENDING_PHOTOS = 12
MIN_PHOTO = 250  # pixels on the short side: Google refuses smaller photos
RULE = "Nothing is posted, replied, uploaded or changed on Google until you approve that exact item."


class AutopilotError(Exception):
    pass


# ------------------------------------------------------------------------------------------------------------------- settings
def settings(b: Business) -> dict[str, Any]:
    out = dict(DEFAULTS)
    out.update({k: v for k, v in (b.autopilot or {}).items() if k in DEFAULTS})
    return out


def _hhmm(v: Any, default: str) -> str:
    try:
        h, m = str(v).split(":")
        return f"{int(h):02d}:{int(m):02d}" if 0 <= int(h) < 24 and 0 <= int(m) < 60 else default
    except (ValueError, TypeError):
        return default


def save_settings(db: Session, b: Business, body: dict[str, Any], actor: str = "owner") -> dict[str, Any]:
    cur = settings(b)
    was_auto = cur["auto_posts"] or cur["auto_replies"]
    for k in ("auto_posts", "auto_replies"):
        if body.get(k) is not None:
            cur[k] = bool(body[k])
    if (cur["auto_posts"] or cur["auto_replies"]) and not was_auto:  # who allowed it, and from when: only newer reviews qualify
        cur["auto_by"], cur["auto_since"] = actor, datetime.now(timezone.utc).isoformat()
    if body.get("client_notice") is not None:
        if body["client_notice"] and not cur["client_notice"]:  # nothing from before the switch is sent
            from . import client_notice
            cur["client_notice_after"] = client_notice.newest(db)
        cur["client_notice"] = bool(body["client_notice"])
    if "enabled" in body and body["enabled"] is not None:
        cur["enabled"] = bool(body["enabled"])
    if body.get("approval_email") is not None:
        cur["approval_email"] = bool(body["approval_email"])
    if body.get("paused") is not None:
        if cur["paused"] and not body["paused"]:
            hold_overdue(db, b)  # before the pause is lifted: what is late must not all go out at once
        cur["paused"] = bool(body["paused"])
    for k in ("replies", "profile", "keywords", "post_prices"):
        if body.get(k) is not None:
            cur[k] = bool(body[k])
    for k, hi in (("posts_per_week", 3), ("photos_per_week", 3)):  # three a week: more looks like spam to Google and to customers
        if body.get(k) is not None:
            cur[k] = max(0, min(hi, int(body[k])))
    for k in ("post_days", "photo_days"):
        if body.get(k) is not None:
            days = [d for d in DAYS if d in {str(x).lower()[:3] for x in body[k]}]
            cur[k] = days
    for k in ("post_time", "photo_time"):
        if body.get(k) is not None:
            cur[k] = _hhmm(body[k], cur[k])
    if body.get("language"):
        cur["language"] = str(body["language"]).strip()[:30] or "English"
    b.autopilot = cur
    db.add(b)
    db.flush()
    return cur


def hold_overdue(db: Session, b: Business) -> int:
    """A scheduled post or photo whose time passed during a pause goes back to waiting for a person."""
    now = datetime.now(timezone.utc)
    n = 0
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.status == "scheduled", AgentTask.kind.in_(("gbp_post", "gbp_photo")))):
        d = dict(t.detail or {})
        due = parse_when(d.get("publish_at"))
        if due is None or due > now:
            continue
        for k in ("approved_by", "approved_at", "retry_at", "auto"):
            d.pop(k, None)
        d["held"] = True  # a person decides about it now
        t.detail, t.status, t.decided_by, t.decided_at = d, "pending", None, None
        p = db.get(Post, d.get("post_id")) if t.kind == "gbp_post" else None
        if p is not None and p.status != "published":
            p.status, p.approved_at, p.approved_by, p.scheduled_for = "draft", None, None, None
        n += 1
    return n


def linked(b: Business) -> bool:
    return bool(b.connection_id and b.gbp_account and b.gbp_location)


def enforce(db: Session) -> int:
    """Make the rule true for what already exists: every pending item of a gated kind needs approval (older defaults let 4-5 star replies and posts go out by themselves)."""
    n = db.execute(update(AgentTask).where(AgentTask.status == "pending", AgentTask.kind.in_(GATED_KINDS), AgentTask.requires_approval.is_(False)).values(requires_approval=True)).rowcount or 0
    try:
        from .playbook import get_playbook
        pb = get_playbook(db)
        rules = dict(pb.approval_rules or {})
        if any(rules.get(k) is False for k in ("gbp_post", "review_reply_high", "review_reply_low")):
            rules.update(gbp_post=True, review_reply_high=True, review_reply_low=True, profile_edit=True)
            pb.approval_rules = rules
            db.add(pb)
    except Exception:  # noqa: BLE001
        db.rollback()
    db.commit()
    return n


# ------------------------------------------------------------------------------------------------------------------- time
def slot_utc(b: Business, day: date, hhmm: str) -> datetime:
    h, m = (int(x) for x in hhmm.split(":"))
    return datetime.combine(day, dtime(h, m), tzinfo=localtime.tz_of(b)).astimezone(timezone.utc)


def _aware(d: datetime | None) -> datetime | None:
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


def _iso(d: datetime | None) -> str | None:
    d = _aware(d)
    return d.isoformat() if d else None


def parse_when(v: Any) -> datetime | None:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError as exc:
        raise AutopilotError("That date and time could not be read.") from exc
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _free_slots(b: Business, days: list[str], hhmm: str, count: int, taken: set[str], start: date | None = None, horizon: int = 14,
                per_week: int | None = None, weeks: dict[tuple[int, int], int] | None = None) -> list[datetime]:
    """The next `count` times on the chosen weekdays (in the business's own time) that are still in the future, on days that have none yet
    (`taken`: the times in use; a day counts as used at whatever hour a person moved its item to).
    With `per_week`, a calendar week that already has that many (`weeks`, see _by_week) gets no more."""
    used = dict(weeks or {})
    now = datetime.now(timezone.utc)
    day = start or localtime.today(b)
    busy = {at.astimezone(localtime.tz_of(b)).date() for x in taken if (at := parse_when(x))}
    out: list[datetime] = []
    for i in range(horizon):
        d = day + timedelta(days=i)
        if DAYS[d.weekday()] not in days:
            continue
        s = slot_utc(b, d, hhmm)
        if s <= now + timedelta(minutes=30) or d in busy:
            continue
        week = d.isocalendar()[:2]
        if per_week is not None and used.get(week, 0) >= per_week:
            continue
        used[week] = used.get(week, 0) + 1
        out.append(s)
        if len(out) >= count:
            break
    return out


def _by_week(db: Session, b: Business, kind: str) -> dict[tuple[int, int], int]:
    """How many items of this kind each calendar week has: waiting, planned or sent."""
    out: dict[tuple[int, int], int] = {}
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == kind, AgentTask.status.in_(("pending", "scheduled", "approved", "unknown", "applied")))):
        at = parse_when((t.detail or {}).get("publish_at")) or _aware(t.applied_at)
        if at:
            week = at.astimezone(localtime.tz_of(b)).date().isocalendar()[:2]
            out[week] = out.get(week, 0) + 1
    return out


# ------------------------------------------------------------------------------------------------------------------- preparing posts
def _topics(db: Session, b: Business, recent: list[str]) -> list[str]:
    """What the next posts can be about: the services first, then the main keywords; topics not used in the last posts come first."""
    from . import growth_content as gc
    names = [str(s.get("name")).strip() for s in (b.services or []) if isinstance(s, dict) and s.get("name")]
    pool = [t for t in dict.fromkeys(gc._main_keywords(b, gc.tracked(db, b), 6) + names) if t]  # the searches the owner tracks come first: the posts work on them
    used = " ".join(recent).lower()
    fresh = [t for t in pool if t.lower() not in used]
    return (fresh or pool)[:8]


def _count_pending(db: Session, b: Business, kind: str) -> int:
    return db.query(AgentTask).filter(AgentTask.business_id == b.id, AgentTask.kind == kind, AgentTask.status == "pending", AgentTask.detail["source"].as_string() == "autopilot").count()


STALE_AFTER = timedelta(days=60)  # a post is written up to a month before its day, and then has a month to be approved
OTHER_SERVER = timedelta(hours=24)  # how long a due photo whose file is not here is left for the server that has it


def next_day(db: Session, b: Business, t: AgentTask) -> datetime | None:
    """The next free day for a waiting post or photo whose own day has passed (its old day no longer counts)."""
    st = settings(b)
    post = t.kind == "gbp_post"
    days, at, per = (st["post_days"] or ["mon", "wed", "fri"], st["post_time"], st["posts_per_week"]) if post else (st["photo_days"] or ["tue", "sat"], st["photo_time"], st["photos_per_week"])
    weeks = _by_week(db, b, t.kind)
    if old := parse_when((t.detail or {}).get("publish_at")):
        week = old.astimezone(localtime.tz_of(b)).date().isocalendar()[:2]
        weeks[week] = weeks.get(week, 1) - 1
    taken = {(x.detail or {}).get("publish_at") for x in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == t.kind, AgentTask.status.in_(("pending", "scheduled")), AgentTask.id != t.id))}
    return next(iter(_free_slots(b, days, at, 1, taken, horizon=120, per_week=max(1, int(per or 0)), weeks=weeks)), None)


def _move(db: Session, b: Business, t: AgentTask, slot: datetime) -> None:
    t.detail = {**(t.detail or {}), "publish_at": slot.astimezone(timezone.utc).isoformat()}
    if t.kind == "gbp_post":
        t.title = re.sub(r"^Post for \w{3} \d\d \w{3}:", f"Post for {slot.astimezone(localtime.tz_of(b)):%a %d %b}:", t.title or "")
        p = db.get(Post, t.detail.get("post_id"))
        if p is not None and p.status != "published":
            p.scheduled_for = slot
    db.flush()


def tidy_waiting(db: Session, b: Business) -> None:
    """Drafts nobody decided in time: a post or photo whose day has passed gets the next free day, so what was written (and its picture) is not lost and no other is paid for in its place.
    A post is closed instead when it is over two months old, or its offer or event has ended; the post itself stays in the drafts."""
    from . import season
    now = datetime.now(timezone.utc)
    waiting = [t for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind.in_(("gbp_post", "gbp_photo")), AgentTask.status.in_(("pending", "scheduled"))))]
    for t in sorted(waiting, key=lambda x: str((x.detail or {}).get("publish_at") or "")):
        d = t.detail or {}
        due = parse_when(d.get("publish_at"))
        if t.status != "pending" or d.get("source") != "autopilot" or due is None or due > now:
            continue
        p = db.get(Post, d.get("post_id")) if t.kind == "gbp_post" else None
        slot = next_day(db, b, t)
        ended = slot is not None and ((p is not None and p.ends_on is not None and slot.astimezone(localtime.tz_of(b)).date() > p.ends_on) or season.over(d, slot.astimezone(localtime.tz_of(b)).date()))
        if t.kind == "gbp_post" and (ended or now - (_aware(t.created_at) or now) > STALE_AFTER):
            t.status, t.result = "rejected", {"note": "It ended before it was approved, so it was set aside. The post is still in your drafts." if ended else "It waited over two months without approval, so it was set aside. The post is still in your drafts."}
            if p is not None and p.status != "published":
                p.scheduled_for = None
        elif slot:
            _move(db, b, t, slot)
    db.commit()


def plan_posts(db: Session, b: Business, say: Callable[..., None] = lambda *a: None) -> dict[str, Any]:
    """Draft one week's worth of posts for the next free days of the coming month (one per chosen weekday, at most posts_per_week a week). Drafts only: each waits for approval."""
    tidy_waiting(db, b)
    st = settings(b)
    if not st["posts_per_week"] or not st["post_days"]:
        return {"made": 0, "note": "Posts are switched off in the settings."}
    if not ai.is_configured():
        return {"made": 0, "note": "AI is not set up on this server, so no post can be written."}
    taken = {t.detail.get("publish_at") for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status.in_(("pending", "scheduled")))) if (t.detail or {}).get("publish_at")}
    waiting = _count_pending(db, b, "gbp_post")
    want = min(int(st["posts_per_week"]), MAX_PENDING_POSTS - waiting)
    if want <= 0:
        return {"made": 0, "note": f"{waiting} posts already wait for your approval: approve or reject them first."}
    slots = _free_slots(b, st["post_days"], st["post_time"], want, taken, horizon=AHEAD, per_week=int(st["posts_per_week"]), weeks=_by_week(db, b, "gbp_post"))
    if not slots:
        return {"made": 0, "note": f"The coming month already has its {st['posts_per_week']} a week."}
    posts = list(db.scalars(select(Post).where(Post.business_id == b.id).order_by(Post.created_at.desc(), Post.id.desc()).limit(MAX_PENDING_POSTS + 6)))
    from . import gmb_strategy, lessons, post_plan, season
    about = {str((d or {}).get("post_id")): (d or {}).get("topic") or "" for (d,) in db.execute(select(AgentTask.detail).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post"))}
    recent = [f"{about.get(str(p.id), '')} {p.title or ''} {p.body[:80]}" for p in posts]  # the newest first
    headings = list(dict.fromkeys(p.title.strip() for p in posts if p.title))
    turn = db.scalar(select(func.count(Post.id)).where(Post.business_id == b.id)) or 0
    briefs = post_plan.briefs(db, b, len(slots), recent, _topics(db, b, recent), turn=turn, areas=gmb_strategy.post_areas(db, b, len(slots), turn))  # each works on one search and one area
    if not briefs:
        return {"made": 0, "note": "Add services or keywords to the project first, so the posts have something real to talk about."}
    special = season.plan(db, b, _free_slots(b, st["post_days"], st["post_time"], 99, taken, horizon=AHEAD + season.LOOK, per_week=int(st["posts_per_week"]), weeks=_by_week(db, b, "gbp_post")))
    briefs = [{**x, "angle": special[s]["theme"], "occasion": special[s]} if s in special else x for x, s in zip(briefs, slots)]
    from . import post_products
    say("Reading the products on your website")
    products = post_products.offered(db, b)
    say("Writing " + ("a post" if len(briefs) == 1 else f"{len(briefs)} posts"))
    try:
        out = ai.complete_json(f"You write Google Business Profile posts.\n{ai.RULES}\nUse only facts in the business profile. Never invent prices, offers, discounts, awards, statistics, reviews or events. No phone numbers or links in the text. "
                               "Each post is helpful, specific and different from the others, 40 to 120 words, with one clear call to action. Start with what the reader gets. No hashtags, and never \"best\", \"No. 1\", \"leading\" or \"guaranteed\". Do not use the words offer, free, price, deal or sale: say \"provide\" or \"have\". Write place names with capital letters. "
                               "The post goes out as you write it: never leave a gap or a note in brackets such as [add timings]. When a fact is not given, write about something else. "
                               + post_products.HEADING,
                               f"Business profile:\n{ai.profile_text(b)}\n\nWrite {len(briefs)} different Update posts in {st['language']}, one for each line, in this order:\n{post_plan.lines(briefs)}{post_products.lines(products)}{lessons.for_prompt(db, b.id, 'gbp_post')}"
                               + ("\n\nHeadings already used. Write other ones, and say something the posts under these did not:\n" + "\n".join(f"- {h}" for h in headings) if headings else "")
                               + '\nReturn JSON {"posts": [{"topic": "", "title": "", "other_title": "a second heading in quite different words", "body": "", "cta_type": "BOOK"|"LEARN_MORE"|"CALL", "product": 0}]}', max_tokens=2400)
    except Exception as exc:  # noqa: BLE001
        return {"made": 0, "note": f"The AI service did not answer ({type(exc).__name__}). It will try again at the next run."}
    from .preflight import Guard
    guard, refused = Guard(db, b), None
    made = 0
    drafted: list[Post] = []
    cards: dict[int, AgentTask] = {}
    existing = {p.body[:60].lower() for p in posts}
    prices = post_products.prices(b, [x["page"] for x in (post_products.take(products, i.get("product")) for i in (out.get("posts") if isinstance(out, dict) else None) or []) if x]) if st["post_prices"] else {}
    told: set[str] = set()  # one post for each product
    used = {h.lower() for h in headings}
    for slot, brief, item in zip(slots, briefs, (out.get("posts") if isinstance(out, dict) else None) or []):
        item = {**item, "title": post_plan.settle(item.get("title"), b.name), "other_title": post_plan.settle(item.get("other_title"), b.name)}
        body = post_plan.settle(" ".join(str(item.get("body") or "").split())[:1500], b.name)
        if len(body) < 40 or body[:60].lower() in existing or GAP.search(body):  # a template placeholder in the text means the model had no facts: never offer it
            continue
        if why := guard.foreign(str(item.get("title") or ""), body):  # never queued
            refused = why
            log(db, "assistant", "draft_blocked", b.id, kind="gbp_post", why=why)
            continue
        area, occasion = brief["area"], brief.get("occasion")
        if why := season.misses(occasion, str(item.get("title") or ""), body):
            refused = why
            continue
        if post_plan.claims_place(f"{item.get('title') or ''} {body}", area):
            refused = f"The text said the business has a place in {area['name']}, where it only has customers."
            log(db, "assistant", "draft_blocked", b.id, kind="gbp_post", why=refused)
            continue
        tags = post_plan.hashtags(b, brief["topic"])
        body = post_plan.with_hashtags(body, tags)
        cta = item.get("cta_type") if item.get("cta_type") in ("BOOK", "LEARN_MORE", "CALL") else "LEARN_MORE"
        product = post_products.take(products, item.get("product"))
        if product and product["page"] in told:
            product = None
        # A heading another post of these weeks has is not printed on a second picture: the writer's other one, else the product's own name.
        title = next((x for x in (" ".join(str(x or "").split())[:90] for x in (item.get("title"), item.get("other_title"), " ".join(product["name"].split()[:6]) if product and not occasion else "")) if x and season.names(occasion, x) and x.lower() not in used and not guard.foreign(x, "") and not post_plan.claims_place(x, area)),
                     str(item.get("title") or "").strip()[:90])
        used.add(title.lower())
        price = None
        if product:
            told.add(product["page"])
            if st["post_prices"] and (price := prices.get(product["page"])):
                price = {**price, "line": post_products.price_line(price), "page": product["page"]}
                body = post_products.with_price(body, price["line"])
        p = Post(business_id=b.id, post_type="Update", title=title or None, body=body, cta_type=cta, cta_url=post_products.button(b, b.booking_url or b.website, product), scheduled_for=slot, status="draft", ai_generated=True)
        db.add(p)
        db.flush()
        local = slot.astimezone(localtime.tz_of(b))
        t = AgentTask(business_id=b.id, agent="gbp", kind="gbp_post", title=f"Post for {local:%a %d %b}: {(p.title or body)[:60]}", impact="Medium", requires_approval=True,
                      detail={"post_id": p.id, "body": body, "publish_at": slot.isoformat(), "topic": brief["topic"], "keyword": brief["keyword"], "hashtags": tags, "source": "autopilot", **({"season": season.mark(occasion)} if occasion else {}), **({"product": product} if product else {}), **({"price": price} if price else {}), **({"area": area["name"], "area_home": area["home"]} if area else {})})
        db.add(t)
        drafted.append(p)
        cards[p.id] = t
        existing.add(body[:60].lower())
        made += 1
    from . import post_pictures
    if post_pictures.available():
        for i, t in enumerate(cards.values()):
            post_pictures.hold(t, minutes=4 + 2 * i)
    db.commit()
    if drafted:
        say("Drawing the picture" if len(drafted) == 1 else f"Drawing {len(drafted)} pictures")
    post_pictures.attach(db, b, drafted, cards)
    return {"made": made, "note": None if made else refused or "The AI answer had no usable post."}


def plan_month(db: Session, b: Business, say: Callable[..., None] = lambda *a: None) -> dict[str, Any]:
    """Fill the coming month, a week's worth at a time: each part is written knowing the ones before it. Stops when the month is full, or at the first part that brings nothing (tried again at the next round)."""
    made, out = 0, {"made": 0, "note": None}
    for _ in range(AHEAD // 7 + 2):
        out = plan_posts(db, b, say)
        if not out["made"]:
            break
        made += out["made"]
    return {"made": made, "note": None if made else out["note"]}


def draft_replies(db: Session, b: Business) -> dict[str, Any]:
    st = settings(b)
    if not st["replies"]:
        return {"made": 0, "note": "Review replies are switched off in the settings."}
    if not ai.is_configured():
        return {"made": 0, "note": "AI is not set up on this server, so no reply can be written."}
    n = agent.draft_review_replies(db, b, st["language"])
    return {"made": n, "note": None}


# ------------------------------------------------------------------------------------------------------------------- keyword suggestions
def plan_keywords(db: Session, b: Business) -> dict[str, Any]:
    """Suggest up to 5 searches to track: the ones the website itself is about, and the ones competitors win that match what this business sells. Each waits for approval (approve = track it)."""
    if not settings(b)["keywords"]:
        return {"made": 0, "note": "Keyword suggestions are switched off in the settings."}
    from . import growth_content as gc
    from . import growth_metrics
    from ..models import Keyword
    waiting = _count_pending(db, b, "keyword_add")
    if waiting >= 5:
        return {"made": 0, "note": f"{waiting} keyword suggestions already wait for you."}
    rows = gc.tracked(db, b)
    have = {k.keyword for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id))}
    asked = {(t.detail or {}).get("keyword") for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "keyword_add"))}  # a rejected suggestion is not offered again
    try:
        report = growth_metrics._latest_xray(db, b)[0]
    except Exception:  # noqa: BLE001
        report = None
    found: list[tuple[str, str]] = [(k, "Your website is about this, but none of your tracked keywords uses these words.") for k in gc.site_phrases(b, report, gc._crawl(db, b), rows)]
    try:
        found += [(g["keyword"], g["reason"]) for g in gc._gap_ideas(db, b, have)]
    except Exception:  # noqa: BLE001 - competitor research may not exist yet
        pass
    made = 0
    for kw, why in found:
        kw = " ".join(kw.lower().split())
        if not kw or kw in have or kw in asked or made >= 5 - waiting:
            continue
        db.add(AgentTask(business_id=b.id, agent="seo", kind="keyword_add", title=f"Track “{kw}”", impact="Low", requires_approval=True, detail={"source": "autopilot", "keyword": kw, "reason": why}))
        asked.add(kw)
        made += 1
    db.commit()
    return {"made": made, "note": None if made else "No new keyword suggestions right now."}


def apply_keyword(db: Session, b: Business, task: AgentTask) -> dict[str, Any]:
    from ..models import Keyword
    from .providers.base import intent_of
    kw = " ".join(str((task.detail or {}).get("keyword") or "").lower().split())
    if not kw:
        raise AutopilotError("There is no keyword to track.")
    row = db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == kw))
    if row is None:
        db.add(Keyword(business_id=b.id, keyword=kw, tracked=True, intent=intent_of(kw)))
    else:
        row.tracked = True
    return {"tracked": kw}


# ------------------------------------------------------------------------------------------------------------------- the profile rewrite
def profile_state(b: Business) -> dict[str, Any]:
    return {"description": b.description or "", "services": [s for s in (b.services or []) if isinstance(s, dict)]}


def propose_profile(db: Session, b: Business, force: bool = False) -> dict[str, Any]:
    """One rewrite of the description and services at a time, at most once every 28 days unless asked for, and only of what is weak. It only adds services: nothing the owner wrote is removed."""
    if not settings(b)["profile"] and not force:
        return {"made": 0, "note": "The profile rewrite is switched off in the settings."}
    if not ai.is_configured():
        return {"made": 0, "note": "AI is not set up on this server, so no rewrite can be written."}
    open_one = db.scalar(select(AgentTask.id).where(AgentTask.business_id == b.id, AgentTask.kind == "profile_edit", AgentTask.status == "pending", AgentTask.detail["source"].as_string() == "autopilot"))
    if open_one:
        return {"made": 0, "note": "A profile rewrite already waits for your approval."}
    last = db.scalar(select(AgentTask.created_at).where(AgentTask.business_id == b.id, AgentTask.kind == "profile_edit", AgentTask.detail["source"].as_string() == "autopilot").order_by(AgentTask.created_at.desc()).limit(1))
    if last and not force and datetime.now(timezone.utc) - _aware(last) < timedelta(days=28):
        return {"made": 0, "note": "The last rewrite was made less than 28 days ago."}
    from . import gmb_strategy, growth_content as gc, lessons, post_plan
    weak_text, few_services = (True, True) if force else gmb_strategy.profile_gaps(db, b)
    if not (weak_text or few_services):
        return {"made": 0, "note": "The description says what you do and where, and the services are listed. Nothing to rewrite."}
    kws = gc._main_keywords(b, gc.tracked(db, b), 4)
    try:
        out = ai.complete_json(f"You improve a Google Business Profile.\n{ai.RULES}\nUse only facts in the existing profile. Never invent services, prices, awards, years or claims. No links, phone numbers or promotions in the description. "
                               "Never put keywords in the business name. Use a keyword only if it truly describes what the business sells.",
                               f"Business profile:\n{ai.profile_text(b)}\n\nKeywords (may contain mistakes): {', '.join(kws)}\n{gmb_strategy.for_profile(db, b)}\n\nWrite a clear description of 600 to 740 characters and suggest up to 5 services the profile shows the business really offers (name under 80 characters, description under 200).{lessons.for_prompt(db, b.id, 'profile_edit')}\n"
                               'Return JSON {"description": "", "services": [{"name": "", "description": ""}]}', max_tokens=1400)
    except Exception as exc:  # noqa: BLE001
        return {"made": 0, "note": f"The AI service did not answer ({type(exc).__name__})."}
    desc = " ".join(str(out.get("description") or "").split())[:750] if isinstance(out, dict) else ""
    have = {str(s.get("name")).strip().lower() for s in (b.services or []) if isinstance(s, dict)}
    add = [{"name": " ".join(str(s.get("name")).split())[:80], "description": " ".join(str(s.get("description") or "").split())[:200]} for s in (out.get("services") or []) if isinstance(s, dict) and s.get("name")] if isinstance(out, dict) else []
    add = [s for s in add if s["name"].lower() not in have][:5] if few_services else []
    desc = desc if weak_text else ""
    if len(desc) < 200 and not add:
        return {"made": 0, "note": "The AI answer had no usable rewrite."}
    after_services = [s for s in (b.services or []) if isinstance(s, dict)] + add
    changes: dict[str, Any] = {}
    if len(desc) >= 200 and desc != (b.description or ""):
        changes["description"] = desc
    if add:
        changes["services"] = after_services
    if not changes:
        return {"made": 0, "note": "Nothing to improve right now."}
    from .preflight import Guard
    untrue = next((a["name"] for a in gmb_strategy.saved(db, b) if post_plan.claims_place(changes.get("description"), a)), None)
    if why := (f"The text said the business has a place in {untrue}, where it only has customers." if untrue else None) or Guard(db, b).fields({**changes, **({"services": add} if add else {})}):
        log(db, "assistant", "draft_blocked", b.id, kind="profile_edit", why=why)
        db.commit()
        return {"made": 0, "note": why}
    db.add(AgentTask(business_id=b.id, agent="gbp", kind="profile_edit", title="Profile rewrite: " + ("description" if "description" in changes else "") + (" and " if len(changes) > 1 else "") + (f"{len(add)} new service{'s' if len(add) != 1 else ''}" if add else ""),
                     impact="High", requires_approval=True, detail={"source": "autopilot", "changes": changes, "before": profile_state(b), "added_services": add}))
    db.commit()
    return {"made": 1, "note": None}


def current_changes(b: Business, d: dict[str, Any]) -> tuple[dict[str, Any], str | None]:
    """An approved rewrite against the profile as it is now, which may have changed since it was written: new services are added to today's list,
    and a description somebody has changed since is not replaced (the second value says why)."""
    changes = {k: v for k, v in (d.get("changes") or {}).items() if k in ("description", "services")}
    before, now = d.get("before") or {}, profile_state(b)
    name = lambda s: str(s.get("name") or "").strip().lower()  # noqa: E731
    if "services" in changes and "services" in before:
        old, have = {name(s) for s in before["services"]}, {name(s) for s in now["services"]}
        changes["services"] = now["services"] + [s for s in changes["services"] or [] if isinstance(s, dict) and name(s) not in old | have]
    if "description" in changes and "description" in before and (before["description"] or "").strip() != now["description"].strip():
        return changes, "The description was changed after this rewrite was written, so it was not replaced. Compare the two and approve again if you still want it."
    return changes, None


def apply_profile(db: Session, b: Business, changes: dict[str, Any]) -> list[str]:
    """Write an approved rewrite: to Google first when the profile is linked (if Google refuses, nothing is saved), then here. Returns the fields pushed to Google."""
    allowed = {k: v for k, v in changes.items() if k in ("description", "services")}
    if not allowed:
        raise AutopilotError("There is nothing to apply.")
    pushed: list[str] = []
    patch = gbp.fields_to_location(allowed, b)
    if linked(b):
        if "services" in allowed:
            now = gbp.GbpClient(b.connection).location(b.gbp_location)
            primary = ((now.get("categories") or {}).get("primaryCategory") or {}).get("name")
            if primary:
                patch |= gbp.service_items_body(allowed["services"] or [], primary, now.get("serviceItems"))
        if patch:
            gbp.GbpClient(b.connection).update_location(b.gbp_location, patch)
            pushed = sorted(patch)
            from . import google_changes
            google_changes.record(b, pushed, sent=patch)  # a sync leaves it alone while Google reviews it, and the owner is told the outcome
    for k, v in allowed.items():
        setattr(b, k, v)
    db.add(b)
    return pushed


# ------------------------------------------------------------------------------------------------------------------- photos
def _jpeg(data_url: str, name: str | None) -> tuple[bytes, dict[str, Any]]:
    from PIL import Image
    from . import featured_images as fi
    raw = fi.decode_upload(data_url)
    webp, info = fi.convert(raw, name)  # validates the type, size and pixels, and strips everything but the picture
    img = Image.open(io.BytesIO(webp))
    if img.mode in ("RGBA", "LA", "PA") or (img.mode == "P" and "transparency" in img.info):  # a logo with a see-through background: on white, not on black
        see = img.convert("RGBA")
        img = Image.new("RGB", see.size, (255, 255, 255))
        img.paste(see, mask=see.getchannel("A"))
    out = io.BytesIO()
    img.convert("RGB").save(out, "JPEG", quality=88, optimize=True)
    return out.getvalue(), info


def photo_path(rel: str | None):
    from . import featured_images as fi
    p = (fi.UPLOAD_ROOT / (rel or "")).resolve()
    return p if fi.UPLOAD_ROOT.resolve() in p.parents and p.is_file() else None


def add_photos(db: Session, b: Business, files: list[dict[str, Any]], extra: dict[str, Any] | None = None) -> dict[str, Any]:
    """Store the uploaded photos and give each the next free photo day. They wait for approval like everything else. `extra` is kept with each (where it came from)."""
    from . import featured_images as fi
    from ..routers.gbp_manage import MEDIA_CATEGORIES
    st = settings(b)
    waiting = _count_pending(db, b, "gbp_photo")
    if waiting + len(files) > MAX_PENDING_PHOTOS:
        raise AutopilotError(f"At most {MAX_PENDING_PHOTOS} photos can wait at once ({waiting} wait now). Approve or reject some first.")
    taken = {t.detail.get("publish_at") for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_photo", AgentTask.status.in_(("pending", "scheduled")))) if (t.detail or {}).get("publish_at")}
    days = st["photo_days"] or ["tue", "sat"]
    slots = _free_slots(b, days, st["photo_time"], len(files) + len(taken) + 2, taken, horizon=180, per_week=st["photos_per_week"], weeks=_by_week(db, b, "gbp_photo"))
    made, errors = [], []
    folder = fi.UPLOAD_ROOT / "autopilot" / str(int(b.id))
    folder.mkdir(parents=True, exist_ok=True)
    for f in files:
        name = str(f.get("name") or "photo")[:120]
        cat = str(f.get("category") or "ADDITIONAL").upper()
        if cat not in MEDIA_CATEGORIES:
            errors.append(f"{name}: the photo type must be one of {sorted(MEDIA_CATEGORIES)}.")
            continue
        try:
            data, info = _jpeg(str(f.get("data") or ""), name)
        except fi.ImageError as exc:
            errors.append(f"{name}: {exc}")
            continue
        if min(info.get("width") or 0, info.get("height") or 0) < MIN_PHOTO:
            errors.append(f"{name}: {info.get('width')} x {info.get('height')} pixels is too small. Google needs at least {MIN_PHOTO} x {MIN_PHOTO}.")
            continue
        digest = hashlib.sha256(data).hexdigest()[:24]
        if db.scalar(select(AgentTask.id).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_photo", AgentTask.status.in_(("pending", "scheduled", "applied", "unknown")), AgentTask.detail["hash"].as_string() == digest)):
            errors.append(f"{name}: the same photo is already in the queue or was already sent to Google.")
            continue
        (folder / f"{digest}.jpg").write_bytes(data)
        slot = slots.pop(0) if slots else None
        t = AgentTask(business_id=b.id, agent="gbp", kind="gbp_photo", title=f"Photo: {name[:60]}", impact="Low", requires_approval=True,
                      detail={"source": "autopilot", "file": f"autopilot/{int(b.id)}/{digest}.jpg", "hash": digest, "category": cat, "name": name, "width": info.get("width"), "height": info.get("height"),
                              "publish_at": slot.isoformat() if slot else None, **(extra or {})})
        db.add(t)
        db.flush()  # so the next file of this batch sees it (a duplicate in the same upload is caught too)
        made.append(name)
    db.commit()
    return {"added": made, "errors": errors}


# ------------------------------------------------------------------------------------------------------------------- applying (called by agent.apply for approved items)
def apply_photo(db: Session, b: Business, task: AgentTask) -> dict[str, Any]:
    path = photo_path((task.detail or {}).get("file"))
    if path is None:
        raise AutopilotError("The photo file is not on this server. It is on the one that received it (your computer or the live site): approve it there.")
    if not linked(b):
        raise AutopilotError("The Google profile is not linked.")
    data = path.read_bytes()
    agent._sending(db, task)
    created = gbp.GbpClient(b.connection).add_media(b.gbp_account, b.gbp_location, (task.detail or {}).get("category") or "ADDITIONAL", None, data, "image/jpeg")
    b.photo_count = (b.photo_count or 0) + 1
    shown = created.get("googleUrl")
    cat = (task.detail or {}).get("category")
    if shown and cat == "COVER":
        b.cover_photo = shown
    elif shown and cat in ("PROFILE", "LOGO"):
        b.logo = shown
    return {"uploaded": True, "name": created.get("name")}


# ------------------------------------------------------------------------------------------------------------------- the decisions
DECIDED = {"scheduled": "approved", "approved": "approved and is being sent", "applied": "sent", "rejected": "rejected", "unknown": "sent, and Google's answer is being checked", "handoff": "approved", "failed": "tried and could not be sent"}


def decided(task: AgentTask) -> str:
    return f"This one was already {DECIDED.get(task.status, task.status)}."


def approve(db: Session, b: Business, task: AgentTask, user: str, publish_at: datetime | None = None, now: bool = False, free: bool = False) -> AgentTask:
    """Approve ONE item. Posts and photos are scheduled for their time (or sent at once with `now`, or on the next free posting day with `free`); replies and profile rewrites go out at once."""
    if task.business_id != b.id or task.kind not in GATED_KINDS:
        raise AutopilotError("This item cannot be approved here.")
    if task.status != "pending":
        raise AutopilotError(decided(task))
    from .post_pictures import not_ready
    if why := not_ready(db, task):
        raise AutopilotError(why)
    from .preflight import Guard
    if why := Guard(db, b).task(task):
        raise AutopilotError(why)
    when = datetime.now(timezone.utc)
    if task.kind in ("gbp_post", "gbp_photo"):
        if not linked(b):
            raise AutopilotError("Link the Google Business Profile first: nothing can be published without it.")
        slot = when if now else next_day(db, b, task) if free else (publish_at or parse_when((task.detail or {}).get("publish_at")))
        if free and not now and slot:
            _move(db, b, task, slot)
        if slot is None:
            raise AutopilotError("Choose a date and time for it, or press Publish now.")
        if not now and publish_at is None and slot <= when + timedelta(minutes=2) and (task.detail or {}).get("source") == "autopilot":
            if later := next_day(db, b, task):  # approved after its day: it goes out on the next free one
                slot = later
                _move(db, b, task, slot)
        if not now and slot <= when + timedelta(minutes=2):
            raise AutopilotError("Choose a time in the future, or press Publish now.")
        _not_over(b, task, slot)
        if publish_at is not None and not now:
            _move(db, b, task, slot)  # its name carries the day too
        task.detail = {**(task.detail or {}), "publish_at": slot.isoformat(), "approved_by": user, "approved_at": when.isoformat(), "auto": user.startswith("auto: ")}
        if task.kind == "gbp_post":
            p = db.get(Post, (task.detail or {}).get("post_id"))
            if p is None or p.business_id != b.id:
                raise AutopilotError("The post no longer exists.")
            if p.ends_on and p.post_type in ("Offer", "Event") and slot.astimezone(localtime.tz_of(b)).date() > p.ends_on:
                raise AutopilotError(f"It would go out after it has ended ({p.ends_on:%d %b %Y}). Choose an earlier time or change its dates.")
            p.approved_by, p.approved_at, p.scheduled_for = user, when, slot
            p.status = "scheduled"
            db.add(p)
        if now:
            agent.decide(db, task, True, user)
            return task
        task.status, task.decided_by, task.decided_at = "scheduled", user, when
        from . import approvals
        approvals.record(db, task, user, slot)
        log(db, user, "autopilot_scheduled", b.id, task_id=task.id, kind=task.kind, at=slot.isoformat())
        db.commit()
        return task
    agent.decide(db, task, True, user)
    return task


def _not_over(b: Business, t: AgentTask, when: datetime) -> None:
    from . import season
    if season.over(t.detail, when.astimezone(localtime.tz_of(b)).date()):
        raise AutopilotError(f"{t.detail['season']['name']} is over by then. Choose an earlier day.")


def reschedule(db: Session, b: Business, task: AgentTask, user: str, when: datetime, swap: bool = False) -> AgentTask | None:
    """Move a waiting or approved post or photo to another time. An approved one stays approved: the person who moves it approves the new time.
    A day takes one of each kind: with `swap`, the one already there takes this one's day, and that one is returned. The caller commits."""
    db.refresh(task, with_for_update=True)  # the publisher may be sending it at this moment
    if task.business_id != b.id or task.kind not in ("gbp_post", "gbp_photo") or task.status not in ("pending", "scheduled"):
        raise AutopilotError("Only a post or photo that has not gone out yet can be moved.")
    zone = localtime.tz_of(b)
    rows = db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == task.kind, AgentTask.status.in_(("pending", "scheduled")), AgentTask.id != task.id))
    other = next((t for t in rows if (at := parse_when((t.detail or {}).get("publish_at"))) and at.astimezone(zone).date() == when.astimezone(zone).date()), None)
    if other is None:
        _retime(db, b, task, user, when)
        return None
    if not swap:
        raise AutopilotError("Another one already goes out on that day. Choose a free day, or swap the two.")
    mine, theirs = parse_when((task.detail or {}).get("publish_at")), parse_when(other.detail["publish_at"])
    if mine is None:
        raise AutopilotError("This one has no day of its own to swap. Choose a free day.")
    _retime(db, b, other, user, mine)
    _retime(db, b, task, user, theirs)
    return other


def _retime(db: Session, b: Business, t: AgentTask, user: str, when: datetime) -> None:
    from . import approvals
    now = datetime.now(timezone.utc)
    if when <= now + timedelta(minutes=2):
        raise AutopilotError("Choose a time in the future.")
    _not_over(b, t, when)
    p = db.get(Post, (t.detail or {}).get("post_id") or 0) if t.kind == "gbp_post" else None
    if p is not None and p.ends_on and p.post_type in ("Offer", "Event") and when.astimezone(localtime.tz_of(b)).date() > p.ends_on:
        raise AutopilotError(f"It would go out after it has ended ({p.ends_on:%d %b %Y}).")
    if t.status == "scheduled" and (why := approvals.problem(db, t, False)):
        raise AutopilotError(why)  # a move never approves a changed text or picture
    _move(db, b, t, when)
    if t.status == "scheduled":
        t.detail = {**{k: v for k, v in t.detail.items() if k not in ("retry_at", "tries")}, "approved_by": user, "approved_at": now.isoformat(), "auto": False}
        t.decided_by, t.decided_at = user, now
        if p is not None:
            p.approved_by, p.approved_at = user, now
        approvals.record(db, t, user, when)
    log(db, user, "autopilot_moved", b.id, task_id=t.id, kind=t.kind, at=when.isoformat())


def a_week(st: dict[str, Any], word: str) -> int:
    """How many posts or photos (`word`) really go out a week: one a day at most, so never more than the days chosen."""
    return min(int(st[f"{word}s_per_week"] or 0), len(st[f"{word}_days"] or []))


def needs_day(task: AgentTask) -> bool:
    """A post or photo with no day of its own, or whose day has passed."""
    due = parse_when((task.detail or {}).get("publish_at"))
    return task.kind in ("gbp_post", "gbp_photo") and (due is None or due <= datetime.now(timezone.utc) + timedelta(minutes=2))


def cancel_for_post(db: Session, post_id: int) -> int:
    """A post was deleted: the approval card that was waiting to send it is closed too (otherwise it shows as scheduled and fails at its time). The caller commits."""
    n = 0
    for t in db.scalars(select(AgentTask).where(AgentTask.kind == "gbp_post", AgentTask.status.in_(("pending", "scheduled")))):
        if str((t.detail or {}).get("post_id")) == str(post_id):
            t.status, t.result = "rejected", {"note": "The post was deleted, so nothing will be sent."}
            n += 1
    return n


def _refuse(db: Session, t: AgentTask, b: Business | None, why: str) -> int:
    """An approved item that cannot be sent: it is marked failed with a code and the time, kept in the history, and the owner is told."""
    from . import failures
    t.status, t.result = "failed", {"error": why, "code": "NOT_SENT", "at": datetime.now(timezone.utc).isoformat()}
    log(db, "scheduler", "task_failed", t.business_id, task_id=t.id, kind=t.kind, error=why, code="NOT_SENT")
    if b is not None:
        failures.tell(db, b, f"Not sent: {t.title[:120]}", why, "/gmb-profile/tasks", "NOT_SENT")
    return 0


def _price_changed(db: Session, t: AgentTask, p: Post, d: dict[str, Any], now: datetime) -> int | None:
    """The price in a post is read once more from the website before it is sent. None when it is still right; else the post is held: a wrong price is never sent."""
    from . import post_products
    x = d["price"]
    if not x.get("page"):
        return None  # a person typed it on this post
    b = db.get(Business, t.business_id)
    db.commit()  # no connection is held while the website answers
    try:
        real = post_products.price_for(b, x["page"])
    except Exception:  # noqa: BLE001 - the website does not answer: a little later again
        if int(d.get("price_tries") or 0) < 12:
            t.detail = {**d, "price_tries": int(d.get("price_tries") or 0) + 1, "retry_at": (now + timedelta(minutes=30)).isoformat()}
            return 0
        real, why = None, "The website could not be read, so its price could not be checked."
    else:
        why = f"The price is now {post_products.rupees(real['amount'])}." if real else "The product's page shows no price any more."
    if real and real["amount"] == x["amount"]:
        return None
    t.status, t.decided_by, t.decided_at = "pending", None, None
    t.detail = {k: v for k, v in d.items() if k not in ("approved_by", "approved_at", "auto", "retry_at", "price_tries")}
    if not d.get("auto"):  # a person decides about it now, and about its price
        t.detail = {k: v for k, v in t.detail.items() if k != "price"}
    t.result = {} if d.get("auto") else {"note": f"{why} Correct the post, then approve it again."}  # the daily round corrects the ones it approved itself
    p.status, p.approved_at, p.approved_by = "draft", None, None
    log(db, "automatic", "price_changed", t.business_id, task_id=t.id, why=why)
    return 0


def _publish_one(db: Session, t: AgentTask, d: dict[str, Any], now: datetime) -> int:
    """One approved item whose time has come: refuse it when it has no approval or its profile is gone, otherwise send it. 1 when it was sent (or tried)."""
    b = db.get(Business, t.business_id)
    if not d.get("approved_by") or not d.get("approved_at") or b is None:
        return _refuse(db, t, b, "No approval is recorded for this item, so it was not sent.")  # never publish on a guess
    if t.kind == "gbp_post":
        p = db.get(Post, d.get("post_id"))
        if p is None:
            return _refuse(db, t, b, "The post was deleted before its time, so nothing was sent.")
        if p.approved_at is None:
            return _refuse(db, t, b, "The post has no approval record, so it was not sent.")
    if not linked(b):
        return _refuse(db, t, b, "The Google profile is no longer linked.")
    if d.get("auto"):
        from . import auto_publish
        if not auto_publish.allowed(b, t.kind):  # switched off since it was scheduled: it waits for a person again
            t.status, t.decided_by, t.decided_at = "pending", None, None
            t.detail = {k: v for k, v in d.items() if k not in ("approved_by", "approved_at", "auto")}
            p = db.get(Post, d.get("post_id")) if t.kind == "gbp_post" else None
            if p is not None:
                p.status, p.approved_at, p.approved_by = "draft", None, None
            return 0
    if t.kind == "gbp_post" and d.get("price") and (held := _price_changed(db, t, p, d, now)) is not None:
        return held
    agent.apply(db, t, f"scheduled:{d.get('approved_by')}")
    if t.status == "failed" and (t.result or {}).get("retry"):
        # A passing problem (Google busy or unreachable, or the post's picture briefly not reachable): the item keeps its approval and is tried again every 10 minutes for an hour.
        t.status = "scheduled"
        t.detail = {**(t.detail or {}), "tries": int(d.get("tries") or 0) + 1, "retry_at": (now + timedelta(minutes=10)).isoformat()}
        p = db.get(Post, d.get("post_id"))
        if p is not None:
            p.status = "scheduled"
    return 1


def publish_due(db: Session, limit: int = 20) -> int:
    """Send what was approved for a time that has come. Refuses anything without an approval record, and anything for a profile that is no longer linked.
    Every item's result is saved as soon as it is done (not once at the end of the run): a failure later in the run cannot send an item a second time, and no connection is held
    across the whole run of Google calls."""
    from . import reconcile
    reconcile.run(db)  # sends whose answer was lost are looked up first
    now = datetime.now(timezone.utc)
    n = 0
    waiting = []
    for tid, d in db.execute(select(AgentTask.id, AgentTask.detail).where(AgentTask.status == "scheduled", AgentTask.kind.in_(("gbp_post", "gbp_photo")))):
        try:
            due = parse_when((d or {}).get("publish_at"))
        except AutopilotError:
            logger.warning("Item %s has a time that cannot be read", tid)
            continue
        if due is not None and due <= now:
            waiting.append((due, tid))
    for due, tid in sorted(waiting):  # every item that is due, the longest waiting first
        if n >= limit:
            break
        t = db.get(AgentTask, tid)
        if t is None or t.status != "scheduled":
            continue
        d = t.detail or {}
        if t.kind == "gbp_photo" and d.get("file") and now - due < OTHER_SERVER and photo_path(d["file"]) is None:
            continue  # two servers can share one database: the one that holds the picture sends it
        if t.kind == "gbp_post" and now - due < OTHER_SERVER and (o := db.get(Business, t.business_id)) is not None and (p := db.get(Post, d.get("post_id"))) is not None:
            from . import post_image_host
            if post_image_host.on_other_server(o, p.image_url):
                continue  # the same for a post whose picture was made on the other one
        retry_at = parse_when(d.get("retry_at"))
        if retry_at is not None and retry_at > now:
            continue  # a picture that could not be hosted is tried again a little later
        owner = db.get(Business, t.business_id)
        if owner is not None and settings(owner)["paused"]:
            continue  # paused: it stays scheduled and nothing goes to Google
        if owner is not None and owner.connection is not None and owner.connection.status != "active":
            continue  # Google sign-in lost: the owner was told, and it goes out once the account is connected again (after two days it asks for approval again)
        n += _publish_one(db, t, d, now)
        db.commit()
    db.commit()
    return n


# ------------------------------------------------------------------------------------------------------------------- the daily job
def run_job(db: Session, b: Business, say: Callable[..., None] = lambda *a: None) -> dict[str, Any]:
    """Prepare drafts (only when Autopilot is on) and tell the owner what waits. Never publishes anything."""
    st = settings(b)
    out: dict[str, Any] = {}
    if not st["enabled"]:
        return {"skipped": "Autopilot is off"}
    from . import auto_publish
    before = auto_publish.mark(db)
    from . import season
    try:
        season.make_room(db, b)
    except Exception:  # noqa: BLE001 - the festival is tried again tomorrow, the round goes on
        db.rollback()
        logger.exception("No day was freed for the festivals of business %s", b.id)
    say("Planning the next posts")
    out["posts"] = plan_month(db, b, say)
    from . import post_offers
    say("Writing the posts of your offers")
    post_offers.write_due(db, b)
    if auto_publish.blocked(b) is None and linked(b):
        from . import post_products
        try:
            season.remind(db, b)
            post_offers.remind(db, b)
            if st["post_prices"]:
                post_products.remind(db, b)
        except Exception:  # noqa: BLE001 - a reminder never stops the round
            db.rollback()
            logger.exception("The price reminder of business %s did not work", b.id)
    say("Making pictures that are still missing")
    from . import post_pictures
    post_pictures.fill(db, b)
    from . import post_care
    good = post_care.finish(db, b, say)  # also the posts of earlier days that could not be finished then
    say("Answering new reviews")
    out["replies"] = draft_replies(db, b)
    say("Looking for profile details to fix")
    out["profile"] = propose_profile(db, b)
    say("Looking for searches to follow")
    out["keywords"] = plan_keywords(db, b) if datetime.now(timezone.utc).weekday() == 0 or not db.scalar(select(AgentTask.id).where(AgentTask.business_id == b.id, AgentTask.kind == "keyword_add")) else {"made": 0}
    made = sum(int(v.get("made") or 0) for v in out.values() if isinstance(v, dict))
    made -= auto_publish.run(db, b, before)  # those need nothing from the owner
    auto_publish.run(db, b, before, [x for x in good if x <= before])
    if made > 0:
        from ..models import Notification
        n = Notification(business_id=b.id, owner_id=b.owner_id, kind="autopilot", title=f"{made} new item{'s wait' if made != 1 else ' waits'} for your approval",
                         body="Autopilot prepared posts, replies or profile changes. Nothing is published until you approve it.", link=QUEUE)
        db.add(n)
        db.commit()  # the bell stays whatever happens to the email
        n.emailed = ask_by_email(db, b, before)
    db.commit()
    return out


QUEUE = "/gmb-automation?tab=queue"
ASK = {"gbp_post": "Google post", "gbp_photo": "Photo", "review_reply": "Reply to a review", "profile_edit": "Profile change", "keyword_add": "Search to follow"}


def ask_by_email(db: Session, b: Business, after: int) -> bool:
    """Ask the project's owner (their sign-in email, never the client's) to approve what was prepared since task `after`. Opening the link approves nothing."""
    from . import failures
    from .task_kinds import DECISION  # an audit's finding is not something to approve
    if not settings(b)["approval_email"]:
        return False
    lines = []
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.id > after, AgentTask.status == "pending", DECISION).order_by(AgentTask.id).limit(12)):
        d = t.detail or {}
        p = db.get(Post, d.get("post_id")) if t.kind == "gbp_post" else None
        at = parse_when(d.get("publish_at"))
        text = " ".join(str((p.body if p else None) or d.get("body") or d.get("text") or "").split())
        lines.append(f"- {ASK.get(t.kind, 'Item')}: {(p.title if p and p.title else t.title)}" + (f"\n  Goes out: {at.astimezone(localtime.tz_of(b)):%a %d %b, %H:%M}" if at else "") + (f"\n  {text[:220]}{'…' if len(text) > 220 else ''}" if text else ""))
    if not lines:
        return False
    many = len(lines) != 1
    from . import review_requests
    people = review_requests.todo(db, b)
    also = f"\n\nAlso today: {people['text'][0].lower()}{people['text'][1:]} (GMB Automation, Get reviews)." if people and people["n"] else ""
    return failures.mail(failures.alerts_to(db, b), f"{b.name}: {len(lines)} item{'s wait' if many else ' waits'} for your approval",
                         "\n\n".join(lines) + "\n\nNothing goes to Google until you approve it. A post that is not approved in time moves to the next free day." + also, QUEUE)
