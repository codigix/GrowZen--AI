"""Competitor analysis for the Google Business Profile: who ranks around this business on Google Maps, and how the profile compares.

GET    /businesses/{id}/gbp/competitors           you vs the saved competitors: per keyword (in Google's order, with your own position) and all together, with the gaps and what to do
POST   /businesses/{id}/gbp/competitors/search    search Google Maps for one keyword around the map pin (else in the city) and save who it lists
DELETE /businesses/{id}/gbp/competitors/searches  forget one keyword (?keyword=)
POST   /businesses/{id}/gbp/competitors/analysis  read every public listing and compare them check by check; the result is kept
POST   /businesses/{id}/gbp/competitors           add one by hand (name, rating, reviews, website)
DELETE /businesses/{id}/gbp/competitors/{cid}     remove one
"""
import hashlib
import secrets
import statistics
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..competitors import service
from ..db import get_db, release_connection
from ..deps import get_business
from ..models import Business, Keyword, RankScan
from ..services import countries
from ..services.activity import log
from ..services.url_safety import validate_url_shape

router = APIRouter(prefix="/businesses/{business_id}/gbp/competitors", tags=["gbp-competitors"])


MAX_SEARCHES = 15   # keywords kept; the oldest is dropped after that
COMPARED = 10       # of each keyword's results, the first ones are the competitors compared with
RADIUS_M = 5000.0   # the Maps view the search is made from: around the pin


def _store(b: Business) -> dict[str, Any]:
    d = b.local_competitors or {}
    return {"at": d.get("at"), "keyword": d.get("keyword"), "items": list(d.get("items") or []), "searches": list(d.get("searches") or []), "hidden": list(d.get("hidden") or []),
            "own_place": d.get("own_place"), "analysis": d.get("analysis")}


def _words(text: str | None) -> str:
    return " ".join((text or "").lower().split())


def _same(c: dict[str, Any], other: dict[str, Any]) -> bool:
    if c.get("place_id") and other.get("place_id"):
        return c["place_id"] == other["place_id"]
    return bool(_words(c.get("name"))) and _words(c.get("name")) == _words(other.get("name"))


def _merge(st: dict[str, Any]) -> list[dict[str, Any]]:
    """The competitors compared with: the first results of every keyword, newest numbers first, once each, without the ones left out by hand, then those added by hand."""
    manual = [c for c in st["items"] if c.get("source") == "manual"]
    out: list[dict[str, Any]] = []
    for s in sorted(st["searches"], key=lambda x: x.get("at") or "", reverse=True):
        for c in (s.get("results") or [])[:COMPARED]:
            if any(_same(c, x) for x in [*st["hidden"], *manual, *out]):
                continue
            out.append({**{k: v for k, v in c.items() if k != "position"}, "source": "maps"})
    return [*out, *manual]


def _area(b: Business) -> str:
    """Where to look: the locality and city, but not a whole address line pasted into the area field."""
    area = (b.area or "").strip()
    return ", ".join(x for x in [area if 0 < len(area) <= 40 else "", b.city] if x) or (b.address or "")


def _you(b: Business) -> dict[str, Any]:
    return {"name": b.name, "rating": b.rating, "reviews": b.review_count or 0, "photos": b.photo_count or 0, "website": b.website, "phone": b.phone,
            "address": b.address, "category": b.primary_category, "maps_link": (b.gbp_status or {}).get("maps_url"), "you": True}


def insights(you: dict[str, Any], comps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """What the numbers say, in plain words: where the profile is behind and the next step for each gap."""
    out: list[dict[str, Any]] = []
    if not comps:
        return out
    reviews = sorted(int(c.get("reviews") or 0) for c in comps)
    rated = [float(c["rating"]) for c in comps if isinstance(c.get("rating"), (int, float))]
    median, top = int(statistics.median(reviews)), reviews[-1]
    mine = int(you.get("reviews") or 0)
    if mine < median:
        out.append({"level": "critical" if mine < median / 2 else "warning", "title": f"You have {mine} review{'s' if mine != 1 else ''}; the typical competitor has {median}",
                    "about": "reviews", "fix": f"Ask every customer for a review with the review link or QR code: about {median - mine} more would put you level with the middle of the pack."})
    elif mine < top:
        out.append({"level": "info", "title": f"You are above the typical competitor ({mine} vs {median} reviews)", "about": "reviews", "fix": f"The leader has {top}. Keep asking after every visit."})
    else:
        out.append({"level": "good", "title": f"You have the most reviews of the {len(comps) + 1} businesses compared ({mine})", "about": "reviews", "fix": "Keep replying to every review to stay ahead."})
    if rated and isinstance(you.get("rating"), (int, float)):
        avg = round(sum(rated) / len(rated), 1)
        diff = round(float(you["rating"]) - avg, 1)
        if diff < 0:
            out.append({"level": "warning", "title": f"Your rating {you['rating']} is {abs(diff)} below the competitors' average ({avg})", "about": "rating", "fix": "Reply politely to low reviews, put right what they name, and ask every customer for a review."})
        else:
            out.append({"level": "good", "title": f"Your rating {you['rating']} is at or above the competitors' average ({avg})", "about": "rating", "fix": "Protect it: reply fast to anything below 4 stars."})
    elif rated and not you.get("rating"):
        out.append({"level": "warning", "title": f"You have no rating yet; competitors average {round(sum(rated) / len(rated), 1)}", "about": "reviews", "fix": "Your first reviews matter most: share the review link with recent customers."})
    with_site = sum(1 for c in comps if c.get("website"))
    if with_site >= max(2, len(comps) // 2) and not you.get("website"):
        out.append({"level": "warning", "title": f"{with_site} of {len(comps)} competitors have a website; your profile has none", "about": "website", "fix": "Add your website to the profile."})
    return out


def _distance(b: Business, lat: float | None, lng: float | None) -> int | None:
    return round(service.distance_m(b.lat, b.lng, lat, lng)) if None not in (b.lat, b.lng, lat, lng) else None


def _suggestions(db: Session, b: Business, done: set[str]) -> dict[str, Any]:
    """Keywords worth searching: the ones followed on the map (with the last real position), the searches Google itself reports for the profile, and ideas from its services."""
    from .area_ranks import google_searches, profile_searches
    checks: dict[str, RankScan] = {}
    for s in db.scalars(select(RankScan).where(RankScan.business_id == b.id, RankScan.data_source != "sample").order_by(RankScan.created_at.desc()).limit(200)):
        checks.setdefault(_words(s.keyword), s)
    followed = [_words(k) for k in db.scalars(select(Keyword.keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True)).limit(40))]
    mine = [{"keyword": k, "checked": k in checks, "avg_rank": checks[k].avg_rank if k in checks else None} for k in dict.fromkeys([*checks, *followed]) if k and k not in done]
    seen = done | {x["keyword"] for x in mine}
    google = [k for k in google_searches(b) if not k["brand"] and k["keyword"] not in seen]
    seen |= {k["keyword"] for k in google}
    return {"followed": mine, "google": google, "ideas": [k for k in profile_searches(b) if k not in seen]}


def _chosen_extras(db: Session | None, b: Business, have: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Competitors chosen in the competitor finder that this page does not hold yet (a business with no website is one of them): their Google profile data is shown here too."""
    if db is None:
        return []
    from ..models import Competitor
    from ..competitors.hygiene import clean_name
    names = {n for c in have for n in (_words(c.get("name")), _words(clean_name(c.get("name"))))}  # the shared list keeps the short form of a Maps name
    pids = {c.get("place_id") for c in have if c.get("place_id")}
    out = []
    for c in db.scalars(select(Competitor).where(Competitor.business_id == b.id).order_by(Competitor.id)):
        if c.selected is False or _words(c.name) in names or (c.place_id and c.place_id in pids):
            continue
        out.append({"id": f"c{c.id}", "name": c.name, "rating": c.rating, "reviews": int(c.reviews or 0), "address": c.address, "phone": c.phone, "website": c.website, "maps_link": c.maps_link,
                    "place_id": c.place_id, "distance_m": _distance(b, c.lat, c.lng), "source": "chosen"})
    return out


def compared(b: Business, db: Session | None = None) -> list[dict[str, Any]]:
    """The competitors this profile is compared with."""
    items = _store(b)["items"]
    return [dict(c) for c in [*items, *_chosen_extras(db, b, items)]]


def overview(b: Business, db: Session | None = None) -> dict[str, Any]:
    from ..competitors import gbp_analysis
    st = _store(b)
    you = _you(b)
    comps = compared(b, db)
    searches = sorted(st["searches"], key=lambda s: s.get("at") or "", reverse=True)
    for c in comps:  # where Google lists it for each keyword
        c["found_for"] = [{"keyword": s["keyword"], "position": x["position"]} for s in searches for x in s.get("results") or [] if _same(x, c)]
    ranked = sorted([*comps, you], key=lambda c: (int(c.get("reviews") or 0), float(c.get("rating") or 0)), reverse=True)
    return {"you": you, "competitors": comps, "found_at": st["at"], "keyword": st["keyword"], "insights": insights(you, comps),
            "your_rank": next((i + 1 for i, c in enumerate(ranked) if c.get("you")), None), "total": len(ranked), "can_search": service.competitors_enabled(),
            "area": _area(b), "has_pin": b.lat is not None and b.lng is not None, "searches": [{**s, "insights": insights(you, (s.get("results") or [])[:COMPARED])} for s in searches],
            "suggestions": _suggestions(db, b, {s["keyword"] for s in searches}) if db is not None else {"followed": [], "google": [], "ideas": []}, "analysis": gbp_analysis.with_category(b, st["analysis"])}


@router.get("")
def get_competitors(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    return overview(b, db)


@router.post("/analysis")
def analysis(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Compare this business's Google listing with each competitor's (saved here or chosen in the competitor finder, with or without a website): the checks, categories, services and advice."""
    from ..competitors import gbp_analysis
    from ..services import market
    st = _store(b)
    region = countries.gl(market.serp_country(b)).upper() or "IN"
    comps = gbp_analysis.competitors_for(db, b, sorted(overview(b, db)["competitors"], key=lambda c: (-len(c["found_for"]), min([f["position"] for f in c["found_for"]], default=99))))  # the ones customers see most come first
    if not comps:
        raise HTTPException(409, "No competitors yet. Find them first.")
    out = gbp_analysis.analyse(db, b, comps, region, own_place=b.place_id or st["own_place"])
    b.local_competitors = {**_store(b), "analysis": out}
    db.commit()
    return out


class SearchIn(BaseModel):
    keyword: str | None = Field(default=None, max_length=160)
    top_n: int = Field(default=10, ge=3, le=20)


def _share(db: Session, b: Business, items: list[dict], source: str = "google_places") -> None:
    """The competitors found here are also saved in the shared competitor list (the Competitors page, Competitor Watch, the backlink gap, the Growth Plan): one list, entered once."""
    from ..competitors.router import _upsert, upsert_without_website  # noqa: PLC0415
    rows = _upsert(db, b.id, [i for i in items if i.get("website")])
    upsert_without_website(db, b.id, [i for i in items if not i.get("website")])  # no website: still a competitor on Google Maps
    if source == "manual":
        for c in rows:
            c.source = "manual"
            c.selected = True  # added by hand: chosen


@router.post("/search")
def search(body: SearchIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    kind = " ".join((body.keyword or b.primary_category or "").split())
    area = _area(b)
    pin = (b.lat, b.lng) if b.lat is not None and b.lng is not None else None
    if not kind:
        raise HTTPException(422, "Add the business category first (or type what to search for, e.g. clothing rental).")
    if not area and pin is None:
        raise HTTPException(422, "Add the city or area on the profile first.")
    region = countries.of(b) or "IN"
    from ..services.providers.google import same_place
    release_connection(db)  # the Google Places search takes seconds: no database connection is held while it runs
    you, own_place = None, None
    try:
        if pin:  # search around the pin using Serper /places
            found = []
            query = f"{kind} in {area}" if area else kind
            raw = service.serper_places(query, region)
            for p in raw:
                if same_place(p, b):
                    you, own_place = you or p.get("position") or p.get("rank"), own_place or p.get("placeId") or p.get("cid")
                    continue
                found.append({"name": p.get("title"), "rating": p.get("rating"), "reviews": p.get("ratingCount"), "address": p.get("address"), "phone": p.get("phoneNumber"), "website": p.get("website"),
                              "maps_link": p.get("maps_link"), "place_id": p.get("placeId") or p.get("cid"), "category": p.get("category"), "rank": p.get("position") or p.get("rank"), "lat": p.get("lat"), "lng": p.get("lng")})
        else:
            found = service.find_competitors(kind, area, b.name, body.top_n)
    except service.CompetitorSearchError as exc:
        raise HTTPException(503 if not service.competitors_enabled() else 502, str(exc)) from exc
    mine = (b.gbp_status or {}).get("maps_url") or ""
    results = []
    for i, f in enumerate(found):
        if not f.get("name") or (mine and f.get("maps_link") == mine):
            continue  # the profile itself
        key = f.get("place_id") or f"{_words(f['name'])}|{_words(f.get('address'))}"
        results.append({"id": hashlib.sha1(key.encode()).hexdigest()[:8], "position": f.get("rank") or i + 1, "name": f["name"], "rating": f.get("rating") if isinstance(f.get("rating"), (int, float)) else None,
                        "reviews": int(f.get("reviews") or 0), "address": f.get("address"), "phone": f.get("phone"), "website": f.get("website") or None, "maps_link": f.get("maps_link"),
                        "place_id": f.get("place_id") or None, "category": f.get("category") or None, "distance_m": _distance(b, f.get("lat"), f.get("lng")), "lat": f.get("lat"), "lng": f.get("lng")})
    now = datetime.now(timezone.utc).isoformat()
    st = _store(b)
    word = _words(kind)
    kept = sorted((s for s in st["searches"] if s["keyword"] != word), key=lambda s: s.get("at") or "", reverse=True)[:MAX_SEARCHES - 1]
    # `you` is the position of this business; None with from_pin means it was not in the results, None without a pin means it was not measured
    st["searches"] = [{"keyword": word, "at": now, "from_pin": bool(pin), "you": you, "results": results}, *kept]
    st |= {"at": now, "keyword": kind, "own_place": own_place or st["own_place"]}
    st["items"] = _merge(st)
    b.local_competitors = st
    _share(db, b, results[:COMPARED])
    log(db, user.name, "gbp_competitors_found", b.id, count=len(results))
    db.commit()
    return overview(b, db)


@router.delete("/searches")
def forget_search(keyword: str = Query(min_length=1, max_length=160), b: Business = Depends(get_business), db: Session = Depends(get_db)):
    st = _store(b)
    kept = [s for s in st["searches"] if s["keyword"] != _words(keyword)]
    if len(kept) == len(st["searches"]):
        raise HTTPException(404, "That keyword was not searched")
    st["searches"] = kept
    st["items"] = _merge(st)
    b.local_competitors = st
    db.commit()
    return overview(b, db)


class ManualIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    rating: float | None = Field(default=None, ge=0, le=5)
    reviews: int | None = Field(default=None, ge=0, le=1_000_000)
    website: str | None = Field(default=None, max_length=500)
    maps_link: str | None = Field(default=None, max_length=500)


@router.post("", status_code=201)
def add(body: ManualIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    site = (body.website or "").strip()
    if site:
        if not site.lower().startswith(("http://", "https://")):
            site = f"https://{site}"
        try:
            validate_url_shape(site)
        except Exception as exc:  # noqa: BLE001 - the shape check raises its own readable message
            raise HTTPException(422, str(exc)) from exc
    st = _store(b)
    if any((c.get("name") or "").strip().lower() == body.name.strip().lower() for c in st["items"]):
        raise HTTPException(409, "That competitor is already in the list.")
    st["items"].append({"id": secrets.token_hex(4), "name": body.name.strip(), "rating": body.rating, "reviews": body.reviews or 0, "address": None, "phone": None,
                        "website": site or None, "maps_link": (body.maps_link or "").strip() or None, "source": "manual"})
    st["hidden"] = [h for h in st["hidden"] if not _same(h, st["items"][-1])]
    b.local_competitors = st
    _share(db, b, [st["items"][-1]], source="manual")
    db.commit()
    return overview(b, db)


@router.delete("/{cid}")
def remove(cid: str, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Leave a competitor out of this comparison. One chosen in the competitor finder (id like c12) is left out of the shared list as well, so it does not come back."""
    from ..models import Competitor
    st = _store(b)
    gone = next((c for c in st["items"] if c.get("id") == cid), None)
    kept = [c for c in st["items"] if c.get("id") != cid]
    comp = db.get(Competitor, int(cid[1:])) if cid[:1] == "c" and cid[1:].isdigit() else None
    if comp is not None and comp.business_id != b.id:
        comp = None
    if gone is None and comp is None:
        raise HTTPException(404, "Competitor not found")
    if gone is not None:  # the same business in the shared list is left out too
        st["hidden"].append({"name": gone.get("name"), "place_id": gone.get("place_id")})  # a later search does not bring it back
        for c in db.scalars(select(Competitor).where(Competitor.business_id == b.id)):
            if (c.name or "").strip().lower() == (gone.get("name") or "").strip().lower() or (gone.get("place_id") and c.place_id == gone["place_id"]):
                c.selected = False
    if comp is not None:
        comp.selected = False
    b.local_competitors = {**st, "items": kept}
    db.commit()
    return overview(b, db)
