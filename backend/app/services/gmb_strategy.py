"""Being found on Google in the areas a business wants customers from: where it stands there, what moves its position, and what is worked on next.

Google orders local results by how well a profile fits the search, how near the business is, and how well known it is. So what helps depends on how far an area is:
  near   up to 3 km   the profile itself and a steady flow of reviews decide
  next   up to 10 km  it takes more reviews than the businesses there have, and a website that names the area
  far    further out  Maps shows the businesses there first: a blog in the normal results, or Google Ads
Every week each area is looked at from its own centre for the same few searches (one paid Places request each: at most MAX_AREAS x MAX_SEARCHES). The area worked on is the nearest one that is not won yet:
the posts name it, and the profile text names the areas within reach. Listing an area on the profile does not move the position by itself.

The choices are kept in `Business.track_config`: area_ids and area_searches (chosen by a person), area_auto (the searches picked by itself, kept so the weeks can be compared), areas_offered (areas added
by itself once, so a removed one stays away), areas_lost (names the map does not know), areas_changed and confirmed. The positions are AreaRank rows; who is ahead is in the step's ActivityLog row. Nothing here writes to Google."""
import logging
import math
import re
import statistics
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import release_connection
from ..models import ActivityLog, AgentTask, AreaRank, Business, InsightDay, Keyword, Notification, RankArea, Review, ReviewRequest
from . import autopilot

logger = logging.getLogger("seo.gmb_strategy")
MAX_AREAS, MAX_SEARCHES, MAX_SAVED = 5, 3, 15
NEAR_KM, NEXT_KM = 3.0, 10.0
RADIUS_M = 3000.0  # the Maps view the search is made from: around the area's centre
FRESH = timedelta(days=9)
SAME_DAY = timedelta(hours=12)  # asked again sooner, Google gives the same answer and it is paid for twice
WEEKLY = timedelta(days=6)
STEADY = 4  # new reviews in 30 days: one a week
WAY = {"near": "Profile and reviews", "next": "Reviews and website", "far": "Blog or Google Ads"}


class NotReady(RuntimeError):
    """The step cannot run yet and a person has to do something first (not a failure)."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _many(n: int, one: str, more: str | None = None) -> str:
    return f"{n} {one if n == 1 else more or one + 's'}"


def _and(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}" if names else ""


def _words(text: Any) -> list[str]:
    from ..routers.gbp_local_seo import _words as split
    return split(str(text or ""))


# ------------------------------------------------------------------------------------------------------------------- the choices
def config(b: Business) -> dict[str, Any]:
    c = getattr(b, "track_config", None) or {}
    return {"area_ids": list(c.get("area_ids") or []), "searches": list(c.get("area_searches") or []), "auto": list(c.get("area_auto") or []), "offered": list(c.get("areas_offered") or []),
            "lost": list(c.get("areas_lost") or []), "changed": c.get("areas_changed"), "confirmed": list(c.get("confirmed") or [])}


def keep(b: Business, **changes: Any) -> None:
    b.track_config = {**(b.track_config or {}), **changes}


def save(db: Session, b: Business, area_ids: list[int] | None = None, words: list[str] | None = None, confirm: str | None = None) -> None:
    """What a person chose. An empty list goes back to choosing by itself. A new choice is read at the next daily run."""
    if area_ids is not None:
        have = {a["id"] for a in saved(db, b)}
        picked = [i for i in dict.fromkeys(area_ids) if i in have]
        if len(picked) > MAX_AREAS:
            raise ValueError(f"Choose up to {MAX_AREAS} areas: each one is {MAX_SEARCHES} paid Google Maps requests a week.")
        keep(b, area_ids=picked, areas_changed=_now().isoformat())
    if words is not None:
        clean = [w for w in dict.fromkeys(place_free(b, w)[:80].lower() for w in words) if len(w) > 1]
        if words and not clean:
            raise ValueError("Write what a customer would type, without the place: each area is searched from its own centre.")
        keep(b, area_searches=clean[:MAX_SEARCHES], areas_changed=_now().isoformat(), **({} if clean else {"area_auto": []}))
    if confirm == "areas":  # the areas the map does not know are left out
        keep(b, areas_lost=[])
    elif confirm:
        keep(b, confirmed=sorted({*config(b)["confirmed"], confirm}))


# ------------------------------------------------------------------------------------------------------------------- the areas
def short(name: Any) -> str:
    """"baner, pune" -> "Baner", "pcmc" -> "PCMC"."""
    s = " ".join(str(name or "").split(",")[0].split())
    return s if s != s.lower() else s.title() if re.search(r"[aeiou]", s) else s.upper()


def key(name: Any) -> str:
    """One place, however it is written: "Loni Kand" and "Lonikand", "Pimpri-Chinchwad" and "PCMC"."""
    words = _words(short(name))
    return "pcmc" if "pcmc" in words else "".join(words)


_ROAD = re.compile(r"\b(?:rd|road|marg|highway|hwy|street|lane|path|bypass|expressway)\b\.?|\bst\.?\s*$", re.I)
_BY = re.compile(r"^\W*(?:near|nr|opp|opposite|behind|beside|besides|next to|in front of|close to|off)\b", re.I)


def is_home(b: Business, name: Any) -> bool:
    """The business's own address is in this place, so a text may say it is there. A road or a landmark named after another place does not count: a shop on “Kesnand Rd, Wagholi” is in Wagholi."""
    words, where = set(_words(short(name))), f"{b.address or ''}, {b.area or ''}"
    if not _ROAD.search(short(name)):
        where = " ".join(_ROAD.split(p)[-1] for p in where.split(",") if not _BY.match(p))
    return bool(words) and words <= set(_words(f"{where} {b.city or ''}"))


def _km(b: Business, lat: float, lng: float) -> float | None:
    from ..competitors.service import distance_m
    return None if b.lat is None or b.lng is None else distance_m(b.lat, b.lng, lat, lng) / 1000


def ring(km: float | None) -> str | None:
    return None if km is None else "near" if round(km, 1) <= NEAR_KM else "next" if round(km, 1) <= NEXT_KM else "far"  # by the distance that is shown


def saved(db: Session, b: Business) -> list[dict[str, Any]]:
    """The saved areas, nearest first, the same place once."""
    out: dict[str, dict[str, Any]] = {}
    for a in db.scalars(select(RankArea).where(RankArea.business_id == b.id).order_by(RankArea.id)):
        km = _km(b, a.lat, a.lng)
        out.setdefault(key(a.name) or str(a.id), {"id": a.id, "name": short(a.name), "lat": a.lat, "lng": a.lng, "km": None if km is None else round(km, 1), "ring": ring(km), "home": is_home(b, a.name)})
    return sorted(out.values(), key=lambda a: (a["km"] is None, a["km"] or 0, a["id"]))


def chosen(b: Business, every: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The areas looked at every week: the ones a person picked, else the nearest."""
    ids = config(b)["area_ids"]
    return ([a for a in every if a["id"] in ids] or every)[:MAX_AREAS]


def spot(b: Business, name: str) -> dict[str, Any] | None:
    """An area on the map: the first match within reach of the business, else the nearest one. A place with the same name in another state is not meant.
    A village can be spelled differently on the map ("Lonikand" is "Loni kand" there): the postal code Google puts behind the name finds it too."""
    from . import suggest
    code = re.search(r"\b\d{5,6}\b", name)
    for q in (name.split(",")[0].strip(), code.group() if code else ""):
        found = suggest.areas(q, b.country or "IN", (b.city or "").strip()) if q else []
        by = [(_km(b, f["lat"], f["lng"]) or 0, f) for f in found]
        if at := next((f for km, f in by if km <= 60), None) or next((f for km, f in sorted(by, key=lambda x: x[0]) if km <= 150), None):
            return at
    return None


def add_missing(db: Session, b: Business) -> list[str]:
    """Add the target areas and Google service areas that are not in the list yet, each looked up on the map. Once: an area a person removes does not come back.
    A name the map does not know is kept in `areas_lost`, so the page can say so."""
    from ..routers.area_ranks import _seed_names
    rows = list(db.scalars(select(RankArea).where(RankArea.business_id == b.id)))
    have, offered = {key(r.name) for r in rows}, set(config(b)["offered"])
    names = [n for n in _seed_names(b) if key(n) and len(short(n)) <= 40]  # longer is an address, not an area
    added: list[str] = []
    lost: list[str] = []
    for name in names:
        k = key(name)
        if k in have or k in offered or len(rows) + len(added) >= MAX_SAVED:
            continue
        try:
            at = spot(b, name)
        except Exception:  # noqa: BLE001 - the map service did not answer: tried again next time
            logger.info("Area %s of project %s was not looked up", name, b.id, exc_info=True)
            continue
        offered.add(k)
        if at:
            db.add(RankArea(business_id=b.id, name=name[:120], lat=at["lat"], lng=at["lng"], source="project"))
            have.add(k)
            added.append(short(name))
        else:
            lost.append(short(name))
    keep(b, areas_seeded=True, areas_offered=sorted(offered | (have & {key(n) for n in names})), areas_lost=[*dict.fromkeys([*config(b)["lost"], *lost])])
    db.commit()
    return added


# ------------------------------------------------------------------------------------------------------------------- the searches
def place_free(b: Business, text: Any, extra: Any = ()) -> str:
    """A search without its place and without "near me": it is made from each area's own centre, and a place in it would pull the answer there."""
    from ..routers.gbp_local_seo import _stem
    from .post_plan import clean
    names = [b.city, b.area if len(b.area or "") <= 40 else "", *(b.target_areas or []), *[p.get("name") for p in (b.service_area_places or []) if isinstance(p, dict)]]
    places = {_stem(w) for x in names for w in re.findall(r"[^\W_]+", str(x or "").lower())} | set(_words(b.city)) | set(extra)
    out = [w for w in clean(text).split() if not ((parts := re.findall(r"[^\W_]+", w.lower())) and all(_stem(p) in places for p in parts))]
    return clean(" ".join(out))


def ideas(db: Session, b: Business, count: int) -> list[str]:
    """Searches worth being found for, best first: followed, then really made on Google, then from the services. Each says something different, without a place in it.
    Google hides small numbers, so what turns up in more of the searches counts as asked for more often. A single word is too general when longer searches hold it ("rental shop"), not when it is a service of its own ("seo agency")."""
    from ..routers.gbp_local_seo import keyword_plan
    from .post_plan import own
    order = {"tracked": 0, "google": 1, "looked_up": 2, "idea": 3}
    rows = [r for r in own(b, keyword_plan(b, db)["rows"]) if r["service_words"]]
    meant = [set(r["service_words"]) for r in rows]
    rows.sort(key=lambda r: (len(w := set(r["service_words"])) < 2 and any(w < m for m in meant), order.get(r["group"], 9), -(r.get("impressions") or 0), -sum(w <= m for m in meant), len(r["keyword"])))
    out: list[str] = []
    said: list[set[str]] = []
    for r in rows:
        text, words = place_free(b, r["keyword"], r["place_words"]), set(r["service_words"])
        if not text or any(words <= s or s <= words for s in said):
            continue  # the same search in other words
        out.append(text)
        said.append(words)
        if len(out) == count:
            break
    return out


def searches(db: Session, b: Business) -> tuple[list[str], bool]:
    """(the searches, whether they were picked by itself)"""
    c = config(b)
    return (c["searches"][:MAX_SEARCHES], False) if c["searches"] else (c["auto"][:MAX_SEARCHES] or ideas(db, b, MAX_SEARCHES), True)


# ------------------------------------------------------------------------------------------------------------------- reading the positions (the weekly step)
def _readings(db: Session, b: Business, ids: list[int], words: list[str]) -> dict[tuple[int, str], dict[str, Any]]:
    """The newest position of every area and search, with the one from at least five days before it."""
    out: dict[tuple[int, str], dict[str, Any]] = {}
    if not ids or not words:
        return out
    for r in db.scalars(select(AreaRank).where(AreaRank.business_id == b.id, AreaRank.area_id.in_(ids), func.lower(AreaRank.keyword).in_(words)).order_by(AreaRank.created_at.desc(), AreaRank.id.desc()).limit(3000)):
        k, at = (r.area_id, " ".join(r.keyword.lower().split())), autopilot._aware(r.created_at)
        if k not in out:
            out[k] = {"rank": r.rank, "at": at, "top": r.top or [], "before": None}
        elif out[k]["before"] is None and at <= out[k]["at"] - timedelta(days=5):
            out[k]["before"] = {"rank": r.rank, "at": at}
    return out


def measure(db: Session, b: Business, say: Callable[..., None] = lambda *a: None, by_hand: bool = True) -> dict[str, Any]:
    """Look at Google Maps from the centre of every chosen area. An automatic run reads what is a week old, so after a broken run only the rest is read (and paid for)."""
    from ..competitors import service
    from . import countries
    from .providers.google import same_place
    if not service.competitors_enabled():
        raise NotReady("Google Maps results are not set up on the server (GOOGLE_PLACES_API_KEY).")
    say("Finding your areas on the map")
    add_missing(db, b)
    picked = chosen(b, saved(db, b))
    if not picked:
        raise NotReady("Add the areas you want customers from. Their positions are then read every week.")
    words, auto = searches(db, b)
    if not words:
        raise NotReady("Add the category and services first, so there is something to search for.")
    if auto and config(b)["auto"] != words:
        keep(b, area_auto=words)
        db.commit()
    old, now, again = _readings(db, b, [a["id"] for a in picked], words), _now(), SAME_DAY if by_hand else WEEKLY
    todo = [(a, w) for a in picked for w in words if (a["id"], w) not in old or now - old[(a["id"], w)]["at"] > again]
    region, bid = countries.of(b) or "IN", b.id
    release_connection(db)  # each search takes a second: no database connection is held while they run
    cells, broken = [], None
    for i, (a, w) in enumerate(todo, 1):
        say(f"Looking at “{w}” from {a['name']}", i, len(todo))
        try:
            places = service.places_search(w, region, a["lat"], a["lng"], RADIUS_M)
        except Exception as exc:  # noqa: BLE001 - what was read so far is kept
            broken = str(exc)[:160] or type(exc).__name__
            break
        rank = next((p["position"] for p in places if same_place(p, b)), None)
        rank = rank if rank and rank <= 20 else None
        others = [p for p in places if p.get("title") and not same_place(p, b)]
        db.add(AreaRank(business_id=bid, area_id=a["id"], area=a["name"], keyword=w, rank=rank, top=[p["title"] for p in others[:3]]))
        cells.append({"area_id": a["id"], "keyword": w, "rank": rank, "ahead": [{"name": p["title"][:80], "reviews": p.get("ratingCount"), "rating": p.get("rating"), "km": None if p.get("distance_m") is None else round(p["distance_m"] / 1000, 1)}
                                                                              for p in others if rank is None or p["position"] < rank][:3]})
        if i == len(todo) or todo[i][0] is not a:
            db.commit()  # area by area, so nothing paid for is lost
    db.commit()
    if broken and not cells:
        raise RuntimeError(f"Google Maps did not answer: {broken}")
    left = len(todo) - len(cells)
    d = board(db, b, cells)
    note = f"{_many(len(cells), 'position')} read in {_many(len(picked), 'area')}. " if cells else "Everything was read already today. "
    note += f"In the first 3 for {d['first3']} of {d['cells']}." + (f" Working on {d['focus']['name']}." if d["focus"] else " Every area is won.")
    return {"note": note + (f" Google Maps stopped answering, so {left} more are read tomorrow." if left else ""), "cells": cells, "left": left}


# ------------------------------------------------------------------------------------------------------------------- where it stands
def _ahead(db: Session, b: Business) -> dict[tuple[int, str], list[dict[str, Any]]]:
    """Who was ahead at the last readings, with their reviews and distance to the area's centre."""
    out: dict[tuple[int, str], list[dict[str, Any]]] = {}
    for d in db.scalars(select(ActivityLog.detail).where(ActivityLog.business_id == b.id, ActivityLog.action == "gmb_step", ActivityLog.detail["step"].as_string() == "areas").order_by(ActivityLog.id.desc()).limit(4)):
        for c in (d or {}).get("cells") or []:
            out.setdefault((c["area_id"], c["keyword"]), c["ahead"])
    return out


def _place(r: dict[str, Any] | None) -> str:
    rank = r and r["rank"]
    return "new" if r is None else "unseen" if not rank else "top" if rank <= 3 else "close" if rank <= 10 else "behind"


def _way(a: dict[str, Any], ours: int, theirs: int | None) -> str:
    """How this area is won, in one or two sentences."""
    if a["state"] == "won":
        return "You are in the first 3 here. A new review every week keeps you there."
    more, level = theirs is not None and theirs > ours, theirs is not None and theirs <= ours
    if a["ring"] == "near":
        return "Near enough to win with the profile and steady reviews." + (f" Those ahead have about {_many(theirs, 'review')}, you have {ours}." if more else " You have as many reviews as those ahead, so look at the profile first." if level else "")
    if a["ring"] == "next":
        return (f"It takes more reviews: those ahead have about {theirs}, you have {ours}. The website should name {a['name']} too." if more
                else f"You have as many reviews as those ahead, but they are nearer. Keep reviews coming, and name {a['name']} on the website." if level
                else f"It takes more reviews than the businesses there have, and a website that names {a['name']}.")
    if a["ring"] == "far":
        return f"{a['km']:g} km away, so Maps shows the businesses there first. A blog can win the normal results. Only Google Ads shows you there at once."
    return "Set the map pin of the business to see how far this area is."


def _area(b: Business, a: dict[str, Any], words: list[str], read: dict, ahead: dict) -> dict[str, Any]:
    cells = []
    for w in words:
        r = read.get((a["id"], w))
        before = r["before"] if r else None
        cells.append({"keyword": w, "rank": r["rank"] if r else None, "state": _place(r), "at": autopilot._iso(r["at"]) if r else None,
                      "before": before and {"rank": before["rank"], "at": autopilot._iso(before["at"])}, "move": (before["rank"] or 21) - (r["rank"] or 21) if before else None,  # more than 0 = better
                      "ahead": ahead.get((a["id"], w)) or [{"name": n} for n in (r["top"] if r and (r["rank"] or 21) > 3 else [])]})
    top = sum(c["state"] == "top" for c in cells)
    states = {c["state"] for c in cells}
    state = "new" if states <= {"new"} else "won" if top >= math.ceil(len(words) * 2 / 3) else "close" if states & {"top", "close"} else "behind" if "behind" in states else "unseen"
    rivals: dict[str, dict[str, Any]] = {}
    for c in cells:
        if c["state"] not in ("top", "new"):
            for x in c["ahead"]:
                rivals.setdefault(x["name"].lower(), x)
    counts = [int(x["reviews"]) for x in rivals.values() if x.get("reviews") is not None]
    theirs = int(statistics.median(counts)) if counts else None
    out = {**a, "cells": cells, "top": top, "of": len(words), "state": state, "ahead": list(rivals.values())[:4], "reviews_ahead": theirs, "way": WAY.get(a["ring"] or "", ""),
           "blog": f"{words[0]} in {a['name']}" if a["ring"] == "far" and words else None}
    return {**out, "how": _way(out, int(b.review_count or 0), theirs)}


def focus(rows: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The area worked on: the nearest one within reach that is not won, then the far ones."""
    left = [a for a in rows if a["state"] != "won"]
    return next((a for a in left if a["ring"] != "far"), None) or next(iter(left), None)


def board(db: Session, b: Business, fresh: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """Every chosen area against every search. `fresh` is what the running step has just read (not in the log yet)."""
    every = saved(db, b)
    picked, (words, auto) = chosen(b, every), searches(db, b)
    ahead = {**_ahead(db, b), **{(c["area_id"], c["keyword"]): c["ahead"] for c in fresh or []}}
    read = _readings(db, b, [a["id"] for a in picked], words)
    rows = [_area(b, a, words, read, ahead) for a in picked]
    now = focus(rows)
    times = [r["at"] for r in read.values()]
    return {"areas": rows, "searches": words, "auto": auto, "saved": [{**{k: a[k] for k in ("id", "name", "km", "ring")}, "chosen": a in picked} for a in every], "lost": [n for n in config(b)["lost"] if key(n) not in {key(a["name"]) for a in every}], "won": sum(a["state"] == "won" for a in rows),
            "first3": sum(a["top"] for a in rows), "cells": len(rows) * len(words), "read": len(read), "at": autopilot._iso(max(times)) if times else None, "oldest": autopilot._iso(min(times)) if times else None,
            "focus": now and {k: now[k] for k in ("id", "name", "km", "ring", "state", "way", "how")}}


# ------------------------------------------------------------------------------------------------------------------- the website (the monthly step)
def _name_of(text: str) -> str:
    small = {"on", "in", "at", "for", "of", "and", "the", "a", "to", "with"}
    return " ".join(w if w in small and i else w.upper() if w in ("seo", "ac", "tv", "it", "ppc") else w[:1].upper() + w[1:] for i, w in enumerate(text.split()))


def town(b: Business, rows: list[dict[str, Any]]) -> str:
    """The place the business is in, as customers say it."""
    return next((a["name"] for a in rows if a["home"] and a["ring"] == "near"), None) or short(b.area if len(b.area or "") <= 40 else "") or short(b.city)


def title_idea(b: Business, words: list[str], place: str) -> str | None:
    """A page title made of the main search, the town and the name. Built, not written: nothing in it can be untrue."""
    what = _name_of(words[0]) if words else b.primary_category
    if not what or not place:
        return None
    base = f"{what} in {place}"
    name = next((n for n in (b.name or "", " ".join((b.name or "").split()[:2])) if n and len(base) + 3 + len(n) <= 65), "")
    return f"{base} | {name}" if name else base


def _specific(text: str) -> set[str]:
    from ..routers.gbp_local_seo import _GENERIC, _toks
    words = set(_toks(text))
    return words - _GENERIC or words


def read_website(db: Session, b: Business, say: Callable[..., None] = lambda *a: None) -> dict[str, Any]:
    """The page the profile links to, read as Google does: it opens, its title names the service and the town, it names the areas within reach, and it shows the same phone."""
    from bs4 import BeautifulSoup
    from ..competitors.intel import is_local_schema
    from . import countries, crawler, page_xray
    from .preflight import _PHONE
    if not (b.website or "").strip():
        raise NotReady("Add the website to the profile first.")
    every, (words, _) = saved(db, b), searches(db, b)
    within = [a for a in chosen(b, every) if a["ring"] != "far"]
    place = town(b, every)
    release_connection(db)
    say("Opening your website")
    try:
        f = page_xray.fetch_page(page_xray.normalise_url(b.website))
        facts = crawler.analyse_html(f.final_url, f.status, f.html)
        if f.status < 400 and facts["word_count"] < 80:  # built by scripts: read it the way a browser shows it
            f, _info = page_xray.render_page(f, b.website)
            facts = crawler.analyse_html(f.final_url, f.status, f.html)
    except page_xray.XrayError as exc:
        raise RuntimeError(f"The website could not be opened: {exc.message}") from exc
    if f.status in (401, 403, 429, 503):
        raise NotReady(f"The website does not let itself be read by programs (answer {f.status}), so it could not be checked.")
    text = BeautifulSoup(f.html, "html.parser").get_text(" ", strip=True)
    said, title, h1 = set(_words(text)) | set(_words(facts["title"])), set(_words(facts["title"])), set(_words(facts["h1"]))
    wanted = [s for s in (_specific(w) for w in [*words, b.primary_category or ""]) if s]
    service = lambda have: any(s <= have for s in wanted)  # noqa: E731
    blind = facts["word_count"] < 80  # a page we cannot see the text of is not blamed for what it may have
    named = [a["name"] for a in within if set(_words(a["name"])) <= said]
    missing = [a["name"] for a in within if a["name"] not in named]
    phones = [*re.findall(r"""href=["']tel:([^"']+)""", f.html), *_PHONE.findall(text)]
    fits = service(title) and set(_words(place)) <= title
    idea = None if fits or f.status >= 400 else title_idea(b, words, place)
    checks = [{"key": "opens", "text": "The page opens", "ok": f.status < 400, "value": None if f.status < 400 else f"answer {f.status}"}]
    if f.status < 400:
        checks += [{"key": "title", "text": f"The title names your service and {place or 'your town'}", "ok": fits, "value": facts["title"][:90] or "No title"},
                   {"key": "h1", "text": "The main heading names your service", "ok": service(h1), "value": facts["h1"][:90] or "No main heading"}]
        if within and not blind:
            checks.append({"key": "areas", "text": "The page names the areas within reach", "ok": not missing, "value": f"{len(named)} of {len(within)}"})
        if b.phone and not blind:
            checks.append({"key": "phone", "text": "It shows the same phone as the profile", "ok": any(countries.same_phone(p, b.phone, countries.of(b)) for p in phones), "value": None})
        checks.append({"key": "data", "text": "It has LocalBusiness data for Google", "ok": any(is_local_schema(str(t)) for t in facts["schema_types"]), "value": None})
    ok = sum(c["ok"] for c in checks)
    return {"note": f"{ok} of {len(checks)} right on the page the profile links to." + (f" It does not name {_and(missing)}." if missing and not blind else ""),
            "page": f.final_url[:300], "checks": checks, "missing": missing if not blind else [], "title_idea": idea}


def website(db: Session, b: Business) -> dict[str, Any] | None:
    """What the last reading of the website found."""
    r = db.execute(select(ActivityLog.detail, ActivityLog.created_at).where(ActivityLog.business_id == b.id, ActivityLog.action == "gmb_step", ActivityLog.detail["step"].as_string() == "website",
                                                                          ActivityLog.detail["status"].as_string() == "ok").order_by(ActivityLog.id.desc()).limit(1)).first()
    return r and {**{k: r[0].get(k) for k in ("page", "checks", "missing", "title_idea")}, "at": autopilot._iso(r[1])}


# ------------------------------------------------------------------------------------------------------------------- what the drafts follow
def post_areas(db: Session, b: Business, count: int, turn: int = 0) -> list[dict[str, Any] | None]:
    """The area each of the next posts names: the one worked on every other time, the others within reach in between. A far area is never promised to people there."""
    rows = [a for a in board(db, b)["areas"] if a["ring"] != "far"]
    if not rows:
        return [None] * count
    first = focus(rows) or rows[0]
    others = [a for a in rows if a["id"] != first["id"]] or [first]
    order = [first if i % 2 == 0 else others[(i // 2) % len(others)] for i in range(turn, turn + count)]
    return [{"name": a["name"], "home": a["home"]} for a in order]


def profile_gaps(db: Session, b: Business) -> tuple[bool, bool]:
    """(the description is weak, services are missing). A text that already says what and where is left alone: writing it again does not move the position."""
    said, words = set(_words(b.description)), searches(db, b)[0]
    names_it = (not words or any(_specific(w) <= said for w in words)) and set(_words(town(b, saved(db, b)))) <= said
    return len((b.description or "").strip()) < 250 or not names_it, len([s for s in b.services or [] if isinstance(s, dict) and s.get("name")]) < 5


def for_profile(db: Session, b: Business) -> str:
    """The lines about places and searches for the writer of the profile text."""
    d = board(db, b)
    near = [a["name"] for a in d["areas"] if a["ring"] in ("near", "next") and not a["home"]][:3]
    at = town(b, d["areas"])
    out = [f"The business is in {at}: name it once, in the first sentence, with the main service."] if at else []
    if d["searches"]:
        out.append(f"What customers search for: {', '.join(d['searches'])}. Say it once each at most, only where it is true.")
    if near:
        out.append(f"Customers also come from {_and(near)}: name these once, as places it serves, never as places it has a shop or office in.")
    return "\n".join(out)


# ------------------------------------------------------------------------------------------------------------------- reviews
def new_reviews(db: Session, b: Business, days: int = 30) -> int:
    return db.scalar(select(func.count(Review.id)).where(Review.business_id == b.id, Review.gone_at.is_(None), Review.review_date >= date.today() - timedelta(days=days))) or 0


def to_ask(count: int, target: int) -> int:
    """How many customers to ask in a week: more while the profile has fewer reviews than the businesses it competes with."""
    return 5 if count < target else 3


def ask_for_reviews(db: Session, b: Business) -> bool:
    """One line in the bell, at most once a week: how many customers to ask now. Only while reviews come in slowly and nobody has been asked."""
    from ..routers import gbp_local_seo as local
    from ..routers.review_link import google_review_url
    since = _now() - timedelta(days=7)
    new = new_reviews(db, b)
    if new >= STEADY or not google_review_url(b) or db.scalar(select(Notification.id).where(Notification.business_id == b.id, Notification.kind == "review_ask", Notification.created_at > since).limit(1)):
        return False
    if db.scalar(select(ReviewRequest.id).where(ReviewRequest.business_id == b.id, (ReviewRequest.status == "queued") | (ReviewRequest.sent_at > since)).limit(1)):
        return False
    count, target = int(b.review_count or 0), local.review_target(b, db)
    n = to_ask(count, target)
    db.add(Notification(business_id=b.id, owner_id=b.owner_id, kind="review_ask", title=f"Ask {n} customers for a review this week: {b.name}"[:255], link="/reviews?tab=requests",
                        body=f"{_many(new, 'new review')} in the last 30 days, {count} in all; the aim is {target}. A few every week help your place on Google Maps more than many at once. Ask every customer, not only the happy ones."))
    db.commit()
    return True


# ------------------------------------------------------------------------------------------------------------------- what moves the position
def category_fits(b: Business) -> bool:
    """The main category uses the words of the services, so it says what the business does."""
    services = " ".join(str(s.get("name") or "") for s in b.services or [] if isinstance(s, dict))
    return bool(b.primary_category) and (not services or bool(_specific(b.primary_category) & set(_words(services))))


def _c(text: str, ok: Any, value: Any = None, you: tuple[str, str | None, str | None] | None = None, confirm: str | None = None) -> dict[str, Any]:
    """One check. `you` is what a person does when it is not right yet; `confirm` lets them say it is right as it is."""
    return {"text": text, "ok": bool(ok), "value": value, "you": None if ok or not you else {"text": you[0], "to": you[1], "do": you[2]}, "confirm": None if ok else confirm}


EDIT = "/gmb-profile/profile?sub=edit&step="


def levers(db: Session, b: Business, st: dict[str, Any], last: dict[str, datetime | None], d: dict[str, Any]) -> list[dict[str, Any]]:
    """What moves the position, strongest first. Each is measured from saved data, so one goes back when the profile does. `you` is the next thing there only a person can do.
    `last` is when each step last worked, `d` the board."""
    from ..routers import citations_manage, gbp_competitors, gbp_local_seo as local
    from . import audits, gbp_audit
    from .gmb_engine import synced_at
    rivals = gbp_competitors.compared(b, db)
    now, cfg = _now(), config(b)
    fresh = lambda k, days: bool(last.get(k) and now - last[k] <= timedelta(days=days))  # noqa: E731
    stats, synced = audits.profile_stats(db, b), synced_at(b)
    services = [s for s in b.services or [] if isinstance(s, dict) and s.get("name")]
    extra, attrs, words, photos = len(b.secondary_categories or []), len(b.attributes or []), len((b.description or "").strip()), int(b.photo_count or 0)
    priced = sum(bool(s.get("price")) for s in services)
    all_day = gbp_audit.open_all_day(b) and "open24" not in cfg["confirmed"]
    target, new = local.review_target(b, db), new_reviews(db, b)
    n = to_ask(stats.review_count, target)
    ask = (f"Ask {n} customers for a review this week", "/reviews?tab=requests", "Ask")
    unanswered = max(0, round(stats.review_count * (1 - stats.reply_rate))) if stats.review_count else 0
    site = website(db, b) or {}
    fix = {"title": f"Change the page title to “{site['title_idea']}”" if site.get("title_idea") else "Name your service and your town in the page title", "h1": "Name your main service in the page's main heading", "areas": f"Name {_and(site.get('missing') or [])} on the page, as places you serve",
           "phone": "Show the profile's phone number on the page", "data": "Add LocalBusiness data to the page", "opens": "Repair the page: it does not open"}
    pages = [_c(c["text"], c["ok"], c["value"], (fix[c["key"]], None, None)) for c in site.get("checks") or []]  # done on the website itself: there is no page here to open
    cit = citations_manage.overview(b, db)
    listed = cit["summary"]
    private = sum(1 for r in cit["directories"] if r["account_page"])
    waiting = dict(db.execute(select(AgentTask.kind, func.count(AgentTask.id)).where(AgentTask.business_id == b.id, AgentTask.kind.in_(("gbp_post", "review_reply", "profile_edit")), AgentTask.status == "pending").group_by(AgentTask.kind)).all())
    planned = db.scalar(select(func.count(AgentTask.id)).where(AgentTask.business_id == b.id, AgentTask.kind == "gbp_post", AgentTask.status == "scheduled")) or 0
    review = lambda kind, text: (text, "?tab=queue", "Review") if waiting.get(kind) else None  # noqa: E731
    followed = db.scalar(select(func.count(Keyword.id)).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))) or 0
    end = db.scalar(select(func.max(InsightDay.day)).where(InsightDay.business_id == b.id))

    def figures(back: int) -> tuple[int, int]:
        hi = end - timedelta(days=28 * back)
        r = db.execute(select(func.coalesce(func.sum(InsightDay.views_search + InsightDay.views_maps), 0), func.coalesce(func.sum(InsightDay.calls + InsightDay.directions + InsightDay.website_clicks + InsightDay.bookings), 0))
                       .where(InsightDay.business_id == b.id, InsightDay.day > hi - timedelta(days=28), InsightDay.day <= hi)).one()
        return int(r[0]), int(r[1])
    (views, acts), (views0, acts0) = (figures(0), figures(1)) if end else ((0, 0), (0, 0))
    rows = [
        ("connect", "Connected and switched on", "Needed first", "Reads Google every day and tells you when Google or a visitor changes something", "/gmb-profile/sync",
         [_c("Connected to Google", autopilot.linked(b), None, ("Connect this profile to Google", "/gmb-profile/onboarding", "Connect")),
          _c("Verified by Google", b.verification == "verified", b.verification, ("Verify the profile with Google", "/gmb-profile/profile", "Open")),
          _c("Read in the last 2 days", synced and now - synced <= timedelta(days=2)),
          _c("Automation is on", st["enabled"] and not st["paused"], None, ("Switch automation on", "?tab=settings", "Settings"))]),
        ("profile", "A profile that fits the search", "Strongest", "Scores the profile every week and writes a better description and missing services for you to approve", "/gmb-profile/profile",
         [_c("The main category says what you do", category_fits(b), b.primary_category, ("Choose the main category that says what you do", EDIT + "details", "Choose")),
          _c("2 more categories or more", extra >= 2, f"{extra} now", ("Add 2 or more other categories that are true for you", EDIT + "details", "Add")),
          _c("5 services or more", len(services) >= 5, f"{len(services)} now", review("profile_edit", "Approve the services written for you") or ("List every service you offer", EDIT + "services", "Add")),
          _c("Description of 250 characters or more", words >= 250, f"{words} now", review("profile_edit", "Approve the description written for you") or ("Write what you do, for whom and where", EDIT + "about", "Write")),
          _c("Real opening hours", b.hours and not all_day, "24 hours, every day" if all_day else None,
             ("Your profile says open 24 hours, every day. Set your real hours, or confirm it", "/gmb-profile/profile?sub=hours", "Hours") if all_day else ("Set your opening hours", "/gmb-profile/profile?sub=hours", "Hours"), "open24" if all_day else None),
          _c("3 attributes or more", attrs >= 3, f"{attrs} now", ("Tick the attributes that are true for you, such as parking or UPI", EDIT + "highlights", "Tick")),
          _c("Prices on your services", priced > 0, f"{priced} now", ("Add a price, or a “from” price, to your main services", EDIT + "services", "Add"))]),
        ("reviews", "More reviews, every week", "Strong", "Writes a reply to every review, reminds you whom to ask, and sends requests a few a day so reviews arrive steadily", "/reviews",
         [_c(f"{target} reviews, " + ("like the typical business ahead of you" if target > local.REVIEW_TARGET else "the least a local business needs"), stats.review_count >= target, f"{stats.review_count} now", ask),
          _c(f"{STEADY} new reviews in 30 days", new >= STEADY, f"{new} now", ask),
          _c("Rating 4.5 or more", (stats.rating or 0) >= 4.5, f"{stats.rating:.1f}" if stats.rating else None),
          _c("Every review answered", stats.review_count > 0 and not unanswered, f"{unanswered} left" if unanswered else None, review("review_reply", "Approve the replies written for you"))]),
        ("website", "A website that names the service and the place", "Strong", "Reads the page your profile links to every month and works out a better title", "/website-audit",
         pages or [_c("Website linked on the profile", b.website, None, ("Add your website to the profile", EDIT + "contact", "Add")), _c("The page was read", False)]),
        ("listings", "Same details everywhere", "Medium", "Opens your saved listings every month and compares name, phone and address", "/off-page-seo/citations",
         [_c("8 listings or more", listed["listed"] >= 8, f"{listed['listed']} of {listed['total']}", ("Add the business to more listing sites", "/off-page-seo/citations", "Add")),
          _c("Same name, phone and address on all", listed["inconsistent"] == 0 and listed["listed"] > 1, f"{listed['inconsistent']} to fix" if listed["inconsistent"] else None, ("Correct the listings that differ", "/off-page-seo/citations", "Fix") if listed["inconsistent"] else None),
          _c("Public links, not account pages", not private, f"{private} to replace", (f"Replace {_many(private, 'link')} that open your own account page", "/off-page-seo/citations", "Fix")),
          _c("Checked in the last 35 days", fresh("citations", 35))]),
        ("posts", "Photos and posts", "Small", "Writes each post for one service and one area, with a picture. One or two a week are enough: more do not move the position", "/google-posts",
         [_c("10 photos or more", photos >= 10, f"{photos} now", ("Upload real photos of the place, the work and the team", "/media-management", "Upload")),
          _c("4 posts in the last 30 days", stats.posts_last_30 >= 4, f"{stats.posts_last_30} now"),
          _c("The next post is approved", planned > 0, f"{planned} planned", review("gbp_post", "Approve the posts written for you"))]),
        ("results", "Measured and reported", "Shows what works", "Reads your place in every area each week, compares you with the businesses ahead each month and prepares the report", "/gmb-profile/reports",
         [_c("Every area read in the last 9 days", d["cells"] and d["read"] == d["cells"] and now - datetime.fromisoformat(d["oldest"]) <= FRESH, f"{d['read']} of {d['cells']}" if d["cells"] else None),
          _c("5 searches followed or more", followed >= 5, f"{followed} now"),
          _c("Compared with 3 competitors or more", len(rivals) >= 3 and fresh("competitors", 35), f"{len(rivals)} found"),
          _c("More profile views than the 28 days before", views > views0 > 0, f"{views:,} against {views0:,}" if end else "No figures yet"),
          _c("More calls, directions and clicks", acts > acts0 > 0, f"{acts:,} against {acts0:,}" if end else "No figures yet")])]
    out, current = [], False
    for k, title, effect, does, to, checks in rows:
        ok = sum(c["ok"] for c in checks)
        state = "done" if ok == len(checks) else "next" if current else "now"
        current = current or state == "now"
        out.append({"key": k, "title": title, "effect": effect, "does": does, "to": to, "done": ok, "of": len(checks), "state": state, "you": next((c["you"] for c in checks if c["you"]), None), "checks": checks})
    return out

