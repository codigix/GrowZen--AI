"""Asking customers for a Google review: whom, when, with which words, and what came of it.

The customer list (table review_customers) holds everyone who may be asked, with the day their order was finished. Two campaigns run on it: "order" asks a customer some days after the order (`days` in
the settings), "past" works through the customers from before, a few a day. Someone with a WhatsApp number comes up on the list of the day: a person opens WhatsApp with the message ready and presses send
there. Someone with only an email is emailed by the scheduler. Everyone is asked once and reminded once.

The rules are kept here, not left to the person. Everyone on the list is asked, whatever they may think of the business. The message offers nothing, asks for no stars and no particular words (`wrong`).
Only a few are asked a day (`pace`), so that reviews come in steadily: many at once can look bought, and Google removes those. Whoever does not want messages is never asked again.
Names and numbers stay in this table: they are not written to the activity log, not sent to the AI and not in any report."""
import hashlib
import hmac
import logging
import re
import smtplib
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from urllib.parse import quote

from sqlalchemy import case, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import release_connection
from ..models import Business, Notification, Review, ReviewCustomer, ReviewRequest
from . import autopilot, countries, failures, localtime, people_list
from .gmb_strategy import STEADY, NotReady, _many, keep, new_reviews
from .notify import send_email
from .people_list import EMAIL, MAX_ROWS, number, shown

log = logging.getLogger("seo.review_requests")

LINK = "/gmb-automation?tab=reviews"
REMIND_AFTER, REMIND_UNTIL = 3, 14  # days after the first message: from when the one reminder is due, and after which it makes no sense any more
ASK_AGAIN_AFTER = timedelta(days=90)
ADD_AGAIN_AFTER = timedelta(days=7)  # everyone was asked and nobody was added for so long: say it
RECENT = 14  # days: an order finished before that makes someone a past customer
PACE, PACE_KNOWN, KNOWN = 5, 10, 50  # first messages a day, and how many once the profile has KNOWN reviews
FIRST_AIM = 20  # reviews: with fewer, many people look at another business
PER_PASS = 20
DAYTIME = (9, 20)  # emails go out between these hours of the business's own day
PRIVATE = ("localhost", "127.0.0.1", "192.168.", "//10.", "172.16.")
C = ReviewCustomer
TURN = (case((C.campaign == "order", 0), else_=1), C.served_on.desc().nullslast(), C.id)  # who is asked first: a fresh order, then the latest past customers

# The first message and the reminder.
TEXTS = {
    "English": ("Hi {name}, thank you for choosing {business}. Would you share your experience in a short Google review? It takes about a minute: {link}",
                "Hi {name}, {business} here. If you have already written a review, thank you. If not, it takes a minute and helps other people decide: {link}"),
    "Hindi": ("नमस्ते {name}, {business} को चुनने के लिए धन्यवाद। क्या आप अपना अनुभव Google पर थोड़े शब्दों में लिखेंगे? इसमें लगभग एक मिनट लगेगा: {link}",
              "नमस्ते {name}, {business} की ओर से एक छोटी सी याद। अगर आपने रिव्यू लिख दिया है, तो धन्यवाद। अगर नहीं, तो इसमें एक मिनट लगेगा और दूसरों को मदद मिलेगी: {link}"),
    "Marathi": ("नमस्कार {name}, {business} निवडल्याबद्दल धन्यवाद. तुमचा अनुभव Google वर थोडक्यात लिहाल का? यासाठी साधारण एक मिनिट लागेल: {link}",
                "नमस्कार {name}, {business} कडून एक छोटी आठवण. तुम्ही रिव्ह्यू लिहिला असेल तर धन्यवाद. नसेल तर एक मिनिट लागेल आणि इतरांना मदत होईल: {link}")}
# What Google does not allow in a request (support.google.com/contributionpolicy/answer/7400114): a reward, asking for good reviews only, saying what to write.
_REWARD = re.compile(r"\bdiscounts?\b|\bcash ?back\b|\bgifts?\b|\brewards?\b|\bcoupons?\b|\bvouchers?\b|(?<!feel )\bfree\b|\bprizes?\b|\d+ ?% ?off\b|₹ ?\d+|\brs\.? ?\d+|छूट|सवलत|इनाम|बक्षीस|गिफ्ट|भेटवस्तू|मुफ्त|मोफत|कूपन|कैशबैक|कॅशबॅक", re.I)
_STARS = re.compile(r"(?:\b5|\bfive|५|पाच|पांच|पाँच)[ -]?(?:stars?\b|★|⭐|स्टार|तारे|सितारे)|[★⭐]{2,}|\b(?:good|positive|best|great|nice|excellent|high(?:est)?|top)[ -](?:google )?(?:reviews?|ratings?)\b|अच्छा रिव्यू|अच्छी रेटिंग|चांगला रिव्ह्यू|चांगली रेटिंग"
                    r"|\bif you (?:were|are|felt) (?:happy|satisfied|pleased)|\bif you (?:liked|loved|enjoyed)", re.I)
_WORDS = re.compile(r"\bmention\b|\bsay that\b|\bwrite that\b|\binclude the\b", re.I)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(d: date | datetime | None) -> str | None:
    return d.isoformat() if d else None


# ------------------------------------------------------------------------------------------------------------------- settings
def _ready(b: Business) -> tuple[str, str]:
    return TEXTS.get(autopilot.settings(b)["language"], TEXTS["English"])


def settings(b: Business) -> dict[str, Any]:
    """on, days after the order, the two messages. Kept in `track_config`, which older versions of the software leave as it is."""
    c, ready = (getattr(b, "track_config", None) or {}).get("review_ask") or {}, _ready(b)
    return {"on": bool(c.get("on", True)), "days": int(c.get("days", 1)), "text": c.get("text") or ready[0], "again": c.get("again") or ready[1]}


def wrong(text: str) -> str | None:
    """Why a message may not be used, or None."""
    if "{link}" not in text:
        return "Keep {link} in the message: it opens the review form."
    if m := _REWARD.search(text):
        return f"Google does not allow a reward for a review. Take out “{m[0].strip()}”."
    if m := _STARS.search(text):
        return f"Google does not allow asking for good reviews only. Take out “{m[0].strip()}” and ask for their honest experience."
    if m := _WORDS.search(text):
        return f"Google does not allow telling people what to write. Take out “{m[0].strip()}”."
    return None


def save_settings(b: Business, on: bool | None = None, days: int | None = None, text: str | None = None, again: str | None = None) -> None:
    """Change what is given. An empty message goes back to the ready one. The caller commits."""
    new, ready = dict((b.track_config or {}).get("review_ask") or {}), dict(zip(("text", "again"), _ready(b)))
    if on is not None:
        new["on"] = on
    if days is not None:
        new["days"] = days
    for k, v in (("text", text), ("again", again)):
        if v is None:
            continue
        v = v.strip()
        if v and (why := wrong(v)):
            raise ValueError(why)
        new[k] = "" if v == ready[k] else v  # the ready message goes on following the language of the project
    keep(b, review_ask=new)


def pace(b: Business) -> int:
    """How many customers are asked for the first time in a day, on WhatsApp and by email each."""
    return PACE_KNOWN if int(b.review_count or 0) >= KNOWN else PACE


def no_link(b: Business) -> str | None:
    """Why nobody can be asked yet, or None."""
    from ..routers.review_link import google_review_url, share_url
    if google_review_url(b) or not any(x in share_url(b) for x in PRIVATE):
        return None
    return "Google has given no review link for this profile yet. Connect the profile and read it once, then customers can be asked."


def fill(b: Business, text: str, name: str | None) -> str:
    from ..routers.review_link import share_url
    out = text.replace("{business}.", b.name.rstrip(".") + ".").replace("{business}", b.name).replace("{link}", share_url(b))
    return out.replace("{name}", name) if name else re.sub(r"[ \t]*\{name\}", "", out)


# ------------------------------------------------------------------------------------------------------------------- the list
def read(db: Session, b: Business, text: str) -> dict[str, Any]:
    """What a pasted list holds, before anything is saved. `why` says why a line is left out."""
    today = localtime.today(b)
    got = people_list.read(text, countries.of(b), today)
    known = _known(db, b, [r["phone"] for r in got["rows"]], [r["email"] for r in got["rows"]])
    for r in got["rows"]:
        r["campaign"] = campaign(r["served_on"], today)
        if not r["why"] and (row := known.get(r["phone"]) or known.get(r["email"])):
            r["why"] = _listed(row)
        r["phone"] = r["phone"] and f"+{r['phone']}"  # so that a number from abroad is read the same way when it is saved
    use = [r for r in got["rows"] if not r["why"]]
    return {**got, "ready": len(use), "undated": sum(r["served_on"] is None for r in use)}


def campaign(served_on: date | None, today: date) -> str:
    return "order" if served_on and served_on >= today - timedelta(days=RECENT) else "past"


def _known(db: Session, b: Business, phones: list[str | None], emails: list[str | None]) -> dict[str, ReviewCustomer]:
    """The customers already on the list, by number and by email."""
    p, e = [x for x in phones if x], [x for x in emails if x]
    rows = db.scalars(select(C).where(C.business_id == b.id, or_(C.phone.in_(p), C.email.in_(e)))) if p or e else []
    return {k: r for r in rows for k in (r.phone, r.email) if k}


def _listed(r: ReviewCustomer) -> str | None:
    """Why this customer cannot be added again, or None: asked long ago without a review, and back with a new order."""
    if r.status == "stopped":
        return "Does not want messages"
    if r.status == "waiting":
        return "Already on the list"
    if r.status == "reviewed":
        return "Already wrote a review"
    if r.asked_at and _now() - r.asked_at < ASK_AGAIN_AFTER:
        return f"Asked on {r.asked_at.day} {r.asked_at:%B}"
    return None


def add(db: Session, b: Business, people: list[dict[str, Any]], actor: str) -> dict[str, Any]:
    """Put customers on the list. Everything is checked again: what comes in may not come from `read`."""
    today, country = localtime.today(b), countries.of(b)
    rows, skipped = [], []
    for p in people:
        phone, why = number(p.get("phone"), country) if p.get("phone") else (None, None)
        email = str(p.get("email") or "").strip().lower() or None
        if email and (len(email) > 254 or not EMAIL.fullmatch(email)):
            email, why = None, why or "This is not an email address"
        name = " ".join(str(p.get("name") or "").split())[:160] or None
        if phone or email:
            rows.append((name, phone, email, " ".join(str(p.get("note") or "").split())[:200] or None, p.get("served_on")))
        else:
            skipped.append({"name": name, "why": why or "No WhatsApp number or email"})
    known, added = _known(db, b, [r[1] for r in rows], [r[2] for r in rows]), 0
    for name, phone, email, note, day in rows:
        row = known.get(phone) or known.get(email)
        if row is not None and (why := _listed(row)):
            if row.status == "waiting" and day and (row.served_on is None or day > row.served_on):  # they came again before they were asked
                row.served_on, row.note, row.campaign = day, note or row.note, campaign(day, today)
            skipped.append({"name": name or row.name, "why": why})
            continue
        if row is None:
            row = C(business_id=b.id)
            db.add(row)
        if known.get(email) not in (None, row):
            email = None  # that address belongs to someone else on the list
        row.name, row.phone, row.email, row.note, row.served_on = name or row.name, phone or row.phone, email or row.email, note, day
        row.campaign, row.channel, row.status, row.consent_by, row.consent_at = campaign(day, today), "whatsapp" if row.phone else "email", "waiting", actor, _now()
        row.asked_at = row.asked_by = row.reminded_at = row.error = None
        known.update({k: row for k in (row.phone, row.email) if k})
        added += 1
    _save(db)
    before = _count(db, b, C.status == "reviewed")
    match(db, b)
    return {"added": added, "skipped": skipped, "wrote": _count(db, b, C.status == "reviewed") - before}


def _save(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ValueError("Someone else changed the list at the same moment. Try again.") from exc


def _count(db: Session, b: Business, *where: Any) -> int:
    return db.scalar(select(func.count(C.id)).where(C.business_id == b.id, *where)) or 0


def edit(db: Session, b: Business, row: ReviewCustomer, new: dict[str, Any]) -> None:
    """Correct a customer. A number or address that could not be reached is tried again."""
    phone, email = row.phone, row.email
    if "phone" in new:
        phone, why = number(new["phone"], countries.of(b)) if new["phone"] else (None, None)
        if why or (new["phone"] and not phone):
            raise ValueError(f"{why or 'This is not a phone number'}.")
    if "email" in new:
        email = (new["email"] or "").strip().lower() or None
        if email and not EMAIL.fullmatch(email):
            raise ValueError("This is not an email address.")
    if not phone and not email:
        raise ValueError("Keep a WhatsApp number or an email.")
    if any(r is not row for r in _known(db, b, [phone], [email]).values()):
        raise ValueError("Someone else on the list has this number or email.")
    reach = (phone, email) != (row.phone, row.email)
    row.phone, row.email = phone, email
    if "name" in new:
        row.name = " ".join((new["name"] or "").split())[:160] or None
    if "note" in new:
        row.note = " ".join((new["note"] or "").split())[:200] or None
    if "served_on" in new:
        row.served_on = new["served_on"]
    if reach:
        row.channel = "whatsapp" if phone else "email"
        if row.status == "failed":
            row.status, row.error, row.asked_at, row.asked_by = "waiting", None, None, None
    if row.status == "waiting":
        row.campaign = campaign(row.served_on, localtime.today(b))
    _save(db)


def _was(r: ReviewCustomer) -> str:
    return "reminded" if r.reminded_at else "asked" if r.asked_at else "waiting"


def act(db: Session, b: Business, r: ReviewCustomer, what: str, actor: str) -> None:
    """What a person did, or found out: asked, reminded, undo (it was not sent), wrote, not_wrote, unreachable (not on WhatsApp), stop, not_stop."""
    now, who = _now(), r.name or "This customer"
    fits = {"asked": ("waiting",), "reminded": ("asked",), "undo": ("asked", "reminded"), "wrote": ("waiting", "asked", "reminded", "failed"), "not_wrote": ("reviewed",), "unreachable": ("waiting", "asked"),
            "stop": ("waiting", "asked", "reminded", "reviewed", "failed"), "not_stop": ("stopped",)}
    if r.status not in fits[what]:
        raise ValueError(f"{who} was already asked{f' by {r.asked_by}' if r.asked_by else ''}." if what in ("asked", "reminded") and r.asked_at else f"{who} was changed meanwhile. Look again.")
    if what in ("asked", "reminded") and not r.phone:
        raise ValueError(f"{who} has no WhatsApp number.")
    if what == "undo" and r.channel == "email":
        raise ValueError("An email cannot be taken back.")
    if what == "asked":
        r.status, r.asked_at, r.asked_by, r.channel = "asked", now, actor, "whatsapp"
    elif what == "reminded":
        r.status, r.reminded_at = "reminded", now
    elif what == "undo":
        if r.status == "reminded":
            r.status, r.reminded_at = "asked", None
        else:
            r.status, r.asked_at, r.asked_by = "waiting", None, None
    elif what == "wrote":
        r.status, r.reviewed_at, r.review_id = "reviewed", now, None
    elif what == "not_wrote":
        r.status, r.reviewed_at, r.review_id = _was(r), None, 0  # 0: a person said it was somebody else, so the name is not matched again
    elif what == "unreachable":
        r.asked_at = r.asked_by = None
        r.status, r.channel, r.error = ("waiting", "email", None) if r.email else ("failed", r.channel, "Not on WhatsApp")
    elif what == "stop":
        r.status, r.stopped_by = "stopped", actor
    else:
        if r.stopped_by == "customer":
            raise ValueError(f"{who} pressed the stop link, so they are not asked again.")
        r.status, r.stopped_by = "reviewed" if r.reviewed_at else "failed" if r.error else _was(r), None
    _save(db)


# ------------------------------------------------------------------------------------------------------------------- who has written
_TITLES = {"mr", "mrs", "ms", "miss", "dr", "shri", "smt", "prof", "sir", "madam", "ji", "kumari", "er", "adv"}


def _words(name: str | None) -> list[str]:
    return [w for x in (name or "").lower().replace(".", ". ").split() if (w := x.strip(".,;:()[]'\"-*~")) and w not in _TITLES]


def same_name(a: str | None, b: str | None) -> bool:
    """The same person, as far as two names can tell: the same words, one with a middle name more, or the last name shortened to its letter."""
    x, y = sorted((_words(a), _words(b)), key=len)
    if not x:
        return False
    if sorted(x) == sorted(y) or (len(x) > 1 and set(x) <= set(y)):
        return True
    return len(x) == 2 and x[0] == y[0] and len(y) > 1 and min(len(x[1]), len(y[-1])) == 1 and x[1][0] == y[-1][0]


def match(db: Session, b: Business) -> int:
    """Find the customers who have written a review, by the name on it. Someone who was asked counts from that day; someone who still waits and has written before (first and last name) is not asked at all.
    A name that fits two customers is left for a person to say."""
    open_ = list(db.scalars(select(C).where(C.business_id == b.id, C.status.in_(("waiting", "asked", "reminded")), C.name.is_not(None), or_(C.review_id.is_(None), C.review_id != 0))))
    if not open_:
        return 0
    used = set(db.scalars(select(C.review_id).where(C.business_id == b.id, C.review_id > 0)))
    called: dict[str, list[ReviewCustomer]] = {}  # only customers who share a word with the name on the review are compared
    for r in open_:
        for w in set(_words(r.name)):
            called.setdefault(w, []).append(r)
    n = 0
    for v in db.scalars(select(Review).where(Review.business_id == b.id, Review.author.is_not(None)).order_by(Review.review_date.desc())):
        if v.id in used:
            continue
        fits = []
        for r in {r.id: r for w in _words(v.author) for r in called.get(w, ())}.values():
            if r.status == "reviewed" or not same_name(r.name, v.author):
                continue
            if r.asked_at:
                if v.review_date and v.review_date >= r.asked_at.date() - timedelta(days=1):
                    fits.append(r)
            elif v.gone_at is None and len(_words(r.name)) > 1 and len(_words(v.author)) > 1:
                fits.append(r)
        if len(fits) == 1:
            fits[0].status, fits[0].reviewed_at, fits[0].review_id = "reviewed", v.review_at or _now(), v.id
            n += 1
    if n:
        _save(db)
    return n


# ------------------------------------------------------------------------------------------------------------------- whom to ask now
def _midnight(b: Business, back: int = 0) -> datetime:
    """The start of the business's own day, `back` days ago."""
    return datetime.combine(localtime.today(b) - timedelta(days=back), time.min, tzinfo=localtime.tz_of(b)).astimezone(timezone.utc)


def due(db: Session, b: Business, channel: str = "whatsapp") -> dict[str, list[ReviewCustomer]]:
    """ask: the ones whose turn it is, fresh orders first, as many as may still be asked today. remind: asked three days ago or more, no review yet."""
    cfg = settings(b)
    if not cfg["on"]:
        return {"ask": [], "remind": []}
    mine = (C.business_id == b.id, C.channel == channel)
    room = pace(b) - _count(db, b, C.channel == channel, C.asked_at >= _midnight(b))
    turn = or_(C.served_on.is_(None), C.served_on <= localtime.today(b) - timedelta(days=cfg["days"]))
    first = select(C).where(*mine, C.status == "waiting", turn).order_by(*TURN).limit(max(0, room))
    again = select(C).where(*mine, C.status == "asked", C.asked_at < _midnight(b, REMIND_AFTER - 1), C.asked_at >= _midnight(b, REMIND_UNTIL)).order_by(C.asked_at, C.id).limit(50)
    return {"ask": list(db.scalars(first)) if room > 0 else [], "remind": list(db.scalars(again))}


def todo(db: Session, b: Business) -> dict[str, Any] | None:
    """The next thing only a person can do for more reviews, or None."""
    if no_link(b):
        return None
    if not settings(b)["on"]:
        return {"n": 0, "text": "Switch the review requests on", "do": "Open"}
    d = due(db, b)
    if n := len(d["ask"]) + len(d["remind"]):
        return {"n": n, "text": f"{_many(n, 'customer')} to ask for a review today", "do": "Ask"}
    if not _count(db, b, C.status == "waiting") and not _count(db, b, C.consent_at >= _now() - ADD_AGAIN_AFTER):
        return {"n": 0, "text": "Add your latest customers: everyone on the list was asked" if _count(db, b) else "Add your customers, so every one of them is asked for a review", "do": "Add"}
    return None


def short_of_reviews(db: Session, b: Business) -> bool:
    from ..routers.gbp_local_seo import review_target
    return int(b.review_count or 0) < review_target(b, db) or new_reviews(db, b) < STEADY


def state(db: Session, b: Business) -> dict[str, str]:
    """How it stands this moment, for the step on the automation page."""
    if why := no_link(b):
        return {"status": "waiting", "note": why}
    if not settings(b)["on"]:
        return {"status": "ok", "note": "Review requests are switched off."}
    d = due(db, b)
    if d["ask"] or d["remind"]:
        return {"status": "waiting", "note": " and ".join(x for x in (f"{_many(len(d['ask']), 'customer')} to ask" if d["ask"] else "", f"{len(d['remind'])} to remind" if d["remind"] else "") if x) + " today."}
    if (job := todo(db, b)) and short_of_reviews(db, b):
        return {"status": "waiting", "note": f"{job['text']}."}
    asked, wrote = _count(db, b, C.asked_at.is_not(None)), _count(db, b, C.status == "reviewed", C.asked_at.is_not(None))
    return {"status": "ok", "note": "Nobody to ask today." + (f" {asked} asked so far{f', {wrote} wrote a review' if wrote else ''}." if asked else "")}


def daily(db: Session, b: Business) -> dict[str, Any]:
    """The step of the daily run: see who has written, and tell the owner whom to ask today."""
    match(db, b)
    now, job = state(db, b), todo(db, b)
    if job and settings(b)["on"] and (job["n"] or short_of_reviews(db, b)):
        _tell(db, b, job)
    db.commit()
    if now["status"] == "waiting":
        raise NotReady(now["note"])
    return {"note": now["note"]}


def _tell(db: Session, b: Business, job: dict[str, Any]) -> None:
    """One line in the bell: every day somebody is to be asked, once a week while the list is empty. An older one that was not read is brought up to date instead of adding another."""
    last = db.scalar(select(Notification).where(Notification.business_id == b.id, Notification.kind == "review_ask").order_by(Notification.created_at.desc(), Notification.id.desc()).limit(1))
    if last and autopilot._aware(last.created_at) >= (_midnight(b) if job["n"] else _now() - timedelta(days=7)):
        return
    if last is None or last.read:
        last = Notification(business_id=b.id, owner_id=b.owner_id, kind="review_ask")
        db.add(last)
    last.title, last.link, last.created_at, last.emailed = f"{job['text']}: {b.name}"[:255], LINK, _now(), False
    last.body = ("WhatsApp opens with the message ready, you press send." if job["n"] else "Paste them from Excel or add them one by one. New reviews every week help your place on Google Maps more than many at once.")
    if job["n"] and autopilot.settings(b)["approval_email"] and not db.scalar(select(Notification.id).where(Notification.business_id == b.id, Notification.kind == "autopilot", Notification.emailed.is_(True), Notification.created_at >= _midnight(b)).limit(1)):
        db.commit()  # the bell stays whatever happens to the email; on a day with items to approve, that email says it already
        last.emailed = failures.mail(failures.alerts_to(db, b), last.title, "Open the list on the phone that has the business's WhatsApp. Each message is ready, you only press send.", LINK)


# ------------------------------------------------------------------------------------------------------------------- the emails
def not_ready() -> str | None:
    """Why no email can go out from this server, or None."""
    s = get_settings()
    if not (s.smtp_host and s.smtp_from):
        return "Email is not set up on the server yet (SMTP_HOST and SMTP_FROM)."
    if any(x in s.site_url for x in PRIVATE):
        return "This server has a private address, so the link to stop the emails would not open for customers. They go out from the live website."
    return None


def _mac(what: str) -> str:
    return hmac.new(get_settings().secret_key.encode(), what.encode(), hashlib.sha256).hexdigest()[:16]


def stop_token(customer_id: int) -> str:
    return f"c{customer_id}-{_mac(f'review-stop-customer:{customer_id}')}"


def from_stop_token(db: Session, token: str) -> ReviewCustomer | ReviewRequest | None:
    """Whoever pressed the stop link in an email. Links without the c are from before the customer list."""
    m = re.fullmatch(r"(c?)(\d{1,12})-([0-9a-f]{16})", token)
    if not m or not hmac.compare_digest(_mac(f"review-stop-customer:{m[2]}" if m[1] else f"review-stop:{m[2]}"), m[3]):
        return None
    if m[1]:
        return db.get(C, int(m[2]))
    old = db.get(ReviewRequest, int(m[2]))
    return old and (db.scalar(select(C).where(C.business_id == old.business_id, C.email == old.email)) or old)


def stop(db: Session, who: ReviewCustomer | ReviewRequest) -> None:
    if isinstance(who, C):
        who.status, who.stopped_by = "stopped", "customer"
    else:
        who.status = "opted_out"
    db.commit()


def message(b: Business, r: ReviewCustomer, reminder: bool) -> tuple[str, str]:
    s, cfg = get_settings(), settings(b)
    return (f"{'Reminder: ' if reminder else ''}How was your experience with {b.name}?",
            f"{fill(b, cfg['again' if reminder else 'text'], r.name)}\n\n--\nTo stop these emails: {s.site_url}{s.api_prefix}/public/review/stop/{stop_token(r.id)}")


def _adopt(db: Session) -> None:
    """Requests from before the customer list (table review_requests) move over, with what was done for them already."""
    for o in list(db.scalars(select(ReviewRequest).where(ReviewRequest.status != "moved").limit(MAX_ROWS))):
        r = db.scalar(select(C).where(C.business_id == o.business_id, C.email == o.email))
        if r is None:
            r = C(business_id=o.business_id, email=o.email, name=o.name, channel="email", campaign="past", status={"queued": "waiting", "sent": "asked", "opted_out": "stopped"}.get(o.status, o.status),
                  consent_by=o.consent_by, consent_at=o.created_at, asked_at=o.sent_at, reminded_at=o.reminded_at, error=o.error)
            db.add(r)
        if o.status == "opted_out":
            r.status, r.stopped_by = "stopped", "customer"
        o.status = "moved"
    db.commit()


def send_due(db: Session, limit: int = PER_PASS) -> int:
    """Email the ones without a WhatsApp number whose turn it is. Each is saved as soon as it is sent, so a later failure cannot send it twice."""
    if not_ready():
        return 0
    _adopt(db)
    n = 0
    for bid in list(db.scalars(select(C.business_id).where(C.channel == "email", C.status.in_(("waiting", "asked"))).distinct().order_by(C.business_id))):
        b = db.get(Business, bid)
        if b is None or b.status == "paused" or no_link(b) or not DAYTIME[0] <= _now().astimezone(localtime.tz_of(b)).hour < DAYTIME[1]:
            continue
        match(db, b)
        d = due(db, b, "email")
        for r, reminder in [*((r, False) for r in d["ask"]), *((r, True) for r in d["remind"])]:
            if n >= limit:
                return n
            db.refresh(r)
            if r.status != ("asked" if reminder else "waiting"):
                continue  # they pressed stop, or somebody changed it, since this pass began
            subject, body = message(b, r, reminder)
            to, reply_to = r.email, b.contact_email or None
            release_connection(db)
            try:
                if not send_email(to, subject, body, reply_to=reply_to):
                    return n
            except (smtplib.SMTPRecipientsRefused, UnicodeError, ValueError):
                r.status, r.error = "failed", "This email address does not work"
                db.commit()
                continue
            except Exception as exc:  # noqa: BLE001 - the mail server is not answering: nobody is marked, everyone is tried again at the next pass
                log.warning("Review requests wait: the mail server did not take one (%s)", exc)
                return n
            if reminder:
                r.status, r.reminded_at = "reminded", _now()
            else:
                r.status, r.asked_at, r.asked_by = "asked", _now(), "email"
            db.commit()
            n += 1
    return n


# ------------------------------------------------------------------------------------------------------------------- the page
GROUPS = {"all": (), "waiting": ("waiting",), "asked": ("asked", "reminded"), "reviewed": ("reviewed",), "out": ("failed", "stopped")}


def person(b: Business, r: ReviewCustomer, kind: str | None = None) -> dict[str, Any]:
    """One customer for the page. With `kind` (ask, remind) also the message, and the link that opens WhatsApp with it."""
    cfg = settings(b)
    out = {"id": r.id, "name": r.name, "phone": shown(r.phone), "email": r.email, "note": r.note, "served_on": _iso(r.served_on), "campaign": r.campaign, "channel": r.channel, "status": r.status, "error": r.error,
           "asked_at": _iso(r.asked_at), "asked_by": r.asked_by, "reminded_at": _iso(r.reminded_at), "reviewed_at": _iso(r.reviewed_at), "by_name": bool(r.review_id), "stopped_by": r.stopped_by,
           "turn": _iso(r.served_on + timedelta(days=cfg["days"])) if r.status == "waiting" and r.served_on and r.campaign == "order" else None}
    if kind:
        text = fill(b, cfg["text" if kind == "ask" else "again"], r.name)
        out |= {"kind": kind, "text": text, "wa": f"https://wa.me/{r.phone}?text={quote(text, safe='')}"}
    return out


def _askable(b: Business, r: ReviewCustomer) -> str | None:
    """Someone who still waits can be asked out of turn, but not before the order is finished."""
    ok = r.status == "waiting" and r.channel == "whatsapp" and r.phone and (r.served_on is None or r.served_on <= localtime.today(b)) and settings(b)["on"] and not no_link(b)
    return "ask" if ok else None


def one(b: Business, r: ReviewCustomer) -> dict[str, Any]:
    return person(b, r, _askable(b, r))


def customers(db: Session, b: Business, show: str = "all", q: str = "", limit: int = 25, offset: int = 0) -> list[dict[str, Any]]:
    where = [C.business_id == b.id]
    if GROUPS.get(show):
        where.append(C.status.in_(GROUPS[show]))
    if q := " ".join(q.split()):
        like = "%" + re.sub(r"([\\%_])", r"\\\1", q.lower()) + "%"
        digits = re.sub(r"\D", "", q).lstrip("0")
        where.append(or_(func.lower(C.name).like(like, escape="\\"), func.lower(C.note).like(like, escape="\\"), C.email.like(like, escape="\\"), *([C.phone.like(f"%{digits}%")] if len(digits) > 3 else [])))
    order = TURN if show == "waiting" else (func.coalesce(C.asked_at, C.created_at).desc(), C.id.desc())
    return [one(b, r) for r in db.scalars(select(C).where(*where).order_by(*order).limit(limit).offset(offset))]


def results(db: Session, b: Business, weeks: int = 8) -> dict[str, Any]:
    """What came of it: how many were asked and wrote in each campaign, and week by week."""
    by: dict[str, dict[str, int]] = {k: {"asked": 0, "wrote": 0} for k in ("order", "past")}
    for camp, status, n in db.execute(select(C.campaign, C.status, func.count(C.id)).where(C.business_id == b.id, C.asked_at.is_not(None)).group_by(C.campaign, C.status)):
        by[camp]["asked"] += n
        by[camp]["wrote"] += n if status == "reviewed" else 0
    first = db.scalar(select(func.min(C.asked_at)).where(C.business_id == b.id))
    tz, today = localtime.tz_of(b), localtime.today(b)
    start = today - timedelta(days=today.weekday() + 7 * (weeks - 1))
    asked, new = [0] * weeks, [0] * weeks
    for at in db.scalars(select(C.asked_at).where(C.business_id == b.id, C.asked_at >= _midnight(b, (today - start).days))):
        asked[(at.astimezone(tz).date() - start).days // 7] += 1
    for day in db.scalars(select(Review.review_date).where(Review.business_id == b.id, Review.gone_at.is_(None), Review.review_date.between(start, today))):
        new[(day - start).days // 7] += 1
    since = db.scalar(select(func.count(Review.id)).where(Review.business_id == b.id, Review.gone_at.is_(None), Review.review_date >= first.astimezone(tz).date())) or 0 if first else 0
    wrote = sum(x["wrote"] for x in by.values())
    return {"campaigns": [{"key": k, **v} for k, v in by.items()], "asked": sum(x["asked"] for x in by.values()), "wrote": wrote, "since": _iso(first), "others": max(0, since - wrote),
            "weeks": [{"start": _iso(start + timedelta(days=7 * i)), "asked": asked[i], "reviews": new[i]} for i in range(weeks)]}


def view(db: Session, b: Business) -> dict[str, Any]:
    from ..routers.gbp_local_seo import review_target
    match(db, b)
    cfg, d = settings(b), due(db, b)
    mine = [person(b, r, kind) for kind in ("ask", "remind") for r in d[kind]]
    by = dict(db.execute(select(C.status, func.count(C.id)).where(C.business_id == b.id).group_by(C.status)).all())
    start = _midnight(b)
    done = db.scalars(select(C).where(C.business_id == b.id, C.channel == "whatsapp", or_(C.asked_at >= start, C.reminded_at >= start), C.status.in_(("asked", "reminded"))).order_by(func.coalesce(C.reminded_at, C.asked_at).desc()))
    later = _count(db, b, C.channel == "whatsapp", C.status == "waiting") - len(d["ask"])
    upto = localtime.today(b) - timedelta(days=cfg["days"])
    backlog = _count(db, b, C.channel == "whatsapp", C.status == "waiting", or_(C.served_on.is_(None), C.served_on <= upto)) - len(d["ask"])
    soon = db.scalar(select(func.min(C.served_on)).where(C.business_id == b.id, C.channel == "whatsapp", C.status == "waiting", C.served_on > upto))
    count, custom = int(b.review_count or 0), (b.track_config or {}).get("review_ask") or {}
    return {"on": cfg["on"], "problem": no_link(b), "pace": pace(b), "days": cfg["days"], "text": cfg["text"], "again": cfg["again"], "own_text": bool(custom.get("text") or custom.get("again")),
            "ready_texts": [{"language": k, "text": v[0], "again": v[1]} for k, v in TEXTS.items()], "today": mine, "done": [person(b, r) for r in done], "later": later,
            "next": _iso(localtime.today(b) + timedelta(days=1)) if backlog > 0 else _iso(soon + timedelta(days=cfg["days"])) if soon else None,
            "email": {"waiting": _count(db, b, C.channel == "email", C.status == "waiting"), "problem": not_ready()},
            "counts": {k: sum(n for s, n in by.items() if not v or s in v) for k, v in GROUPS.items()},
            "goal": {"now": count, "aim": review_target(b, db), "first": FIRST_AIM, "new": new_reviews(db, b), "steady": STEADY}, "results": results(db, b)}


def asked_between(db: Session, b: Business, start: datetime, end: datetime) -> int:
    """How many customers were asked in these days, for the monthly report."""
    return _count(db, b, C.asked_at >= start, C.asked_at <= end)
