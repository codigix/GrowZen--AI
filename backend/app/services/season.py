"""The festivals and wedding season of a year, for businesses that rent or hire out clothes: which coming posts are about them.

The whole year is kept here, and each month is switched on by a person (`season_months`); a month that is off is only stored. A festival post takes one of the usual posting days, it is never an extra one.
Dates were compared with published 2027 calendars. Regional calendars differ by a day and Eid follows the moon, so a post names the festival and never its date.
`wear` and `plan` are notes for the owner: they are never given to the writer, who may only speak of products the business really has."""
import logging
import re
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AgentTask, Business, Notification
from . import autopilot, localtime
from .activity import log

logger = logging.getLogger(__name__)
CLOTHES = re.compile(r"\b(cloth\w*|dress\w*|costume\w*|tuxedo\w*|formal wear|bridal|lehenga\w*|saree\w*|sherwani\w*|garment\w*|outfit\w*)\b", re.I)
RENT = re.compile(r"\b(rent\w*|hire)\b", re.I)
LOOK = 45          # days past the planned month that are looked at, so a festival's own day is not given to another post first
APART = 5          # days between the two posts of a big festival
TELL = 5           # days before promotion starts that the owner is asked about an offer
BIG = ("peak", "high")


def _f(key: str, name: str, start: str, end: str, promote: str, level: str, wear: str, plan: str, words: tuple[str, ...], note: str = "") -> dict[str, Any]:
    return {"key": f"{key}-2027", "name": name, "start": date.fromisoformat(f"2027-{start}"), "end": date.fromisoformat(f"2027-{end}"), "promote": date.fromisoformat(f"2027-{promote}"),
            "level": level, "wear": wear, "plan": plan, "words": words, "note": note}


MOON = "The date follows the moon."
FESTIVALS = [
    _f("makar-sankranti", "Makar Sankranti", "01-15", "01-15", "01-02", "high", "Black and indigo sarees, silk kurtas", "Wedding season opens the same day", ("sankranti",), "Most calendars say 15 January, some 14."),
    _f("republic-day", "Republic Day", "01-26", "01-26", "01-15", "moderate", "Tricolour ethnic wear, bandhgalas, Indo-western", "Also a wedding date", ("republic day",)),
    _f("shiv-jayanti", "Shivaji Maharaj Jayanti", "02-19", "02-19", "02-01", "high", "Nauvari sarees, traditional menswear, phetas", "Group and cultural bookings", ("shivaji", "shiv jayanti")),
    _f("maha-shivaratri", "Maha Shivaratri", "03-06", "03-06", "02-24", "moderate", "Simple ethnic sets, kurtas", "Runs beside early March weddings", ("shivaratri", "shivratri")),
    _f("eid", "Eid", "03-10", "03-10", "02-20", "high", "Shararas, anarkalis, sherwanis", "Keep a day spare for the moon", ("eid",), MOON),
    _f("holi", "Holi", "03-22", "03-22", "03-10", "high", "Whites, cotton sets that wash easily", "Keep silks away from colour", ("holi",)),
    _f("rang-panchami", "Rang Panchami", "03-27", "03-27", "03-23", "moderate", "Whites, cotton sets that wash easily", "Keep silks away from colour", ("rang panchami",)),
    _f("good-friday", "Good Friday weekend", "03-26", "03-28", "03-12", "moderate", "Resort wear, holiday dresses", "Long weekend", ("good friday", "long weekend")),
    _f("gudi-padwa", "Gudi Padwa", "04-07", "04-07", "03-24", "peak", "Paithani and silk sarees, kurtas", "Last outstation courier 2 April", ("gudi padwa",)),
    _f("ram-navami", "Ram Navami", "04-15", "04-15", "04-08", "moderate", "Kurtas, sarees, daytime wear", "Leads into weddings from 18 April", ("ram navami",)),
    _f("mahavir-jayanti", "Mahavir Jayanti", "04-19", "04-19", "04-10", "moderate", "Simple ethnic and daytime wear", "Overlaps wedding dates", ("mahavir",)),
    _f("maharashtra-day", "Maharashtra Day", "05-01", "05-01", "04-20", "moderate", "Traditional sarees, kurtas", "Societies, schools and groups", ("maharashtra day",)),
    _f("akshaya-tritiya", "Akshaya Tritiya", "05-09", "05-09", "04-09", "peak", "Bridal lehengas, heavy sarees, sherwanis", "Ask for bookings 30 days ahead", ("akshaya",)),
    _f("bakrid", "Bakrid", "05-17", "05-17", "05-03", "high", "Shararas, kurtas, evening wear", "Overlaps the busiest wedding weeks", ("bakrid", "eid"), MOON),
    _f("independence-day", "Independence Day", "08-15", "08-15", "08-01", "moderate", "Ethnic fusion, family wear", "Good for engagement outfits too", ("independence day",)),
    _f("raksha-bandhan", "Raksha Bandhan", "08-17", "08-17", "08-03", "high", "Ethnic sets for brothers and sisters", "", ("raksha bandhan", "rakhi")),
    _f("janmashtami", "Janmashtami", "08-25", "08-25", "08-05", "high", "Radha and Krishna costumes, ethnic wear", "Costume bookings from 5 August", ("janmashtami",), "Some calendars say 24 August."),
    _f("ganesh-chaturthi", "Ganesh Chaturthi", "09-04", "09-14", "08-18", "peak", "Paithani and Nauvari sarees, silk kurtas, family sets", "Last courier 3 to 4 days before", ("ganesh", "ganpati", "ganeshotsav")),
    _f("navratri", "Navratri", "09-30", "10-08", "09-18", "peak", "Chaniya cholis, mirror-work lehengas", "Clean and return stock by 14 October", ("navratri",)),
    _f("dussehra", "Dussehra", "10-09", "10-09", "10-01", "high", "Lehengas, sarees, bandhgalas", "", ("dussehra", "dasara")),
    _f("karwa-chauth", "Karwa Chauth", "10-18", "10-18", "10-08", "moderate", "Red sarees and lehengas", "", ("karwa chauth",), "Some calendars say 19 October."),
    _f("diwali", "Diwali", "10-29", "10-31", "10-01", "peak", "Lehengas, sarees, bandhgalas, party wear", "Last outstation dispatch 23 October", ("diwali",)),
    _f("guru-nanak-jayanti", "Guru Nanak Jayanti", "11-14", "11-14", "11-04", "moderate", "Punjabi suits, bandhgalas, family wear", "Beside mid-November weddings", ("guru nanak", "gurpurab")),
    _f("new-year", "Christmas and New Year", "12-25", "12-31", "12-10", "peak", "Gowns, sequins, blazers, party dresses", "Party wear once weddings pause", ("christmas", "new year")),
]
WEDDINGS = {1: (15, 18, 19, 20, 24, 26, 27, 30, 31), 2: (2, 3, 9, 10, 11, 14, 15, 21, 22, 25, 26, 27, 28), 3: (1, 2, 3, 4, 9, 10, 14), 4: (18, 19, 21, 23, 24, 25, 26, 27, 28),
            5: (4, 7, 8, 9, *range(13, 26), 30, 31), 6: (1, 5, 9, 10, 11, 12, 13, 15, 16, 17, 19, 20, 21, 26, 27, 28), 7: (1, 7, 8, 9, 11, 12), 8: (), 9: (), 10: (),
            11: (10, 11, 15, 16, 20, 21, 23, 24, 25, 26, 29), 12: (2, 7, 8, 9, 12, 13, 14)}
# One post a week is about these. Each theme is something to help with, never a claim.
WEDDING = ("what wedding guests can wear to each function", "how to choose a wedding outfit that suits the time of day and the place", "what family members can wear so they look good together in photos", "what to check when you try a wedding outfit before the day")
SHOOT = ("outfits that look good in a pre-wedding photo shoot", "how to choose colours for a couple's photo shoot")
PERIODS = [("wedding", "Wedding season", date(2027, 1, 15), date(2027, 3, 14), WEDDING), ("wedding", "Wedding season", date(2027, 4, 18), date(2027, 7, 12), WEDDING),
           ("shoot", "Pre-wedding shoots", date(2027, 7, 13), date(2027, 8, 31), SHOOT), ("wedding", "Wedding season", date(2027, 11, 10), date(2027, 12, 14), WEDDING)]
MONTHS = [f"2027-{m:02d}" for m in range(1, 13)]
_DATED = re.compile(r"\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?\b", re.I)


def applies(b: Business) -> bool:
    words = " ".join([b.primary_category or "", *[str(c.get("name") if isinstance(c, dict) else c) for c in (b.secondary_categories or [])]])
    return bool(CLOTHES.search(words) and RENT.search(words))


def _month(d: date) -> str:
    return f"{d:%Y-%m}"


def months(b: Business) -> set[str]:
    """The months a person wants festival posts in."""
    return set(autopilot.settings(b)["season_months"]) & set(MONTHS) if applies(b) else set()


def festivals(b: Business) -> list[dict[str, Any]]:
    on = months(b)
    return [f for f in FESTIVALS if _month(f["start"]) in on]


def _cards(db: Session, b: Business) -> list[AgentTask]:
    return list(db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post")).all())


def _marks(cards: list[AgentTask]) -> set[tuple[str, str]]:
    """What is written already. A post a person turned down counts: it is not written again."""
    return {(s["key"], s["part"]) for t in cards if (s := (t.detail or {}).get("season"))}


def _week(d: date) -> str:
    y, w, _ = d.isocalendar()
    return f"{y}-w{w:02d}"


def _period(d: date, on: set[str]) -> tuple | None:
    return next((p for p in PERIODS if p[2] <= d <= p[3] and _month(d) in on), None)


def plan(db: Session, b: Business, free: list[datetime]) -> dict[datetime, dict[str, Any]]:
    """Which of the free posting times are for a festival or the wedding season. A festival has its post on the last free day before it, a big one also one when its promotion starts."""
    on = months(b)
    if not on or not free:
        return {}
    zone, have = localtime.tz_of(b), _marks(_cards(db, b))
    day = {s: s.astimezone(zone).date() for s in free}
    out: dict[datetime, dict[str, Any]] = {}
    for f in sorted(festivals(b), key=lambda x: x["start"]):
        open_ = [s for s in free if s not in out and f["promote"] <= day[s] < f["start"]]
        entry = {"key": f["key"], "name": f["name"], "words": f["words"], "until": f["start"].isoformat(), "theme": f"what to wear for {f['name']} and how to book it in time"}
        last = open_[-1] if open_ and (f["key"], "last") not in have else None
        if last:
            out[last] = {**entry, "part": "last"}
        if f["level"] in BIG and (f["key"], "first") not in have and open_ and (f["start"] - day[open_[0]]).days > APART and (last is None or (day[last] - day[open_[0]]).days >= APART):
            out[open_[0]] = {**entry, "part": "first", "theme": f"getting ready early for {f['name']}: how to choose an outfit"}
    weeks = {part for key, part in have if key in ("wedding", "shoot")}
    for s in free:
        p = _period(day[s], on)
        if s in out or p is None or _week(day[s]) in weeks:
            continue
        weeks.add(_week(day[s]))
        out[s] = {"key": p[0], "part": _week(day[s]), "name": p[1], "words": (), "until": p[3].isoformat(), "theme": p[4][day[s].isocalendar()[1] % len(p[4])]}
    return out


def line(x: dict[str, Any] | None) -> str:
    """What the writer is told about it."""
    if not x:
        return ""
    about = f"The post is for {x['name']}: name it in the title and in the text. " if x["words"] else f"The post is for the {x['name'].lower()}. "
    return f" {about}Never give a date or a number of days for it, never greet on behalf of a faith, and never say the business has clothes that are not in the facts."


def misses(x: dict[str, Any] | None, title: str, body: str) -> str | None:
    """Why this text is not the post that was asked for."""
    if not x:
        return None
    both = f"{title} {body}"
    if x["words"] and not any(w in both.lower() for w in x["words"]):
        return f"The text did not speak of {x['name']}."
    return f"The text gave a date for {x['name']}." if _DATED.search(both) else None


def names(x: dict[str, Any] | None, title: str) -> bool:
    return not x or not x["words"] or any(w in title.lower() for w in x["words"])


def mark(x: dict[str, Any]) -> dict[str, Any]:
    return {k: list(v) if isinstance(v, tuple) else v for k, v in x.items() if k != "theme"}


def over(detail: dict[str, Any] | None, day: date) -> bool:
    """On that day the festival of this post is past."""
    until = ((detail or {}).get("season") or {}).get("until")
    return bool(until) and day > date.fromisoformat(until)


def make_room(db: Session, b: Business) -> int:
    """A month switched on after its days were filled: an ordinary post the app wrote and approved by itself gives its day to the festival and goes out on the next free one. A post a person approved, changed or moved stays."""
    from .auto_publish import PREFIX
    st = autopilot.settings(b)
    on = months(b)
    if not on or not st["posts_per_week"] or not st["post_days"]:
        return 0
    zone, today = localtime.tz_of(b), localtime.today(b)
    edge, moved = today + timedelta(days=autopilot.AHEAD), 0
    wanted = [(f["key"], "last", max(f["promote"], today + timedelta(days=1)), f["start"] - timedelta(days=1)) for f in festivals(b)]
    monday = today - timedelta(days=today.weekday())
    for i in range(1, autopilot.AHEAD // 7 + 1):  # whole weeks ahead only
        first = monday + timedelta(days=7 * i)
        days = [d for d in (first + timedelta(days=n) for n in range(7)) if _period(d, on)]
        if days:
            wanted.append((_period(days[0], on)[0], _week(first), days[0], days[-1]))
    for key, part, first, until in wanted:
        cards = _cards(db, b)
        have = _marks(cards)
        if (key, part) in have or until < first or until >= edge:
            continue
        taken = {(t.detail or {}).get("publish_at") for t in cards if t.status in ("pending", "scheduled")} - {None}
        slots = autopilot._free_slots(b, st["post_days"], st["post_time"], 99, taken, horizon=autopilot.AHEAD + LOOK, per_week=int(st["posts_per_week"]), weeks=autopilot._by_week(db, b, "gbp_post"))
        if any(first <= s.astimezone(zone).date() <= until for s in slots):
            continue
        rows = []
        for t in cards:
            d, at = t.detail or {}, autopilot.parse_when((t.detail or {}).get("publish_at"))
            if t.status == "scheduled" and d.get("auto") and str(t.decided_by or "").startswith(PREFIX) and d.get("source") == "autopilot" and not d.get("season") and at and first <= at.astimezone(zone).date() <= until:
                rows.append((at, t))
        if not rows:
            continue
        t = max(rows, key=lambda x: x[0])[1]
        later = next((s for s in slots if s.astimezone(zone).date() > until), None)
        if later is None:
            continue
        who = t.decided_by
        try:
            autopilot.reschedule(db, b, t, who, later)
        except autopilot.AutopilotError as exc:
            db.rollback()
            logger.warning("Post card %s could not give its day to %s: %s", t.id, key, exc)
            continue
        t.detail = {**t.detail, "auto": True}
        db.commit()
        moved += 1
    return moved


def remind(db: Session, b: Business) -> int:
    """Shortly before a festival's promotion starts: is there an offer for it? Once for each festival."""
    from . import post_offers
    today, n = localtime.today(b), 0
    offers = [x["name"].lower() for x in post_offers.saved(b) if x["ends_on"] >= today.isoformat()]
    for f in festivals(b):
        if not f["promote"] - timedelta(days=TELL) <= today < f["start"] - timedelta(days=1) or any(w in o for w in f["words"] for o in offers):
            continue
        title = f"{f['name']} {f['start']:%Y}: any offer? {b.name}"[:255]
        if db.scalar(select(Notification.id).where(Notification.business_id == b.id, Notification.title == title).limit(1)):
            continue
        db.add(Notification(business_id=b.id, owner_id=b.owner_id, kind="autopilot", title=title, body="Its post is written by itself, without a discount. If you have one, add it here: the festival and the dates are filled in.",
                            link=f"/gmb-automation?tab=settings&open=offer&festival={f['key']}"))
        n += 1
    db.commit()
    return n


def switch(db: Session, b: Business, month: str, on: bool, actor: str) -> None:
    now = set(autopilot.settings(b)["season_months"]) & set(MONTHS)
    b.autopilot = {**autopilot.settings(b), "season_months": sorted(now | {month} if on else now - {month})}
    db.add(b)
    log(db, actor, "season_month", b.id, month=month, on=on)
    db.commit()


def view(db: Session, b: Business) -> dict[str, Any]:
    """The year for the settings page, from this month on."""
    if not applies(b):
        return {"applies": False, "months": []}
    on, today = months(b), localtime.today(b)
    posts: dict[str, list[dict[str, Any]]] = {}
    for t in _cards(db, b):
        s = (t.detail or {}).get("season")
        if s and t.status in ("pending", "scheduled", "applied", "failed"):
            posts.setdefault(s["key"], []).append({"id": t.id, "status": t.status, "at": t.detail.get("publish_at")})
    rows = []
    for m in MONTHS:
        if m < _month(today):
            continue
        n = int(m[-2:])
        rows.append({"month": m, "label": f"{date(2027, n, 1):%B %Y}", "on": m in on, "weddings": len(WEDDINGS[n]),
                     "festivals": [{"key": f["key"], "name": f["name"], "start": f["start"].isoformat(), "end": f["end"].isoformat(), "promote": f["promote"].isoformat(), "level": f["level"], "wear": f["wear"], "plan": f["plan"], "note": f["note"],
                                    "past": f["end"] < today, "posts": posts.get(f["key"], [])} for f in sorted((x for x in FESTIVALS if _month(x["start"]) == m), key=lambda x: x["start"])]})
    return {"applies": True, "months": rows}


def on_days(b: Business, first: date, last: date) -> dict[date, str]:
    """The festivals of the months that are on, for the calendar."""
    out: dict[date, str] = {}
    for f in festivals(b):
        d = max(f["start"], first)
        while d <= min(f["end"], last):
            out.setdefault(d, f["name"])
            d += timedelta(days=1)
    return out
