"""Find competitors near a location (Google Maps). When `business_id` is set, competitors that
have a website are also saved against that business (deduped by website) so they can be audited
and compared later; without `business_id` this is read-only, same as before."""
import logging
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit

from ..config import get_settings
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db, release_connection
from ..deps import owned_business
from ..models import Business, Competitor
from ..schemas import CompetitorManualIn, CompetitorRegisterIn
from ..serialize import row, rows
from ..services import inflight
from ..services.crawler import homepage
from ..services.fanout import ThreadPoolExecutor
from ..services.url_safety import SSRFValidationError, validate_url_shape
from . import hygiene, service, table

_list_cache: dict[int, tuple[float, list]] = {}
_LIST_FRESH = 10.0


def _invalidate_list(business_id: int) -> None:
    _list_cache.pop(business_id, None)

router = APIRouter(prefix="/competitors", tags=["competitors"], dependencies=[Depends(current_user)])


def _add_source(c: Competitor, source: str) -> None:
    """Remember every way a competitor was found (Google Maps, organic search, typed in), and keep its domain clean."""
    c.discovery = sorted({*(c.discovery or []), source})
    if c.website and not c.domain:
        c.domain = _host(c.website) or None


def _upsert(db: Session, business_id: int, found: list[dict]) -> list[Competitor]:
    owner = db.get(Business, business_id)
    existing = {_host(c.website): c for c in db.scalars(select(Competitor).where(Competitor.business_id == business_id)) if c.website}  # one competitor per domain, however the address is spelled
    saved = []
    for item in found:
        website = (item.get("website") or "").strip()
        if not website:
            continue  # nothing to audit or compare without a website; keep it in the raw results only
        if hygiene.skip_reason(owner, website):
            continue  # the business itself, or a social / directory page: not a competitor's website
        c = existing.get(_host(website))
        if not c:
            c = Competitor(business_id=business_id, website=website, source="google_places", selected=False)  # found, not yet chosen
            db.add(c)
            existing[_host(website)] = c
        c.name = hygiene.clean_name(item.get("name")) or c.name or website
        c.address = item.get("address") or c.address
        c.phone = item.get("phone") or c.phone
        c.rating = item.get("rating") if isinstance(item.get("rating"), (int, float)) else c.rating
        c.reviews = item.get("reviews") or c.reviews
        c.maps_link = item.get("maps_link") or c.maps_link
        if item.get("best_rank"):  # where Google listed it in the last find: replaced each find, since the ranking moves
            c.maps_rank, c.found_for, c.found_by = item["best_rank"], item.get("appearances") or 1, item.get("found_by_all") or None
        _add_source(c, "google_places")
        if item.get("lat") is not None and item.get("lng") is not None:
            c.lat, c.lng = float(item["lat"]), float(item["lng"])  # the point Google gave: exact, so the distance is not guessed from the address
        if item.get("place_id") and not c.place_id:
            c.place_id = item["place_id"]
        saved.append(c)
    db.commit()
    for c in saved:
        db.refresh(c)
    if saved and owner is not None:
        from ..backlinks import sync as backlink_sync
        backlink_sync.after_competitors_saved(db, owner)  # the new competitors are tracked and sent to the backlink crawler
    return saved


def upsert_without_website(db: Session, business_id: int, found: list[dict]) -> list[Competitor]:
    """Competitors found on Google Maps that have no website: saved by their Google place, so they are compared through their Google Business Profile like the others."""
    have = list(db.scalars(select(Competitor).where(Competitor.business_id == business_id)))
    saved = []
    for item in found:
        if (item.get("website") or "").strip() or not (item.get("name") or "").strip():
            continue
        pid, name = item.get("place_id") or item.get("cid") or None, item["name"].strip()
        if any((pid and c.place_id == pid) or (not c.website and c.name == name) for c in have):
            continue
        c = Competitor(business_id=business_id, website=None, place_id=pid, name=name[:255], address=item.get("address"), phone=item.get("phone") or None,
                       rating=item.get("rating") if isinstance(item.get("rating"), (int, float)) else None, reviews=item.get("reviews"), maps_link=item.get("maps_link"),
                       source="google_places", selected=False)
        db.add(c)
        have.append(c)
        saved.append(c)
    db.commit()
    return saved


@router.post("")
def find(body: CompetitorRegisterIn, tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Top competitors on Google Maps for a type of business near a location. Pass `business_id`
    to also register the ones with a website against that business."""
    owner = owned_business(db, user, body.business_id) if body.business_id is not None else None  # checked first: nobody pays for a Google search on a project that is not theirs
    release_connection(db)  # the Google Places search takes seconds: no database connection is held while it runs
    try:
        results, requests = discover(owner, body)
    except service.CompetitorSearchError as exc:
        raise HTTPException(400, str(exc)) from exc
    out = {"business_type": body.business_type, "location": body.location, "count": len(results), "competitors": results, "requests": requests,
           "queries": [body.business_type.strip(), *[x.strip() for x in body.services if x.strip()][:3]]}
    if body.business_id is not None:
        # Nothing found is saved. Only the competitors the person chooses are saved (POST /competitors/manual or /maps when one is ticked), so the list holds
        # what they follow, not everything Google showed. The summary says how many of the found ones are already in the list.
        saved = {c.place_id: c for c in db.scalars(select(Competitor).where(Competitor.business_id == body.business_id)) if c.place_id}
        hosts = {_host(c.website) for c in db.scalars(select(Competitor).where(Competitor.business_id == body.business_id)) if c.website}
        known = [r for r in results if (r.get("place_id") in saved) or (_host(r.get("website")) in hosts and _host(r.get("website")))]
        out["summary"] = {"found": len(results), "added": [], "added_count": 0, "already": len(known), "new": len(results) - len(known), "saved": False}
        from ..services import competitor_analysis  # noqa: PLC0415
        tasks.add_task(competitor_analysis.judge_found, owner.id, results, out["queries"])  # the one place the AI looks at them; the page reads what it said
    return out


def _send_to_crawler(b: Business | None, results: list[dict]) -> dict | None:
    """The competitors that were found (those with a website) are handed to our backlink crawler (POST /businesses/{domain}/competitors), which finds their backlinks in the background."""
    if b is None or not get_settings().crawler_enabled:
        return None
    from ..backlinks import crawler_sync  # noqa: PLC0415
    from ..backlinks.sync import _domain_of  # noqa: PLC0415
    doms = list(dict.fromkeys(h for h in (_host(r.get("website")) for r in results) if h))
    own = _domain_of(b.website)
    return {**crawler_sync.register_competitors(own, doms), "sent": len(doms)}


def discover(b: Business | None, body: CompetitorRegisterIn) -> tuple[list[dict], int]:
    """Businesses on Google Maps for the business type and for each primary service, in the chosen country and language, optionally only within a distance of the place.
    Results are merged by Google place (one business once), in the order found. Returns them and how many Google requests were made (each is billed)."""
    from ..services import countries, market  # noqa: PLC0415
    place = body.location.strip()
    region = (body.country or (countries.gl(market.serp_country(b)) if b is not None else "") or "IN").upper()[:2]
    lang = (body.language or "en").lower()
    queries = list(dict.fromkeys([body.business_type.strip(), *[x.strip() for x in body.services if x.strip()][:3]]))
    centre = None
    if body.radius_km and b is not None:
        from . import intel_router  # noqa: PLC0415
        centre = intel_router._centre(b, place) or ((b.lat, b.lng) if getattr(b, "lat", None) is not None and getattr(b, "lng", None) is not None else None)
    own = body.own_firm_name.strip().lower()
    own_host = _host(b.website) if b is not None else ""
    own_place = (getattr(b, "place_id", None) or "") if b is not None else ""
    merged: dict[str, dict] = {}
    stats: dict[str, int] = {}  # Google requests made, pages included: each is billed
    for q in queries:
        if centre:
            text = q if not place or place.lower() in q.lower() else f"{q} in {place}"
            raw = service.serper_places(text, region, lang, want=body.top_n + 2, stats=stats)
            items = []
            for x in raw:
                dist = round(service.distance_m(centre[0], centre[1], float(x["lat"]), float(x["lng"]))) if x.get("lat") is not None and x.get("lng") is not None else None
                if dist is not None and dist > body.radius_km * 1000 * 1.02:
                    continue
                items.append({"name": x["title"], "rating": x.get("rating") or "", "reviews": x.get("ratingCount") or 0, "address": x.get("address", ""), "phone": x.get("phoneNumber", ""),
                              "website": x.get("website", ""), "maps_link": x.get("maps_link", ""), "place_id": x.get("cid", ""), "category": x.get("category", ""), "distance_m": dist, "lat": x.get("lat"), "lng": x.get("lng"),
                              "rank": x.get("rank") or x.get("position")})
        else:
            items = service.find_competitors(q, place, body.own_firm_name.strip(), body.top_n, region=region, language=lang, stats=stats)
        for pos, it in enumerate(items, start=1):
            if (own and own in it["name"].lower()) or (own_host and _host(it.get("website")) == own_host) or (own_place and it.get("place_id") == own_place):
                continue  # the business itself is never its own competitor (by name, website or Google place)
            key = it.get("place_id") or f"{it['name']}|{it.get('address', '')}".lower()
            rank = it.get("rank") or pos
            m = merged.get(key)
            if m is None:
                m = merged[key] = {**it, "found_by": q, "found_by_all": [], "ranks": {}}
            m["found_by_all"].append(q)
            m["ranks"][q] = rank
    # The businesses Google shows for the most of your searches come first (they are present for the business type and for its services), then the best Google position.
    # Each search used to be cut at top_n before the next one was read, so a long first search pushed every service out: now all are merged before the cut.
    for m in merged.values():
        m["appearances"] = len(m["found_by_all"])
        m["best_rank"] = min(m["ranks"].values())
    results = sorted(merged.values(), key=lambda m: (-m["appearances"], m["best_rank"], -(m.get("reviews") or 0)))
    return results[: body.top_n], stats.get("requests", 0)


def _apply_found(c: Competitor, f: dict | None) -> None:
    """Keep, on a competitor that was just chosen, what the Google Maps search showed about it (nothing is saved until it is chosen)."""
    if not f:
        return
    c.address = c.address or (str(f.get("address"))[:500] if f.get("address") else None)
    c.phone = c.phone or (str(f.get("phone"))[:40] if f.get("phone") else None)
    if c.rating is None and isinstance(f.get("rating"), (int, float)):
        c.rating = float(f["rating"])
    if c.reviews is None and isinstance(f.get("reviews"), int):
        c.reviews = f["reviews"]
    c.maps_link = c.maps_link or (str(f.get("maps_link"))[:500] if f.get("maps_link") else None)
    c.place_id = c.place_id or (str(f.get("place_id"))[:200] if f.get("place_id") else None)
    if isinstance(f.get("lat"), (int, float)) and isinstance(f.get("lng"), (int, float)):
        c.lat, c.lng = float(f["lat"]), float(f["lng"])
    if isinstance(f.get("maps_rank"), int):
        c.maps_rank = f["maps_rank"]
        c.found_for = f.get("found_for") if isinstance(f.get("found_for"), int) else 1
        c.found_by = [str(x)[:160] for x in (f.get("found_by") or [])][:6] or None
    if "google_places" not in (c.discovery or []):
        c.discovery = [*(c.discovery or []), "google_places"]


def _host(url: str | None) -> str:
    host = (urlsplit(url or "").hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def _read_name(website: str) -> str:
    """The business name a website calls itself: its og:site_name, else the brand in its page title (as "Clothing Rental in Pune | Vastrbhushan"), else the domain's name. '' when the page cannot be read."""
    from bs4 import BeautifulSoup

    from ..services import backlink_checker as bc
    from ..services.site_preview_brand import _site_name
    status, html, _final, _ms, _err = bc._fetch(website)
    if not html or (status or 0) >= 400:
        return ""
    soup = BeautifulSoup(html[:300_000], "html.parser")
    og = soup.find("meta", attrs={"property": "og:site_name"}) or soup.find("meta", attrs={"name": "application-name"})
    name = (og.get("content") or "").strip() if og else ""
    if not name:
        name = _site_name(soup.title.get_text(" ", strip=True) if soup.title else "", _host(website))
    return name[:120]


@router.get("/site-name")
def site_name(url: str, user: User = Depends(current_user)):
    """The name of the business behind a website, read from the site itself, so adding a competitor needs only its address."""
    try:
        website = validate_url_shape(homepage(url.strip().lower()))
    except SSRFValidationError as exc:
        raise HTTPException(400, str(exc)) from exc
    if "." not in _host(website):
        raise HTTPException(400, "Enter a full domain, e.g. example.com")
    return {"website": website, "name": _read_name(website) or None}


@router.post("/manual", status_code=201)
def add_manual(body: CompetitorManualIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Register a competitor from a URL or domain the user typed. Returns the existing one when
    a competitor with the same host is already registered for this business."""
    b = owned_business(db, user, body.business_id)
    try:
        website = validate_url_shape(homepage(body.url.strip().lower()))  # homepage() keeps only scheme + host, so lowercasing is safe
    except SSRFValidationError as exc:
        raise HTTPException(400, str(exc)) from exc
    host = _host(website)
    if "." not in host:
        raise HTTPException(400, "Enter a full domain, e.g. example.com")
    if b.website and _host(homepage(b.website)) == host:
        raise HTTPException(400, "That is your own website")
    why = hygiene.skip_reason(b, website)
    if why:
        raise HTTPException(400, why)
    for c in db.scalars(select(Competitor).where(Competitor.business_id == b.id)):
        if _host(c.website) == host:
            if c.selected is False:  # typed in by hand: that is a choice
                c.selected = True
            _add_source(c, "manual")
            _apply_found(c, body.found)
            db.commit()
            _invalidate_list(b.id)
            return row(c)
    c = Competitor(business_id=b.id, website=website, name=body.name.strip() or _read_name(website) or host, source="manual", selected=True, domain=host, discovery=["manual"])
    _apply_found(c, body.found)
    db.add(c)
    db.commit()
    _invalidate_list(b.id)
    db.refresh(c)
    from ..backlinks import sync as backlink_sync
    backlink_sync.after_competitors_saved(db, b)
    return row(c)


class MapsCompetitorIn(BaseModel):
    business_id: int
    name: str
    address: str | None = None
    cid: str | None = None  # its Google place id
    phone: str | None = None
    rating: float | None = None
    reviews: int | None = None
    maps_link: str | None = None
    website: str | None = None
    found: dict | None = None


@router.post("/maps", status_code=201)
def add_from_maps(body: MapsCompetitorIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Save a business found on Google Maps as a competitor, whether or not it has a website (one without is read through its Google listing)."""
    b = owned_business(db, user, body.business_id)
    for c in db.scalars(select(Competitor).where(Competitor.business_id == b.id)):
        if (body.cid and c.place_id == body.cid) or (body.website and c.website and _host(c.website) == _host(body.website)) or (not c.website and not c.place_id and c.name == body.name):
            c.place_id = c.place_id or body.cid
            _add_source(c, "google_places")
            _apply_found(c, body.found)
            db.commit()
            _invalidate_list(b.id)
            return row(c, {"listing"})
    c = Competitor(business_id=b.id, website=(body.website or None), place_id=body.cid, name=body.name.strip()[:255] or "Competitor", address=body.address, phone=body.phone, rating=body.rating,
                   reviews=body.reviews, maps_link=body.maps_link, source="google_places", selected=True,
                   domain=_host(body.website) or None, discovery=["google_places"])
    _apply_found(c, body.found)
    db.add(c)
    db.commit()
    _invalidate_list(b.id)
    db.refresh(c)
    if c.website:
        from ..backlinks import sync as backlink_sync
        backlink_sync.after_competitors_saved(db, b)
    return row(c, {"listing"})


def _own(db: Session, user: User, competitor_id: int) -> tuple[Competitor, Business]:
    c = db.get(Competitor, competitor_id)
    if not c:
        raise HTTPException(404, "Competitor not found")
    return c, owned_business(db, user, c.business_id)


def _region(b: Business) -> str:
    from ..services import countries, market
    return countries.gl(market.serp_country(b)).upper() or "IN"


@router.post("/{competitor_id}/listing-audit")
def listing_audit(competitor_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Audit a competitor through its Google Maps listing (for one with no website): the listing is checked and the AI works out its services and keywords. Stored on the competitor."""
    from . import listing_audit as la
    c, b = _own(db, user, competitor_id)
    region = _region(b)
    release_connection(db)  # Google Maps and the AI take seconds: no database connection is held meanwhile
    with inflight.only_one(("listing_audit", competitor_id)) as first:  # a double click is one audit (one Google read, one AI call), not two
        if not first:
            raise HTTPException(409, "This competitor's listing is already being audited. Wait for it to finish.")
        try:
            out = la.audit_competitor(c, region, b.lat, b.lng)
        except LookupError as exc:
            raise HTTPException(404, str(exc)) from exc
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(502, "Google Maps could not be read right now. Try again in a minute.") from exc
    c.place_id, c.listing, c.listing_at = out["place_id"], out, datetime.now(timezone.utc)
    db.commit()
    return {"id": c.id, "score": out["score"], "understanding": out["understanding"], "audited_at": out["audited_at"]}


@router.post("/{competitor_id}/listing-compare")
def listing_compare(competitor_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Compare a competitor's audited Google listing with this business: the checks, the services and the keywords."""
    from ..models import Keyword
    from ..services import business_understanding
    from . import listing_audit as la
    c, b = _own(db, user, competitor_id)
    region = _region(b)
    brief = b.business_brief or {}
    services = list(dict.fromkeys([*(s.get("name") for s in (b.services or []) if s.get("name")), *(brief.get("offerings") or [])]))
    keywords = list(dict.fromkeys([*(k for k in db.scalars(select(Keyword.keyword).where(Keyword.business_id == b.id).limit(80))), *business_understanding.search_terms(b)]))
    our_place = b.place_id
    release_connection(db)  # everything the slow part needs is read: no database connection is held while Google Maps and the AI answer
    ours = out = None
    with inflight.only_one(("listing_compare", competitor_id)) as first:
        if not first:
            raise HTTPException(409, "This comparison is already running. Wait for it to finish.")
        db.refresh(c, ["listing", "place_id"])  # another backend process may have audited it while this request waited for its turn: look again, now that it is this request's turn
        need_theirs = not c.listing
        release_connection(db)
        # their listing (when it has not been audited yet) and ours are independent reads: they are done side by side, and ours failing never stops the comparison
        with ThreadPoolExecutor(max_workers=2) as pool:
            f_theirs = pool.submit(la.audit_competitor, c, region, b.lat, b.lng) if need_theirs else None
            f_ours = pool.submit(la.audit_one, our_place) if our_place else None
            if f_theirs is not None:
                try:
                    out = f_theirs.result()
                except LookupError as exc:
                    raise HTTPException(404, str(exc)) from exc
                except Exception as exc:  # noqa: BLE001
                    raise HTTPException(502, "Google Maps could not be read right now. Try again in a minute.") from exc
            if f_ours is not None:
                try:
                    ours = f_ours.result()
                except Exception:  # noqa: BLE001 - the comparison still shows the services and keywords
                    ours = None
    if out is not None:  # not audited yet: its Google listing was read now, so Compare needs no earlier step
        c.place_id, c.listing, c.listing_at = out["place_id"], out, datetime.now(timezone.utc)
        db.commit()
    return la.compare(b, c, ours, services, keywords)


MAX_CHOSEN = 8  # default; the real limit is COMPETITOR_WATCH_MAX


class ChooseIn(BaseModel):
    selected: bool


class KindIn(BaseModel):
    kind: str | None = None  # direct | indirect | None to clear


@router.patch("/{competitor_id}/kind")
def set_kind(competitor_id: int, body: KindIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Mark a competitor as a direct or indirect one (or clear it). A business found on Google Maps is not automatically a direct organic competitor."""
    c, _b = _own(db, user, competitor_id)
    if body.kind not in (None, "direct", "indirect"):
        raise HTTPException(400, "kind must be direct, indirect or empty")
    c.kind = body.kind
    db.commit()
    _invalidate_list(c.business_id)
    return row(c, {"listing"})


@router.patch("/{competitor_id}")
def choose(competitor_id: int, body: ChooseIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Choose a found competitor for Competitor Watch and the keyword, traffic and link steps, or leave it out again."""
    c = db.get(Competitor, competitor_id)
    if c is None:
        raise HTTPException(404, "Competitor not found")
    b = owned_business(db, user, c.business_id)
    if body.selected and c.selected is False:
        chosen = sum(1 for x in db.scalars(select(Competitor).where(Competitor.business_id == b.id)) if x.selected is not False)
        limit = max(1, get_settings().competitor_watch_max)
        if chosen >= limit:
            raise HTTPException(400, f"{chosen} competitors are already chosen, and the weekly watch visits up to {limit}. Untick one first, or raise COMPETITOR_WATCH_MAX in the server settings.")
    c.selected = body.selected
    from ..backlinks.models import BiTrackedTarget
    from ..backlinks import sync
    h = _host(c.website)
    for t in db.scalars(select(BiTrackedTarget).where(BiTrackedTarget.business_id == b.id, BiTrackedTarget.is_competitor.is_(True))):
        if _host("//" + (t.domain or "")) == h:
            t.monitoring_enabled = body.selected  # a competitor left out is no longer visited or counted
    db.commit()
    _invalidate_list(b.id)
    if body.selected:
        sync.after_competitors_saved(db, b)
    return row(c)


@router.delete("/{competitor_id}", status_code=204)
def remove(competitor_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Take a competitor off the project's list (its saved audits stay in the history)."""
    c = db.get(Competitor, competitor_id)
    if c is None:
        raise HTTPException(404, "Competitor not found")
    biz = owned_business(db, user, c.business_id)  # 404 for another account's project
    host = _host(c.website or "") or (c.domain or "")
    release_connection(db)
    if host:
        from ..backlinks import sync as _bsync  # noqa: PLC0415
        try:
            _bsync.remove_competitor(db, biz, host)  # off the crawler, off the tracked list, and its stored links deleted
        except Exception:  # noqa: BLE001 - the competitor is still taken off the list below
            db.rollback()
            logging.getLogger("seo.competitors").exception("Could not remove %s from the crawler and the stored links", host)
        c = db.get(Competitor, competitor_id)
        if c is None:
            return
    if host:  # the same competitor kept in Backlink Intelligence would be brought back into this list, so it stops being one there too
        from ..backlinks.models import BiTrackedTarget  # noqa: PLC0415
        for t in db.scalars(select(BiTrackedTarget).where(BiTrackedTarget.business_id == c.business_id, BiTrackedTarget.is_competitor.is_(True))):
            if _host((t.domain or "") if "//" in (t.domain or "") else "//" + (t.domain or "")) == host:
                t.is_competitor = False
    biz_id = c.business_id
    db.delete(c)
    db.commit()
    _invalidate_list(biz_id)


def _adopt_backlink_competitors(db: Session, b: Business, comps: list[Competitor] | None = None) -> bool:
    """A competitor added directly in Backlink Intelligence is already watched and compared everywhere, so it is listed here too (chosen, found by "backlinks"), not only there).
    Returns whether any competitor was added, so the caller knows its own list of competitors is stale."""
    from ..backlinks.models import BiTrackedTarget  # noqa: PLC0415
    if comps is None:
        comps = list(db.scalars(select(Competitor).where(Competitor.business_id == b.id)))
    have = {_host(c.website or "") for c in comps}
    added = False
    for t in db.scalars(select(BiTrackedTarget).where(BiTrackedTarget.business_id == b.id, BiTrackedTarget.is_competitor.is_(True)).order_by(BiTrackedTarget.id)):
        host = _host((t.domain or "") if "//" in (t.domain or "") else "//" + (t.domain or ""))
        if not host or "." not in host or host in have or hygiene.skip_reason(b, host):
            continue
        have.add(host)
        db.add(Competitor(business_id=b.id, website=f"https://{host}", name=host, source="backlinks", selected=True, domain=host, discovery=["backlinks"]))
        added = True
    if added:
        db.commit()
    return added


@router.get("")
def list_for_business(business_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Competitors already registered against a business, for picking one to audit or compare."""
    b = owned_business(db, user, business_id)
    hit = _list_cache.get(b.id)
    if hit and time.monotonic() - hit[0] < _LIST_FRESH:
        return hit[1]
    comps = list(db.scalars(select(Competitor).where(Competitor.business_id == b.id)))
    if _adopt_backlink_competitors(db, b, comps):
        comps = list(db.scalars(select(Competitor).where(Competitor.business_id == b.id)))
    try:
        from ..services import competitor_analysis as _ca  # noqa: PLC0415
        _ca.backfill_snapshots(db, b, comps)
    except Exception:  # noqa: BLE001 -- the list must open
        db.rollback()
    out = table.registered_rows(db, b, comps)
    _list_cache[b.id] = (time.monotonic(), out)
    return out
