"""The daily round finishes what it wrote: each waiting post the app made itself is looked at, and what the picture check finds wrong is put right without a person.

A wrong or cut photo is replaced by another one, a long heading is shortened, a text that contradicts the website is written again. Two tries for each post: after that it waits for a person with the reasons.
A post a person changed, took back or chose a picture for is theirs: it is looked at, never changed and never approved here."""
import logging
from datetime import datetime
from typing import Any, Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import release_connection
from ..models import ActivityLog, AgentTask, Business, Post
from . import picture_check, post_image_host, post_pictures, post_plan, post_products
from .activity import log

logger = logging.getLogger(__name__)
TRIES = 2
MAX_POSTS = 14  # looked at in one round: a whole month (one that was looked at is not paid for again)


def _by_hand(db: Session, b: Business) -> tuple[set[int], set[int]]:
    """(cards, posts) a person had their hands on."""
    cards, posts = set(), set()
    for action, d in db.execute(select(ActivityLog.action, ActivityLog.detail).where(ActivityLog.business_id == b.id, ActivityLog.action.in_(("autopilot_edited", "autopilot_unscheduled", "post_picture_changed")))):
        d = d or {}
        if action != "post_picture_changed":
            cards.add(d.get("task_id"))
        elif d.get("how") != "make":  # "Create picture" only asks the app to make one
            posts.add(d.get("post_id"))
    return cards, posts


def mine(db: Session, b: Business) -> list[tuple[AgentTask, Post]]:
    """The waiting posts that are still as the app wrote them, the soonest first."""
    cards, posts = _by_hand(db, b)
    rows = []
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status == "pending")).all():
        d = t.detail or {}
        if d.get("source") not in ("autopilot", "offer") or d.get("held") or t.result or t.id in cards or d.get("post_id") in posts or post_pictures.being_drawn(t):
            continue
        p = db.get(Post, d.get("post_id"))
        if p is not None and p.ai_generated and post_pictures.still_draft(db, p):
            rows.append((t, p))
    return sorted(rows, key=lambda x: str((x[0].detail or {}).get("publish_at") or "9"))


def _rewrite(db: Session, b: Business, p: Post, d: dict[str, Any], check: dict[str, Any]) -> tuple[str, str] | None:
    """(heading, text) without the faults, or None when the answer breaks a rule: the old words then stay."""
    from . import ai, season
    from .auto_publish import SENSITIVE
    from .autopilot import GAP
    from .preflight import CLAIM, Guard
    guard, whole = Guard(db, b), "text" in check["kinds"]
    profile, body = ai.profile_text(b), post_plan.without_hashtags(post_products.without_price(p.body))
    release_connection(db)
    page = (d.get("product") or {}).get("page")
    facts = next((f"{x['name']}: {x['about']}" for x in post_products.listed(b) if x["page"] == page), "") if page else ""
    out = ai.complete_json(f"You correct a Google Business Profile post.\n{ai.RULES}\n{post_products.HEADING} Use only the facts given. No prices, numbers, links, brackets or claims such as \"best\".",
                           f"Business profile:\n{profile}\n\nFacts about the product: {post_products.MONEY.sub(' ', facts)[:700] or 'none'}\nSearch words: {d.get('keyword') or '-'}\n{("Occasion:" + season.line(d["season"]) + chr(10)) if d.get("season") else ""}Heading: {p.title or '-'}\nText: {body}\n\nWhat is wrong:\n"
                           + "\n".join(f"- {r}" for r in check["reasons"]) + f"\n\nWrite a new heading{' and correct the text, 40 to 120 words' if whole else ''}. Return JSON " + ('{"title": "", "body": ""}' if whole else '{"title": ""}'), max_tokens=700)
    title = " ".join(str(out.get("title") or "").split()).rstrip(".")[:90]
    text = " ".join(str(out.get("body") or "").split())[:1400] if whole else body
    both = f"{title} {text}" if whole else title  # words that stay as they are were judged before
    area = {"name": d["area"], "home": d.get("area_home")} if d.get("area") else None
    if not title or len(title.split()) > picture_check.LONG_HEADING or len(text) < 40 or GAP.search(both) or SENSITIVE.search(both) or CLAIM.search(both) or guard.foreign(title, text) or post_plan.claims_place(both, area) or season.misses(d.get("season"), title, text) or not season.names(d.get("season"), title):
        logger.info("A correction was not used: %s", both[:300])
        return None
    return title, post_products.with_price(post_plan.with_hashtags(text, d.get("hashtags") or []), (d.get("price") or {}).get("line")) if whole else p.body


def _fix(db: Session, b: Business, t: AgentTask, p: Post, check: dict[str, Any]) -> bool:
    """One try. True when the post has a new picture (and was looked at again)."""
    d = dict(t.detail or {})
    bad = "photo" in check["kinds"]
    d["fix_tries"] = int(d.get("fix_tries") or 0) + 1  # counted first: a try that breaks off is a try
    if bad and d.get("photo_from"):
        d["photos_bad"] = [*(d.get("photos_bad") or []), d["photo_from"]]
    t.detail = d
    post_pictures.hold(t)
    db.commit()
    words, done = (p.title, p.body), []
    try:
        if {"heading", "text"} & set(check["kinds"]):
            new = _rewrite(db, b, p, d, check)
            if new is None:
                return False
            words = new
            done.append("text corrected" if "text" in check["kinds"] else "heading shortened")
        return _change(db, b, t, p, d, words, bad, done, check["reasons"])
    except Exception as exc:  # noqa: BLE001 - the post waits as it is, with its reasons
        db.rollback()
        logger.warning("Post %s could not be corrected: %s", p.id, exc)
        return False
    finally:
        post_pictures.release(db, t)


def _change(db: Session, b: Business, t: AgentTask, p: Post, d: dict[str, Any], words: tuple[str | None, str], new_photo: bool, done: list[str], why: list[str], price: dict[str, Any] | None = None) -> bool:
    """Give the post these words and the picture that shows them, both at once."""
    from . import photo_requests
    draft = Post(business_id=b.id, post_type=p.post_type, title=words[0], body=words[1], coupon_code=p.coupon_code, starts_on=p.starts_on, ends_on=p.ends_on, start_time=p.start_time)
    draft.id = p.id  # never added to the database: the picture is made from it while the real post stays as it was
    release_connection(db)
    if d.get("photo_from") and not new_photo:
        source = d["photo_from"]
        data = post_pictures.from_photo(b, draft, photo_requests.website_photo(source))
    else:
        data, source = post_pictures.make(db, b, draft)
        done = [*done, "another photo"]
    product = post_products.of_photo(b, source)
    url = post_pictures.save(b, data)
    if not url or not post_pictures.still_draft(db, p):
        return False
    p.title, p.body, p.image_url = *words, url
    post_pictures.note_source(db, t, source, b, p, product)
    fresh = db.get(AgentTask, t.id)
    fresh.detail = {**(fresh.detail or {}), **({"price": price} if price is not None else {}), "body": p.body, "fixed": list(dict.fromkeys([*((fresh.detail or {}).get("fixed") or []), *done]))}
    log(db, "automatic", "post_corrected", b.id, task_id=t.id, post_id=p.id, done=done, why=why)
    db.commit()
    picture_check.run(db, b, p, t)
    return True


def _reprice(db: Session, b: Business, t: AgentTask, p: Post) -> bool:
    """The price in a waiting post as the website has it today. False when it could not be made sure."""
    x = (t.detail or {}).get("price")
    if not x or not x.get("page") or x.get("line") not in (p.body or ""):
        return True
    release_connection(db)
    try:
        real = post_products.price_for(b, x["page"])
        if real and real["amount"] == x["amount"]:
            return True
        new = {**real, "line": post_products.price_line(real), "page": x["page"]} if real else {}
        post_pictures.hold(t)
        db.commit()
        return _change(db, b, t, p, dict(t.detail or {}), (p.title, post_products.with_price(p.body, new.get("line"))), False, ["price updated" if real else "price taken out"], ["The price on the website changed."], new)
    except Exception as exc:  # noqa: BLE001 - looked at again tomorrow
        db.rollback()
        logger.warning("The price of post %s could not be checked: %s", p.id, exc)
        return False
    finally:
        post_pictures.release(db, t)


def finish(db: Session, b: Business, say: Callable[..., None] = lambda *a: None) -> list[int]:
    """Look at the waiting posts and correct them. Returns the cards that are good to go: whether they may go without a person is decided in auto_publish."""
    if not post_image_host._public_bases():  # a picture made on this computer could not be read by the server that sends it
        return []
    good = []
    for t, p in mine(db, b)[:MAX_POSTS]:
        if not p.image_url:
            continue
        offer = (t.detail or {}).get("offer")  # its words and numbers are fixed: only its photo may change
        if not offer and not _reprice(db, b, t, p):
            continue
        db.refresh(t)
        check = picture_check.current(t, p)
        if check is None or not check["seen"]:
            say("Looking at the pictures")
            check = picture_check.run(db, b, p, t)
        while check and not check["ok"] and int((t.detail or {}).get("fix_tries") or 0) < TRIES and not (offer and {"heading", "text"} & set(check["kinds"])):
            say("Correcting a post")
            _fix(db, b, t, p, check)
            db.refresh(t)
            check = picture_check.current(t, p)
        if check and check["ok"] and offer:
            _send_offer(db, b, t, p)
        elif check and check["ok"]:
            good.append(t.id)
    return good


def _send_offer(db: Session, b: Business, t: AgentTask, p: Post) -> None:
    """Approved by whoever saved the offer, as long as the offer is still there."""
    from . import autopilot
    saved = next((x for x in autopilot.settings(b)["offers"] if x["id"] == t.detail["offer"]["id"]), None)
    if saved is None or not picture_check.passed(t, p):
        return
    try:
        autopilot.approve(db, b, t, saved["by"], free=autopilot.needs_day(t))
    except autopilot.AutopilotError as exc:
        db.rollback()
        logger.warning("The offer post %s was not approved: %s", p.id, exc)


def drafted_since(t: AgentTask, since: datetime) -> bool:
    from .autopilot import _aware
    return bool(t.created_at) and _aware(t.created_at) >= since
