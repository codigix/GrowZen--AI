"""SEO toolkit pages built on data the platform really has: the site's own crawl and audits, the tracked keywords,
Google Search Console (positions), the Places API (Maps), the competitor research and Backlink Intelligence. Each response says where its figures
come from; what needs a paid index (organic traffic, backlink totals) is left out, never estimated."""
import re
from typing import Literal
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlparse

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import access
from ..auth import User, current_user
from ..competitors import intel
from ..config import get_settings
from ..db import get_db, release_connection
from ..deps import get_business
from ..services.durable import durable
from ..models import Audit, Business, GeoPrompt, GeoResult, GoogleConnection, Keyword, KeywordRankLog, Competitor
from ..backlinks.summary import own_site_links
from ..services import countries, domain_checks, geo, landscape as landscape_svc, rank_report as rank_report_svc, top_pages as top_pages_svc, gsc, google_intel, keyword_metrics, market, organic, audits
from ..services.gbp import GbpError
from ..services.providers.base import intent_of
from ..services.activity import log

from ..conn_access import owns_connection  # noqa: E402

router = APIRouter(prefix="/businesses/{business_id}/seo", tags=["seo"])


def _rank_ready(db: Session, b: Business) -> bool:
    """Positions can be read: the project has a website and a linked Google account that granted Search Console access."""
    if not organic.host(b.website) or not b.connection_id:
        return False
    c = db.get(GoogleConnection, b.connection_id)
    return bool(c and c.status == "active" and gsc.has_scope(c))


def _latest(db: Session, b: Business, kind: str) -> Audit | None:
    return db.scalar(select(Audit).where(Audit.business_id == b.id, Audit.kind == kind, Audit.status == "done").order_by(Audit.id.desc()))


def _research(db: Session, b: Business) -> dict | None:
    a = db.scalar(select(Audit).where(Audit.kind == "intel", Audit.target == f"business:{b.id}", Audit.status == "done").order_by(Audit.id.desc()))
    return a.result if a and a.result and a.result.get("summary") else None


def _host(url: str | None) -> str:
    return re.sub(r"^www\.", "", urlparse(url if (url or "").startswith("http") else f"https://{url or ''}").netloc)


def _path(url: str | None) -> str:
    p = urlparse(url or "").path or "/"
    return p if p == "/" else p.rstrip("/")


@router.get("/top-pages")
def top_pages(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The site's pages from its latest crawl with what each one carries: content depth, structure, links in, the
    issues on it and the tracked keywords mapped to it."""
    onpage = _latest(db, b, "onpage")
    if not onpage:
        return {"pages": [], "audited_at": None}
    kws = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id)))
    out = []
    for p in (onpage.result or {}).get("pages", []):
        path = _path(p["url"])
        mapped = [k for k in kws if k.target_url and _path(k.target_url) == path]
        out.append({"url": p["url"], "path": path, "status": p.get("status"), "title": p.get("title"), "h1": p.get("h1"), "words": p.get("word_count"), "inbound": p.get("inbound"),
                    "links_out": p.get("internal_out"), "schema": p.get("schema_types") or [], "images": p.get("images"), "images_missing_alt": p.get("images_missing_alt"),
                    "noindex": bool(p.get("noindex")), "issues": len(p.get("issues") or []), "keywords": [p2 for p2 in (p.get("top_keywords") or [])][:6],
                    "mapped": [{"keyword": k.keyword, "rank": k.rank} for k in mapped], "best_rank": min((k.rank for k in mapped if k.rank), default=None)})
    return {"pages": out, "audited_at": onpage.finished_at.isoformat() if onpage.finished_at else None, "score": onpage.score}


class CheckIn(BaseModel):
    keywords: list[str] | None = Field(default=None, max_length=25)
    quiet: bool = False  # a background check (after saving keywords): when one is already running this answers at once instead of 409


@router.post("/check-ranks")
def check_ranks(body: CheckIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Google's organic position of the site for each tracked keyword (read from Google Search Console), saved so the next
    check shows the change and the history chart grows."""
    from ..services import inflight  # noqa: PLC0415
    with inflight.only_one(("check_ranks", b.id)) as first:
        if not first:
            if body.quiet:
                return {"checked": 0, "already_running": True}
            # Not an error: another check of this project is already running (a second click, another tab, a check after saving keywords). Wait for it, then answer with the fact that the
            # positions were just read by it, so the page reloads them instead of showing a red message.
            import time  # noqa: PLC0415
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                time.sleep(2)
                with inflight.only_one(("check_ranks", b.id)) as free:
                    if free:
                        return {"checked": 0, "already_running": True, "finished_by_another": True, "message": "A check of this project was already running. Its positions are saved: the page shows them now."}
            return {"checked": 0, "already_running": True, "message": "A check of this project is still running. Its positions appear here when it finishes."}
        try:
            out = organic.check(db, b, body.keywords)
        except organic.RankCheckError as exc:
            raise HTTPException(400 if "website" in str(exc) or "Google account" in str(exc) or "Search Console" in str(exc) else 502, str(exc)) from exc
    log(db, user.name, "ranks_checked", b.id, keywords=out["checked"])
    db.commit()
    return out


@router.post("/seed-keywords")
def seed_keywords(b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Start tracking the searches a customer would type to find this business (services and category + area/city), so positions can be checked at once."""
    from ..competitors.intel import default_keywords
    added = 0
    for text in default_keywords(b):
        text = " ".join(text.lower().split())
        row_ = db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == text))
        if not row_:
            db.add(Keyword(business_id=b.id, keyword=text, tracked=True, intent=intent_of(text)))
            added += 1
        elif not row_.tracked:
            row_.tracked = True
    log(db, user.name, "keywords_seeded", b.id, added=added)
    db.commit()
    return {"added": added}


class CompetitorDomainIn(BaseModel):
    domain: str = Field(min_length=3, max_length=255)


@router.post("/track-competitor")
def track_competitor(body: CompetitorDomainIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Register a domain from the Google results as a competitor of this business (for audits and comparisons)."""
    domain = organic.host(body.domain)
    if not domain or domain == organic.host(b.website):
        raise HTTPException(400, "Enter a competitor's domain, not your own.")
    from ..competitors import hygiene
    why = hygiene.skip_reason(b, domain)
    if why:
        raise HTTPException(400, why)
    site = f"https://{domain}"
    row_ = db.scalar(select(Competitor).where(Competitor.business_id == b.id, Competitor.website == site))
    if not row_:
        db.add(Competitor(business_id=b.id, name=domain, website=site, source="manual", selected=True))
        log(db, user.name, "competitor_added", b.id, domain=domain)
        db.commit()
        from ..backlinks import sync as backlink_sync
        backlink_sync.after_competitors_saved(db, b)  # tracked for backlinks and sent to the backlink crawler
    return {"website": site}


@router.get("/rank-history")
def rank_history(days: int = 90, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Each tracked keyword's checked positions over time."""
    from ..services import report_filter  # noqa: PLC0415
    return {"history": organic.history(db, b, max(7, min(report_filter.span(days), 365)))}


LANGUAGES = {"en": "English", "hi": "Hindi", "mr": "Marathi", "gu": "Gujarati", "ta": "Tamil", "te": "Telugu", "bn": "Bengali", "kn": "Kannada", "ml": "Malayalam", "ar": "Arabic",
             "fr": "French", "de": "German", "es": "Spanish", "pt": "Portuguese", "it": "Italian", "nl": "Dutch", "ja": "Japanese", "zh": "Chinese"}


def _bucket(row: dict) -> str:
    """Which summary chip a keyword counts in."""
    o = row["organic"]
    if not row["checked"]:
        return "unchecked"
    if not o["found"]:
        return "not_found"
    return "page1" if o["page"] == 1 else "page2" if o["page"] == 2 else "page3plus"


class TargetingIn(BaseModel):
    location: str | None = Field(default=None, max_length=160)
    device: str = Field(default="desktop", pattern="^(desktop|mobile|tablet)$")
    language: str = Field(default="en", max_length=5)


@router.put("/track-targeting")
def track_targeting(body: TargetingIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Change where Google is asked from (place, device, language) for the project's position tracking; the rest of the campaign is kept."""
    cfg = dict(b.track_config or {})
    cfg.update({"location": (body.location or "").strip() or None, "device": body.device, "language": body.language or "en"})
    b.track_config = cfg
    db.commit()
    return {"location": cfg["location"] or intel.default_location(b), "device": cfg["device"], "language": cfg["language"]}


@router.get("/keyword-position")
def keyword_position(keyword: str = Query(min_length=2, max_length=255), days: int = 365, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """One tracked keyword: position history, summary, visibility and estimated traffic (from the stored Search Console checks)."""
    out = organic.one(db, b, keyword, days)
    cfg = {**TRACK_DEFAULTS, **(b.track_config or {})}
    out["targeting"] = {"location": cfg["location"] or intel.default_location(b), "custom": bool(cfg["location"]), "device": cfg["device"], "language": cfg["language"], "languages": LANGUAGES, "country": market.serp_country(b)}
    if not out["tracked"]:
        return out
    from ..services import google_rank as _google_rank  # noqa: PLC0415
    try:  # Search Console's position on each device for this keyword
        out["devices"] = (_google_rank.device_positions(db, b, [out["keyword"]]).get("keywords") or {}).get(out["keyword"]) or {}
    except Exception:  # noqa: BLE001 -- the split is extra: the page works without it
        out["devices"] = {}
    from ..competitors import hygiene  # noqa: PLC0415
    from ..services import keyword_status as ks  # noqa: PLC0415
    kw = out["keyword"]
    item = next((x for x in ks.status(db, b)["items"] if x["keyword"] == kw), None)
    used = ks.pages_for_keywords(db, b)
    row = db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == kw))
    out["project"] = {"role": row.role if row else None, "priority": row.priority if row else None, "status": item, "pages": (used.get("pages") or {}).get(kw, []), "crawled": used.get("crawled"), "competitors": hygiene.saved_competitor_domains(db, b, limit=12)}
    return out


@router.get("/keyword-position/search-console")
def keyword_position_gsc(keyword: str = Query(min_length=2, max_length=255), days: int = Query(90, ge=7, le=240), b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """One search from Search Console: per day, page, device and country, with the period before for growth. Google's own figures."""
    from ..services import google_rank as _gr  # noqa: PLC0415
    try:
        return {"state": "ok", **_gr.keyword_report(db, b, keyword, days)}
    except _gr.RankCheckError as exc:
        return {"state": "error", "message": str(exc)[:240]}


class SerpScanIn(BaseModel):
    keywords: list[str] | None = Field(default=None, max_length=12)


@router.post("/serp-features/scan")
def serp_features_scan(body: SerpScanIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Read Google's results page now for the tracked keywords (up to 12) and keep which special results each showed."""
    from ..services import serp_features as sf  # noqa: PLC0415
    return sf.scan(db, b, body.keywords)


@router.get("/serp-features")
def serp_features_report(keyword: str | None = Query(default=None, max_length=255), days: int = Query(90, ge=7, le=365), b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from ..services import serp_features as sf  # noqa: PLC0415
    return sf.report(db, b, keyword, days)


@router.get("/position-competitors")
def position_competitors(keyword: str | None = Query(default=None, max_length=255), days: int = Query(90, ge=7, le=365), b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from ..services import serp_features as sf  # noqa: PLC0415
    return sf.competitors(db, b, keyword, days)


@router.get("/tracking-insights")
def tracking_insights(keyword: str | None = Query(default=None, max_length=255), b: Business = Depends(get_business), db: Session = Depends(get_db)):
    from ..services import serp_features as sf  # noqa: PLC0415
    return sf.insights(db, b, keyword)


@router.get("/keyword-position/serp")
def keyword_position_serp(keyword: str = Query(min_length=2, max_length=255), b: Business = Depends(get_business)):
    """What Google shows for the keyword right now (competitors, features, our result). Read live, not kept."""
    from ..services import keyword_difficulty as kd  # noqa: PLC0415
    from ..services import market as _market  # noqa: PLC0415
    try:
        where = (b.track_config or {}).get("location")  # the place chosen for tracking: Google is asked from there
        r = kd.serp(" ".join(keyword.lower().split()), _market.serp_country(b), where)
    except Exception as exc:  # noqa: BLE001
        return {"state": "error", "message": str(exc)[:200]}
    mine = kd.site_of(b.website or "") if b.website else ""
    org = [{**o, "mine": bool(mine) and (o.get("site") or "").replace("www.", "") == mine.replace("www.", "")} for o in r.get("organic", [])]
    return {"state": "ok", "organic": org, "features": r.get("features") or {}, "ads": len(r.get("ads") or []), "questions": len(r.get("questions") or []), "ai_overview": bool(r.get("ai_overview")), "location": where, "location_applied": r.get("location_applied")}


@router.get("/current-positions")
def current_positions(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Where the project stands on Google right now, per tracked keyword, in its targeted area: the results page and the position on it, the
    place in Google Maps (the local pack is the top 3), and the change since the check before. All of it is read from the saved
    checks (POST /seo/check-ranks: Google Search Console and the Places API); a keyword that was never checked says so, and one with no impressions says so."""
    cfg = organic.targeting(b)
    area = {"location": cfg["location"], "device": cfg["device"], "language": cfg["language"], "language_name": LANGUAGES.get(cfg["language"][:2].lower(), cfg["language"].upper())}
    area["label"] = " · ".join([area["location"], area["device"], area["language_name"]])
    tracked = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True)).order_by(Keyword.keyword)))
    latest: dict[str, KeywordRankLog] = {}
    for r in db.scalars(select(KeywordRankLog).where(KeywordRankLog.business_id == b.id).order_by(KeywordRankLog.day, KeywordRankLog.id)):
        latest[r.keyword] = r  # oldest first, so the last one kept is the newest
    rows = []
    for k in tracked:
        r = latest.get(k.keyword)
        sc = bool(r and r.source == "search_console")  # Google Search Console's average position (newer rows); older rows were live result checks
        depth = None if sc else ((r.depth or 20) if r else None)
        rank = r.rank if r else None
        page = (r.rank_page or organic.page_of(rank)) if rank else None
        first = None
        if r and r.serp:
            first = next((x.get("d") for x in r.serp if x.get("p") == 1), None) or (r.serp[0].get("d") if r.serp else None)
        maps_checked = bool(r and r.maps_total is not None)
        maps_rank = r.maps_rank if r else None
        change = (k.prev_rank - k.rank) if (k.prev_rank is not None and k.rank is not None) else None  # + = moved up
        rows.append({
            "keyword": k.keyword, "checked": bool(r),
            "organic": {"found": rank is not None, "position": rank, "page": page, "position_on_page": organic.position_on_page(rank), "url": r.url if r else None,
                        "depth_checked": depth, "change_vs_previous": change, "previous_position": k.prev_rank,
                        "average_position": r.position if r else None, "clicks": r.clicks if r else None, "impressions": r.impressions if r else None, "source": r.source if r else None,
                        "label": None if not r else ((f"Average position {r.position:g}" if r.position else f"Position {rank}") if (sc and rank) else "No impressions on Google yet (last 28 days)" if sc else
                                                     f"Page {page}, position {organic.position_on_page(rank)}" if rank else f"Not in the top {depth}")},
            "maps": {"checked": maps_checked, "found": maps_rank is not None, "position": maps_rank, "in_pack": bool(maps_rank and maps_rank <= 3),
                     "listing": r.maps_listing if r else None, "total": r.maps_total if r else None,
                     "label": None if not maps_checked else (f"#{maps_rank} in Maps" if maps_rank else "Not in Maps results")},
            "who_is_first": {"domain": first, "maps": r.maps_first if r else None},
            "last_checked_at": (r.checked_at or datetime.combine(r.day, datetime.min.time(), tzinfo=timezone.utc)).isoformat() if r else None,
        })
    for row in rows:
        row["bucket"] = _bucket(row)
    summary = {"keywords": len(rows), "checked": sum(1 for x in rows if x["checked"]), "page1": 0, "page2": 0, "page3plus": 0, "not_found": 0, "in_pack": 0, "unchecked": 0}
    for row in rows:
        summary[row["bucket"]] += 1
        summary["in_pack"] += row["maps"]["in_pack"]
    ready = _rank_ready(db, b)
    state = "needs_google" if (not ready and not summary["checked"]) else "no_data" if not summary["checked"] else "ok"
    return {"state": state, "rank_ready": ready, "website": b.website, "domain": organic.host(b.website) or None, "area": area, "depth": organic.DEPTH, "summary": summary, "rows": rows,
            "last_checked_at": max((x["last_checked_at"] for x in rows if x["last_checked_at"]), default=None)}


@router.get("/device-positions")
def device_positions(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Tracked keywords' Search Console position, impressions and clicks on desktop, mobile and tablet (28 days)."""
    from ..services import google_rank  # noqa: PLC0415
    tracked = [k.keyword for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True)).order_by(Keyword.keyword))]
    base = {"tracked": len(tracked), "rank_ready": _rank_ready(db, b)}
    if not organic.host(b.website):
        return {**base, "state": "no_website"}
    if not tracked:
        return {**base, "state": "no_keywords"}
    if not base["rank_ready"]:
        return {**base, "state": "needs_google"}
    try:
        return {**base, "state": "ok", **google_rank.device_positions(db, b, tracked)}
    except google_rank.RankCheckError as exc:
        return {**base, "state": "error", "message": str(exc)}


@router.get("/position-landscape")
def position_landscape(days: int = 30, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Visibility, estimated traffic, positions, movers, tags, competitors, SERP features, pages and cannibalization of the tracked
    keywords over the last `days`, computed from the saved rank checks (services/landscape.py)."""
    days = max(7, min(days, 365))
    me = organic.host(b.website)
    today = datetime.now(timezone.utc).date()
    start = date.fromordinal(today.toordinal() - days)
    tracked = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))))
    base = {"domain": me or None, "days": days, "tracked": len(tracked), "rank_ready": _rank_ready(db, b)}
    if get_settings().rank_landscape_mock_on and me:
        obs, meta = landscape_svc.mock_obs(me, days, today)
        return {**base, **landscape_svc.landscape(obs, meta, me, start, today), "mock": True}
    if not me:
        return {**base, "state": "no_website"}
    if not tracked:
        return {**base, "state": "no_keywords"}
    logs = list(db.scalars(select(KeywordRankLog).where(KeywordRankLog.business_id == b.id, KeywordRankLog.day >= start)))
    meta = {k.keyword: {"volume": k.volume, "tag": k.cluster, "intent": k.intent or intent_of(k.keyword), "difficulty": k.difficulty, "cpc": k.cpc, "id": k.id} for k in tracked}
    registered = [c.website for c in db.scalars(select(Competitor).where(Competitor.business_id == b.id))]
    keep = {u.lower().replace("https://", "").replace("http://", "").removeprefix("www.").split("/")[0] for u in registered if u}
    out = landscape_svc.landscape(landscape_svc.from_logs([r for r in logs if r.keyword in meta]), meta, me, start, today, keep)
    return {**base, **out, "location": next((r.location for r in sorted(logs, key=lambda r: r.day, reverse=True) if r.location), None) or intel.default_location(b),
            "country": market.serp_country(b), "device": "desktop", "tracked_competitors": registered}


@router.get("/rank-report")
def rank_report(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Per tracked keyword: Google position, the page that ranks, who is ahead and what to do to move up
    (services/rank_report.py). Uses the saved rank checks and the latest on-page crawl."""
    me = organic.host(b.website)
    tracked = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))))
    base = {"domain": me or None, "tracked": len(tracked), "rank_ready": _rank_ready(db, b)}
    if not me:
        return {**base, "state": "no_website", "rows": []}
    if not tracked:
        return {**base, "state": "no_keywords", "rows": []}
    since = date.fromordinal(datetime.now(timezone.utc).date().toordinal() - 60)
    names = {k.keyword for k in tracked}
    logs = [r for r in db.scalars(select(KeywordRankLog).where(KeywordRankLog.business_id == b.id, KeywordRankLog.day >= since)) if r.keyword in names]
    onpage = _latest(db, b, "onpage")
    pages = {}
    for p in ((onpage.result or {}).get("pages", []) if onpage else []):
        pages[_path(p["url"])] = {"title": p.get("title"), "h1": p.get("h1"), "words": p.get("word_count"), "inbound": p.get("inbound"), "status": p.get("status"),
                                  "noindex": bool(p.get("noindex")), "images_missing_alt": p.get("images_missing_alt"), "schema": p.get("schema_types") or []}
    out = rank_report_svc.report(logs, tracked, me, pages)
    return {**base, "state": "ok" if any(r["checked"] for r in out["rows"]) else "no_data", "crawled": bool(onpage), **out}


@router.get("/organic-research")
def organic_research(days: int = 30, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Position changes and SERP features of the tracked keywords over the last `days`, from the saved rank checks."""
    days = max(7, min(days, 365))
    me = organic.host(b.website)
    today = datetime.now(timezone.utc).date()
    start = date.fromordinal(today.toordinal() - days)
    tracked = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))))
    base = {"domain": me or None, "days": days, "tracked": len(tracked), "rank_ready": _rank_ready(db, b)}
    if get_settings().rank_landscape_mock_on and me:
        obs, meta = landscape_svc.mock_obs(me, days, today)
        return {**base, **landscape_svc.organic_research(obs, meta, me, start, today), "mock": True}
    if not me:
        return {**base, "state": "no_website"}
    if not tracked:
        return {**base, "state": "no_keywords"}
    meta = {k.keyword: {"volume": k.volume, "tag": k.cluster, "intent": k.intent or intent_of(k.keyword)} for k in tracked}
    logs = [r for r in db.scalars(select(KeywordRankLog).where(KeywordRankLog.business_id == b.id, KeywordRankLog.day >= start)) if r.keyword in meta]
    return {**base, **landscape_svc.organic_research(landscape_svc.from_logs(logs), meta, me, start, today)}


class OverviewIn(BaseModel):
    keyword: str = Field(min_length=2, max_length=120)
    place: str | None = Field(default=None, max_length=120)  # one place inside the country (older callers)
    places: list[str] = Field(default_factory=list, max_length=5)  # target areas inside the country, any number up to five; empty = the whole country
    lite: bool = False  # only the ideas and the keyword's own figures: the country list and the world volume (the slowest parts) are left out
    country: str | None = Field(default=None, min_length=2, max_length=2)  # a country code; empty = the project's own
    refresh: bool = False  # read it again from the outside services (Update metrics); otherwise the kept report is shown


_COUNTRY_NAMES = {"IN": "India", "US": "United States", "GB": "United Kingdom", "AU": "Australia", "CA": "Canada", "AE": "United Arab Emirates", "SG": "Singapore", "DE": "Germany", "FR": "France",
                  "IT": "Italy", "ES": "Spain", "BR": "Brazil", "NL": "Netherlands", "ID": "Indonesia", "TR": "Turkey", "MX": "Mexico", "JP": "Japan", "NZ": "New Zealand", "ZA": "South Africa", "SA": "Saudi Arabia", "NG": "Nigeria", "KE": "Kenya", "PK": "Pakistan", "BD": "Bangladesh", "LK": "Sri Lanka", "MY": "Malaysia", "PH": "Philippines"}
_QUESTION = re.compile(r"^(what|how|why|when|where|which|who|can|does|do|is|are|should|will)\b")


_NOISE = frozenset({"a", "an", "the", "get", "more", "from", "can", "how", "to", "for", "in", "of", "and", "what", "is", "are", "do", "does", "i", "my", "you", "your", "with", "on", "at", "best", "top",
                    "near", "me", "should", "will", "why", "when", "where", "which", "who", "make", "use", "using"})


def _core_seeds(kw: str) -> list[str]:
    """The main words of a long question, longest first ("how can a clinic get more patients from google" -> "clinic patients google", then "clinic patients"), for when Google has nothing on the exact text."""
    words = [w for w in re.findall(r"[a-z0-9]+", kw.lower()) if w not in _NOISE]
    return [s for s in dict.fromkeys(" ".join(words[:n]) for n in (4, 3, 2)) if len(s.split()) >= 2 and s != kw]


def _idea_groups(kw: str, ideas: list[dict]) -> dict[str, list[dict]]:
    """Google's ideas split three ways: similar (carry every word of the keyword), related (the rest), questions (start with what, how, why...)."""
    words = [w for w in kw.split() if len(w) > 2]
    out: dict[str, list[dict]] = {"similar": [], "related": [], "questions": []}
    for i in ideas:
        k = i["keyword"].lower()
        if k == kw:
            continue
        row = {"keyword": i["keyword"], "volume": i["avg_monthly_searches"], "index": i["competition_index"], "competition": i["competition"], "cpc": i["high_top_of_page_bid"],
               "monthly": [{"year": m["year"], "month": m["month"], "searches": m["monthly_searches"]} for m in (i.get("monthly_search_volumes") or [])][-12:]}
        group = "questions" if _QUESTION.match(k) else "similar" if words and all(w in k for w in words) else "related"
        out[group].append(row)
    for g in out.values():
        g.sort(key=lambda r: -(r["volume"] or 0))
    return {k: {"total": len(v), "volume": sum(r["volume"] or 0 for r in v), "rows": v[:25],
                "all": [{"keyword": r["keyword"], "volume": r["volume"], "index": r["index"], "cpc": r["cpc"], "intent": intent_of(r["keyword"])} for r in v]} for k, v in out.items()}


def _clusters(kw: str, ideas: list[dict]) -> list[dict]:
    """Topics inside Google's ideas: the word (not in the keyword itself) that the most searched ideas share, with the biggest idea as the topic's name.
    {topic, label, volume, count, keywords: [{keyword, volume}]}: a keyword strategy built from what people really search."""
    seed = set(re.findall(r"[a-z0-9]+", kw.lower()))
    groups: dict[str, list[tuple[int, str]]] = {}
    for i in ideas:
        k, v = i["keyword"].lower(), i["avg_monthly_searches"] or 0
        if k == kw:
            continue
        for w in {w for w in re.findall(r"[a-z0-9]+", k) if len(w) > 2 and w not in seed and w not in _NOISE}:
            groups.setdefault(w, []).append((v, k))
    out, used = [], set()
    for w, members in sorted(groups.items(), key=lambda kv: -sum(v for v, _ in kv[1])):
        if len(members) < 3:
            continue
        members.sort(reverse=True)
        label = members[0][1]
        if label in used:
            continue
        used.add(label)
        out.append({"topic": w, "label": label, "volume": sum(v for v, _ in members), "count": len(members), "keywords": [{"keyword": k, "volume": v} for v, k in members[:10]]})
        if len(out) >= 12:
            break
    return out


def _variant(k: str, kw: str) -> bool:
    """True when `k` is the keyword itself written another way: the same words in another order, or a near spelling (Google counts those together and gives them the keyword's own volume)."""
    import difflib  # noqa: PLC0415
    a, b = k.lower().strip(), kw.lower().strip()
    if a == b:
        return True
    little = {"and", "the", "a", "an", "of", "in", "for", "to", "on"}
    ta, tb = sorted(set(re.findall(r"[a-z0-9]+", a)) - little), sorted(set(re.findall(r"[a-z0-9]+", b)) - little)
    return ta == tb or difflib.SequenceMatcher(None, a, b).ratio() >= 0.86


_Q_STARTS = ("what is", "what are", "what does", "how to", "how do", "how does", "how can", "how much", "why", "can", "does", "is", "are", "which", "when", "where", "who", "should")


def _questions(kw: str, geo: str | None, country: str) -> list[dict]:
    """Questions people type about the keyword: Google's own suggestions for "what is ...", "how to ..." and the rest, then each one's searches a month from the Keyword Planner."""
    from app.services.fanout import ThreadPoolExecutor  # noqa: PLC0415

    from ..services import countries, keywords  # noqa: PLC0415
    from ..services import google_ads_client as ads  # noqa: PLC0415
    gl = countries.gl(country)

    def ask(prefix: str) -> list[str]:
        try:
            return [s for s, _r in keywords.autocomplete(f"{prefix} {kw}", gl)]
        except Exception:  # noqa: BLE001 -- one prefix failing must not lose the others
            return []
    with ThreadPoolExecutor(max_workers=8) as pool:
        found = [s for part in pool.map(ask, _Q_STARTS) for s in part]
    words = set(re.findall(r"[a-z0-9]+", kw.lower()))
    qs = list(dict.fromkeys(s.lower().strip() for s in found if s.lower().startswith(_Q_STARTS) and words <= set(re.findall(r"[a-z0-9]+", s.lower())) and len(s) < 90))[:200]
    if not qs:
        return []
    try:
        got = ads.historical_metrics(qs, geo_target=geo or ads.geo_target_for(country))
    except Exception:  # noqa: BLE001 -- without volumes the questions are not listed
        return []
    return [{"keyword": q, "avg_monthly_searches": (got.get(q) or {}).get("volume"), "competition": (got.get(q) or {}).get("competition"), "competition_index": (got.get(q) or {}).get("competition_index"),
             "high_top_of_page_bid": (got.get(q) or {}).get("cpc"), "monthly_search_volumes": [{"year": m["year"], "month": m["month"], "monthly_searches": m["searches"]} for m in (got.get(q) or {}).get("monthly") or []]}
            for q in qs if (got.get(q) or {}).get("volume")]


def _world_volume(kw: str) -> int | None:
    """Searches a month for the keyword in every location at once (Google Keyword Planner with no location chosen)."""
    from ..services import google_ads_client as ads  # noqa: PLC0415
    try:
        return (ads.historical_metrics([kw], geo_target=None).get(kw) or {}).get("volume")
    except Exception:  # noqa: BLE001 -- no world figure only leaves the total out
        return None


def _by_country(kw: str, home: str | None) -> list[dict]:
    """The same keyword's searches per month and top-of-page bid in each country Google Ads is asked about (the home country first). A country Google gives nothing for is left out."""
    from ..services import google_ads_client as ads  # noqa: PLC0415
    codes = list(dict.fromkeys([c for c in [(home or "").upper()] if c in _COUNTRY_NAMES] + list(_COUNTRY_NAMES)))[:20]
    def ask(code: str) -> dict | None:
        try:
            got = ads.historical_metrics([kw], geo_target=ads.geo_target_for(code)).get(kw)
        except Exception:  # noqa: BLE001 -- one country failing must not hide the others
            return None
        return {"code": code, "name": _COUNTRY_NAMES[code], "volume": got["volume"], "cpc": got["cpc"], "index": got["competition_index"], "monthly": [{"year": m["year"], "month": m["month"], "searches": m["searches"]} for m in got.get("monthly") or []]} if got and got.get("volume") else None
    from app.services.fanout import ThreadPoolExecutor  # noqa: PLC0415
    with ThreadPoolExecutor(max_workers=8) as pool:  # the countries are asked together, not one after the other
        out = [r for r in pool.map(ask, codes) if r]
    total = sum(r["volume"] for r in out) or 1
    for r in out:
        r["share"] = round(r["volume"] * 100 / total, 1)
    return sorted(out, key=lambda r: -r["volume"])


class DifficultyIn(BaseModel):
    keyword: str = Field(min_length=2, max_length=120)
    country: str | None = Field(default=None, min_length=2, max_length=2)
    place: str | None = Field(default=None, max_length=120)
    places: list[str] = Field(default_factory=list, max_length=5)  # target areas: the results are read as Google shows them in the first one; the searches are added over all of them
    volume: int | None = None
    refresh: bool = False  # read it again from the outside services (Update metrics); otherwise the kept report is shown


class UrlIn(BaseModel):
    url: str = Field(min_length=4, max_length=600)
    keyword: str | None = Field(default=None, max_length=120)
    country: str | None = Field(default=None, min_length=2, max_length=2)


@router.post("/organic-rankings")
def organic_rankings(body: UrlIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Organic rankings of one page: the page itself, its site's strength, the searches Google says it is about, and (for the project's own pages) Search Console. The positions come next, a few at a time."""
    from ..services import organic_rankings as orx  # noqa: PLC0415
    from ..services import url_overview as uo  # noqa: PLC0415
    country = (body.country or "").upper() or market.serp_country(b)
    try:
        return orx.summary(db, b, body.url, body.keyword, country)
    except uo.UrlError as exc:
        raise HTTPException(400, str(exc)) from exc


class PositionsIn(BaseModel):
    url: str = Field(min_length=4, max_length=600)
    keywords: list[str] = Field(min_length=1, max_length=8)
    country: str | None = Field(default=None, min_length=2, max_length=2)
    also: str | None = Field(default=None, max_length=600)  # the address the page ended at after redirects


@router.post("/organic-rankings/positions")
def organic_positions(body: PositionsIn, b: Business = Depends(get_business)):
    """For each search: where the page is in Google's top 20, and the pages that are there. Read from Google now."""
    from ..services import organic_rankings as orx  # noqa: PLC0415
    country = (body.country or "").upper() or market.serp_country(b)
    return {"rows": orx.positions(body.url, country, [" ".join(k.lower().split()) for k in body.keywords], body.also)}


class DomainsIn(BaseModel):
    domains: list[str] = Field(min_length=1, max_length=8)


@router.post("/organic-rankings/authorities")
def organic_authorities(body: DomainsIn, b: Business = Depends(get_business)):
    """Domain Authority, referring domains and ranking keywords of a few sites (Moz through Apify)."""
    from ..services import organic_rankings as orx  # noqa: PLC0415
    return {"authorities": orx.authorities(body.domains)}


def _place_geo(b: Business, country: str, places: list[str] | str | None) -> tuple[str | None, str | list[str] | None]:
    """(the first place as Google's results are read for it, Google Ads' locations) for target areas inside the country; (None, None) for the whole country. Several areas are all sent to
    Google Ads, which adds their searches together; the results page can be read for one place only, the first."""
    names = [p.strip() for p in ([places] if isinstance(places, str) else (places or [])) if p and p.strip()]
    if not names:
        return None, None
    from ..services import keyword_locations  # noqa: PLC0415
    geos, first = [], None
    for n in names:
        try:
            geo, canonical = keyword_locations.resource(b, n, country)
        except Exception:  # noqa: BLE001 -- an area Google does not know is left out
            continue
        if geo:
            geos.append(geo)
            first = first or (canonical.replace(",", ", ") if canonical else None)
    return first, (geos if len(geos) > 1 else geos[0] if geos else None)


def _wanted(body) -> list[str]:
    return [*(body.places or []), *([body.place] if getattr(body, "place", None) else [])][:5]


class BatchIn(BaseModel):
    keywords: list[str] = Field(min_length=1, max_length=6)
    country: str | None = Field(default=None, min_length=2, max_length=2)
    place: str | None = Field(default=None, max_length=120)
    places: list[str] = Field(default_factory=list, max_length=5)


@router.post("/keyword-difficulty/batch")
def keyword_difficulty_batch(body: BatchIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The difficulty score of a few keywords at once (the ones listed in the ideas), each read from the real top 10 on Google. Authority figures are kept for a day, so repeats are cheaper."""
    from app.services.fanout import ThreadPoolExecutor  # noqa: PLC0415

    from ..services import keyword_difficulty as kd  # noqa: PLC0415
    from ..services import report_cache  # noqa: PLC0415
    country = (body.country or "").upper() or market.serp_country(b)
    places = _wanted(body)
    kept = {k: report_cache.get(db, b.id, "difficulty", k, country, places) for k in body.keywords}  # reports read before are shown from the database
    release_connection(db)  # nothing more is read from the database: the connection is not held while Google, Apify and Moz are asked
    location, geo = _place_geo(b, country, places)

    def one(k: str) -> dict:
        if kept.get(k) is not None and kept[k].get("score") is not None:
            return {"keyword": k, "score": kept[k]["score"], "from_saved": True}
        word = " ".join(k.lower().split())
        try:
            r = kd.score(word, country, use_cache=True, location=location, geo=geo)
            if r.get("score") is not None:
                report_cache.put(b.id, "difficulty", k, country, places, r)
                from ..services.competitor_keyword_report import share_kd_now  # noqa: PLC0415
                share_kd_now(b.id, k, r.get("score"))  # the same figure on the saved keywords, the Workspace and the competitor rows
            return {"keyword": k, "score": r.get("score")}
        except Exception as exc:  # noqa: BLE001 -- one keyword failing must not lose the others
            return {"keyword": k, "score": None, "error": str(exc)[:120]}
    with ThreadPoolExecutor(max_workers=3) as pool:
        return {"results": list(pool.map(one, body.keywords))}


@router.post("/keyword-difficulty")
def keyword_difficulty(body: DifficultyIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The SEO difficulty report of one keyword. Read once from Google and the authority services and kept: it is shown from the database until Update metrics asks for a fresh read."""
    from ..services import report_cache  # noqa: PLC0415
    country = (body.country or "").upper() or market.serp_country(b)
    places = _wanted(body)
    if not body.refresh:
        kept = report_cache.get(db, b.id, "difficulty", body.keyword, country, places)
        if kept is not None:
            return kept
    out = _difficulty_live(body, b, db)
    if isinstance(out, dict) and out.get("score") is not None:
        report_cache.put(b.id, "difficulty", body.keyword, country, places, out)
        from ..services.competitor_keyword_report import share_kd_now  # noqa: PLC0415
        share_kd_now(b.id, body.keyword, out.get("score"))
    return out


def _difficulty_live(body: DifficultyIn, b: Business, db: Session):
    """The SEO difficulty of one keyword from the real top 10 of Google: Domain Authority, Page Authority and referring domains of those sites, the SERP features, with the top 10, People also ask,
    related searches and ads of that results page."""
    from ..services import keyword_difficulty as kd  # noqa: PLC0415
    release_connection(db)  # nothing more is read from the database: the connection is not held while Google, Apify and Moz are asked
    country = (body.country or "").upper() or market.serp_country(b)
    location, geo = _place_geo(b, country, _wanted(body))
    try:
        return kd.score(" ".join(body.keyword.lower().split()), country, body.volume, location=location, geo=geo, domain=(urlparse(b.website or "").hostname or "") if b.website else None, fresh=body.refresh)
    except kd.DifficultyError as exc:
        raise HTTPException(502, str(exc)) from exc


@router.post("/keyword-overview")
def keyword_overview(body: OverviewIn, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The keyword overview. Read once from Keyword Planner and kept: shown from the database until Update metrics asks for a fresh read. Where the business stands is always current."""
    from ..services import report_cache  # noqa: PLC0415
    country = (body.country or "").upper() or market.serp_country(b)
    places = _wanted(body)
    kw = " ".join(body.keyword.lower().split())
    if not body.refresh:
        kept = report_cache.get(db, b.id, "overview", f"{kw}|{int(body.lite)}", country, places)
        if kept is not None:
            saved = db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == kw))
            if saved is not None and isinstance(kept.get("you"), dict):  # the rank of the project is not part of what is kept: it is read fresh from the database
                kept["you"] = {**kept["you"], "tracked": bool(saved.tracked), "rank": saved.rank, "prev_rank": saved.prev_rank, "checked_at": saved.rank_checked_at, "target_url": saved.target_url}
            return kept
    out = _overview_live(body, b, db)
    if isinstance(out, dict):
        report_cache.put(b.id, "overview", f"{kw}|{int(body.lite)}", country, places, out)
    return out


def _overview_live(body: OverviewIn, b: Business, db: Session):
    """One keyword from the Google Ads Keyword Planner: monthly searches and the 12-month trend, competition, the bid range and related ideas, for the business's country.
    Where the business stands comes from its saved keyword (its last rank check). The Planner has no results page, so no top 10 / Maps pack is shown here."""
    from ..services import google_ads_client as ads  # noqa: PLC0415
    if not keyword_metrics.enabled():
        raise HTTPException(400, "Keyword Overview uses the Google Ads Keyword Planner: set the GOOGLE_ADS_* values on the SEO backend.")
    kw = " ".join(body.keyword.lower().split())
    saved = db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == kw))  # the only database read of this endpoint: done first
    you = {"tracked": bool(saved and saved.tracked), "rank": saved.rank if saved else None, "prev_rank": saved.prev_rank if saved else None,
           "checked_at": saved.rank_checked_at if saved else None, "target_url": saved.target_url if saved else None}
    release_connection(db)  # so the connection is not held through the many Google Ads calls below
    country = (body.country or "").upper() or market.serp_country(b)
    geo, found_as = ads.geo_target_for(country), None
    wanted = _wanted(body)
    if wanted:
        from ..services import keyword_locations  # noqa: PLC0415
        geos, names = [], []
        for n in wanted:
            try:
                res, canonical = keyword_locations.resource(b, n, country)
            except ads.GoogleAdsError as exc:
                raise HTTPException(502, "Google Ads did not answer: " + ("; ".join(getattr(exc, "details", []) or []) or str(exc))[:200]) from exc
            if not res:
                raise HTTPException(404, f"Google has no location called \"{n}\".")
            geos.append(res)
            names.append(canonical or n)
        geo, found_as = (geos if len(geos) > 1 else geos[0]), ", ".join(names)
    try:
        ideas = ads.keyword_ideas([kw], limit=1500, include_monthly=True, geo_target=geo)
    except ads.GoogleAdsNotConfigured as exc:
        raise HTTPException(400, str(exc)) from exc
    except ads.GoogleAdsError as exc:
        raise HTTPException(502, "Google Ads did not answer: " + ("; ".join(getattr(exc, "details", []) or []) or str(exc))[:200]) from exc
    ideas_from = None
    if len(ideas) <= 1:  # a very specific keyword has no ideas of its own: the ideas of its main words are offered instead (and said so)
        for seed in _core_seeds(kw):
            try:
                more = [i for i in ads.keyword_ideas([seed], limit=1500, include_monthly=True, geo_target=geo) if i["keyword"].lower() != kw]
            except ads.GoogleAdsError:
                more = []
            if len(more) > 1:
                ideas, ideas_from = ideas + more, seed
                break
    exact = next((i for i in ideas if i["keyword"].lower() == kw), None)
    try:
        got = ads.historical_metrics([kw], geo_target=geo).get(kw)
    except ads.GoogleAdsError:
        got = None
    if got:  # the exact keyword's own figures; the same ones the country list and every other card use
        exact = {**(exact or {}), "avg_monthly_searches": got["volume"], "competition": got["competition"], "competition_index": got["competition_index"], "low_top_of_page_bid": got.get("cpc_low"),
                 "high_top_of_page_bid": got["cpc"], "cpc_avg": got.get("cpc_avg"), "monthly_search_volumes": [{"year": m["year"], "month": m["month"], "monthly_searches": m["searches"]} for m in got.get("monthly") or []]}
        ms = [m["searches"] for m in got.get("monthly") or []]
        if len(ms) >= 6 and sum(ms[-6:-3]):
            exact["three_month_change"] = round((sum(ms[-3:]) - sum(ms[-6:-3])) * 100 / sum(ms[-6:-3]), 1)
        if len(ms) >= 12 and ms[0]:
            exact["yoy_change"] = round((ms[-1] - ms[0]) * 100 / ms[0], 1)
    listing = [i for i in ideas if not _variant(i["keyword"], kw)]  # the keyword's own spellings and word orders are not ideas
    groups = _idea_groups(kw, listing)
    asked = _questions(kw, geo, country)  # Google rarely lists questions as ideas: the ones people type into Google are asked of its suggestions, then measured
    if asked:
        groups["questions"] = _idea_groups(kw, asked)["questions"]
    world = [] if body.lite else _by_country(kw, country)
    monthly = [{"year": m["year"], "month": m["month"], "searches": m["monthly_searches"]} for m in (exact or {}).get("monthly_search_volumes", [])][-12:]
    ci = (exact or {}).get("competition_index")
    return {
        "keyword": kw, "location": intel.default_location(b), "country": country, "place": found_as, "intent": intent_of(kw), "source": "Google Ads Keyword Planner",
        "found": exact is not None,
        "metrics": {"volume": (exact or {}).get("avg_monthly_searches"), "competition": (exact or {}).get("competition"), "competition_index": ci,
                    "difficulty": ci if (exact or {}).get("competition") not in (None, "UNSPECIFIED") else None,
                    "cpc_low": (exact or {}).get("low_top_of_page_bid"), "cpc_high": (exact or {}).get("high_top_of_page_bid"), "cpc_avg": (exact or {}).get("cpc_avg"),
                    "density": round(ci / 100, 2) if ci is not None else None,
                    "three_month_change": (exact or {}).get("three_month_change"), "yoy_change": (exact or {}).get("yoy_change"), "monthly": monthly},
        "ideas": [{"keyword": i["keyword"], "volume": i["avg_monthly_searches"], "competition": i["competition"], "index": i["competition_index"], "cpc": i["high_top_of_page_bid"]} for i in ideas if i["keyword"].lower() != kw][:40],
        "groups": groups, "clusters": _clusters(kw, listing), "countries": world, "world_volume": None if body.lite else _world_volume(kw), "ideas_from": ideas_from,
        "you": you,
    }


def _crawl_job(db: Session, business_id: int, max_pages: int) -> None:
    b = db.get(Business, business_id)
    if b:
        audits.run(db, b, "onpage", max_pages=max_pages)


@router.post("/crawl-pages", status_code=202)
def crawl_pages(background: BackgroundTasks, pages: int = 150, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Crawl the whole site in the background (sitemap first, then links) and save every page for Top Pages and Position Tracking."""
    if not b.website:
        raise HTTPException(400, "Add the project's website first.")
    if _crawl_running(db, b):
        return {"status": "running"}
    log(db, user.name, "site_crawl_started", b.id)
    db.commit()
    background.add_task(durable(_crawl_job, b.id, max(10, min(pages, 300))))
    return {"status": "queued"}


def _crawl_running(db: Session, b: Business) -> bool:
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=15)
    return bool(db.scalar(select(func.count()).select_from(Audit).where(Audit.business_id == b.id, Audit.kind == "onpage", Audit.status == "running", Audit.started_at >= cutoff)))


TRACK_DEFAULTS = {"engines": ["google"], "device": "desktop", "location": None, "language": "en", "map_name": None}


class TrackCampaignIn(BaseModel):
    """A Position Tracking campaign: where and how a project's keywords are checked, and the keywords."""
    engines: list[Literal["google", "chatgpt", "gemini"]] = Field(default_factory=lambda: ["google"], min_length=1)
    device: Literal["desktop", "mobile", "tablet"] = "desktop"
    location: str | None = Field(default=None, max_length=160)
    language: str = Field(default="en", max_length=5)
    map_name: str | None = Field(default=None, max_length=160)
    keywords: list[str] = Field(default_factory=list, max_length=100)
    check_now: bool = False


@router.get("/track-config")
def get_track_config(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The project's tracking targeting, and suggested keywords to start with (what a customer would type, with the place in it)."""
    cfg = {**TRACK_DEFAULTS, **(b.track_config or {})}
    have = {k.keyword for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True)))}
    return {**cfg, "location": cfg["location"] or intel.default_location(b), "website": b.website, "name": b.name, "tracked": sorted(have),
            "suggestions": [k for k in intel.default_keywords(b)[:24] if k not in have], "rank_ready": _rank_ready(db, b),
            "ai_engines": [e for e in ("ChatGPT", "Gemini") if e in geo._engines()]}


@router.put("/track-campaign")
def track_campaign(body: TrackCampaignIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Save the targeting, track the chosen keywords and, when asked, check their positions now."""
    b.track_config = {"engines": body.engines, "device": body.device, "location": (body.location or "").strip() or None, "language": body.language or "en", "map_name": (body.map_name or "").strip() or None}
    added = 0
    for text in body.keywords:
        text = " ".join(text.lower().split())
        if len(text) < 2:
            continue
        k = db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == text))
        if not k:
            db.add(Keyword(business_id=b.id, keyword=text, tracked=True))
            added += 1
        elif not k.tracked:
            k.tracked = True
            added += 1
    log(db, user.name, "tracking_set_up", b.id, keywords=added, engines=body.engines)
    db.commit()
    out: dict = {"saved": True, "keywords_added": added, "note": None, "checked": None}
    notes = []
    if body.device != "desktop":
        notes.append("Google results are read for desktop only for now: the device is saved, but positions are still desktop positions.")
    if any(e != "google" for e in body.engines):
        notes.append("ChatGPT and Gemini answers are tracked as prompts in AI Search Visibility, not as positions.")
    if body.check_now:
        try:
            res = organic.check(db, b, None)
            out["checked"] = {"keywords": res["checked"], "credits": res["credits"]}
        except organic.RankCheckError as exc:
            notes.append(f"Positions could not be checked yet: {exc}")
        db.commit()
    out["note"] = " ".join(notes) or None
    return out


class LinkAccountIn(BaseModel):
    connection_id: int | None = None


@router.post("/link-account")
def link_account(body: LinkAccountIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Choose which connected Google account this project uses for Search Console (or none)."""
    if body.connection_id is not None:
        c = db.get(GoogleConnection, body.connection_id)
        if not c or c.status != "active" or not owns_connection(user, c):
            raise HTTPException(404, "That Google account is not connected.")
    b.connection_id = body.connection_id
    access.forget()  # the checklist's remembered Google look-ups belonged to the old link
    log(db, user.name, "google_account_linked", b.id, connection=body.connection_id)
    db.commit()
    return {"connection_id": b.connection_id}


@router.get("/subdomains")
def subdomains(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Every subdomain of the site we can find (certificate logs, the crawl's links, Google results), each checked live."""
    from ..services import subdomains as sub
    me = organic.host(b.website)
    if not me:
        raise HTTPException(400, "Add the project's website first.")
    parts = me.split(".")
    root = ".".join(parts[-3:]) if len(parts) >= 3 and parts[-2] in ("co", "com", "org", "net", "ac", "gov") else ".".join(parts[-2:])
    onpage = _latest(db, b, "onpage")
    links = [l.get("href", "") for p in (onpage.result or {}).get("pages", []) if onpage for l in (p.get("links") or [])] + [p["url"] for p in (onpage.result or {}).get("pages", [])] if onpage else []
    logs = db.scalars(select(KeywordRankLog.serp).where(KeywordRankLog.business_id == b.id).order_by(KeywordRankLog.day.desc()).limit(200))
    ranking = {x.get("d") for serp in logs for x in (serp or []) if x.get("d")}
    return sub.discover(root, links, sorted(ranking), [])


@router.get("/top-pages-report")
def top_pages_report(days: int = 30, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Every page of the site any real source knows, one row each: crawl facts, Google positions (saved rank checks) and traffic and
    referring domains (data provider, when connected), and the AI answers that cite it (services/top_pages.py)."""
    days = max(7, min(days, 365))
    me = organic.host(b.website)
    today = datetime.now(timezone.utc).date()
    start = date.fromordinal(today.toordinal() - days)
    base = {"domain": me or None, "days": days}
    if not me:
        return {**base, "state": "no_website"}
    crawl = top_pages(b, db)
    payload = domain_intel_report(country=None, refresh=False, b=b, db=db)

    def sec(key: str):
        s = payload.get(key) if payload.get("state") == "ok" else None
        return s["data"] if s and s.get("ok") else None
    index = {"pages": sec("pages"), "indexed": sec("indexed_pages"), "history": sec("history")}
    tracked = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))))
    meta = {k.keyword: {"volume": k.volume, "intent": k.intent, "difficulty": k.difficulty, "cpc": k.cpc} for k in tracked}
    if get_settings().rank_landscape_mock_on:
        obs, meta = landscape_svc.mock_obs(me, days, today)
    else:
        obs = landscape_svc.from_logs([r for r in db.scalars(select(KeywordRankLog).where(KeywordRankLog.business_id == b.id, KeywordRankLog.day >= start)) if r.keyword in meta])
    results = list(db.scalars(select(GeoResult).where(GeoResult.business_id == b.id).order_by(GeoResult.created_at.desc()).limit(2000)))
    geo_rows = [{"prompt_id": g.prompt_id, "engine": g.engine, "urls": g.cited_urls or [], "day": g.created_at.date().isoformat() if g.created_at else None} for g in results]
    out = top_pages_svc.build(crawl["pages"], obs, meta, geo_rows, index, me, start, today, db.query(GeoPrompt).filter(GeoPrompt.business_id == b.id).count())
    return {**base, "state": "ok", "intel_state": payload.get("state"), "internal": payload.get("internal"), "country_name": payload.get("country_name"), "markets": payload.get("markets"),
            "audited_at": crawl.get("audited_at"), "crawling": _crawl_running(db, b), "rank_ready": _rank_ready(db, b), "mock": bool(payload.get("mock")) or get_settings().rank_landscape_mock_on, "geo_source": results[0].data_source if results else None, **out}


def _ai_search(db: Session, b: Business, host: str) -> dict:
    """Does AI answer with the business? From the AI visibility results already stored: mentions, the pages AI cites, per engine."""
    latest: dict[tuple[int, str], GeoResult] = {}
    for g in db.scalars(select(GeoResult).where(GeoResult.business_id == b.id).order_by(GeoResult.created_at.desc()).limit(2000)):
        latest.setdefault((g.prompt_id, g.engine), g)
    if not latest:
        return {"measured": False, "prompts": db.query(GeoPrompt).filter(GeoPrompt.business_id == b.id).count(), "engines": []}
    engines: dict[str, dict] = {}
    for (_, eng), g in latest.items():
        e = engines.setdefault(eng, {"engine": eng, "checked": 0, "mentions": 0, "cited": 0})
        e["checked"] += 1
        e["mentions"] += 1 if g.mentioned else 0
        e["cited"] += sum(1 for u in (g.cited_urls or []) if gsc.host_of(u) == host)
    for e in engines.values():
        e["visibility"] = round(e["mentions"] / e["checked"] * 100)
    total = sum(e["checked"] for e in engines.values())
    return {"measured": True, "visibility": round(sum(e["mentions"] for e in engines.values()) / total * 100), "mentions": sum(e["mentions"] for e in engines.values()),
            "cited_pages": sum(e["cited"] for e in engines.values()), "engines": sorted(engines.values(), key=lambda e: -e["visibility"]),
            "data_source": next(iter(latest.values())).data_source}


def _brand_terms(b: Business, host: str) -> list[str]:
    """What makes a keyword "branded": the domain's name and the business name."""
    name = re.sub(r"[^a-z0-9 ]", "", (b.name or "").lower()).strip()
    return list(dict.fromkeys(t for t in (host.split(".")[0], name, name.replace(" ", "")) if len(t) >= 3))


from ..services import gsc_access  # noqa: E402

_find_owner = gsc_access.find_owner
_own_connections = gsc_access.own_connections
_search_console = gsc_access.search_console


@router.get("/domain-intel")
def domain_intel_report(country: str | None = None, refresh: bool = False, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The site's Google data (Search Console): organic clicks, queries, pages, countries and history, cached (see services/google_intel.py).
    Figures Google has no API for (authority, backlinks, competitor traffic, ads) come back as unavailable sections."""
    host = gsc.host_of(b.website)
    internal = domain_checks.is_internal(b)
    limits = domain_checks.limits_for(internal)
    codes = market.target_countries(b)
    cc = countries.code(country) if country else codes[0]
    out: dict = {"domain": host or None, "internal": internal, "limits": limits, "country": cc, "country_name": countries.name(cc),
                 "markets": [{"code": c, "name": countries.name(c)} for c in codes], "state": "ok", "source": "google_search_console"}
    out["brand"] = _brand_terms(b, host)
    if not host or host in domain_checks.PLACEHOLDER_HOSTS:
        return {**out, "state": "no_website"}
    state, message, sc, site = _search_console(db, b, host)
    if state != "ok":
        return {**out, "state": state, "message": message}
    out["account"] = message
    tier = "internal" if internal else "client"
    brand = out["brand"]
    main = google_intel.cached(db, f"g1:{cc}", host, tier, limits["cache_days"], refresh, lambda: google_intel.fetch(sc, site, cc, limits, brand))
    table = google_intel.cached(db, "g1-countries:" + ",".join(codes[:6]), host, tier, limits["cache_days"], refresh, lambda: google_intel.by_country(sc, site, codes))
    return {**out, **main["data"], "by_country": table["data"], "fetched_at": main["fetched_at"], "cached": main["cached"]}


@router.get("/domain")
def domain(range: str = "3m", country: str | None = None, device: str | None = None, connection_id: int | None = None,
           b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Domain overview from real sources: Google traffic from Search Console (the connected Google account), AI
    visibility from the stored AI checks, and keyword positions from the rank checks. Authority, backlinks and paid
    figures need a link index or Google Ads and are reported as unavailable, never estimated."""
    host = gsc.host_of(b.website)
    internal = domain_checks.is_internal(b)
    out: dict = {"domain": host or None, "name": b.name, "internal": internal, "limits": domain_checks.limits_for(internal), "market": market.summary(b), "range": range if range in gsc.RANGES else "3m",
                 "ai": _ai_search(db, b, host), "traffic": {"state": "not_connected"}, "unavailable": {}}
    conns = _own_connections(db, b, connection_id, host=host)
    # The accounts offered to pick from are only listed while the project has none of its own.
    pickable = [] if conns else list(db.scalars(select(GoogleConnection).where(GoogleConnection.status == "active", GoogleConnection.refresh_token_enc.is_not(None), GoogleConnection.connected_by == f"user {b.owner_id}").order_by(GoogleConnection.email)))
    out["traffic"]["accounts"] = [{"id": c.id, "email": c.email, "search_console": gsc.has_scope(c)} for c in (conns or pickable)]
    out["traffic"]["linked"] = bool(b.connection_id)
    release_connection(db)  # the accounts are read: no connection is held while Search Console answers (several requests of up to 40 s)
    if not host:
        out["traffic"] = {"state": "no_website", "message": "Add the project's website first: Search Console is matched by its domain."}
    elif not conns:
        out["traffic"].update(message="No Google account is linked to this project. Connect the account that owns this site in Search Console (Integrations) and link it to the project.")
    elif not any(gsc.has_scope(c) for c in conns):
        out["traffic"].update(state="scope_missing", message="The connected Google account hasn't granted Search Console access. Connect it again to add it.")
    else:
        conn = next(c for c in conns if gsc.has_scope(c))
        try:
            sc = gsc.SearchConsole(conn)
            site = gsc.match_property(sc.sites(), host)
            if not site:
                sites = sc.sites()
                unverified = [x["siteUrl"] for x in sites if x.get("permissionLevel") == "siteUnverifiedUser" and host in x["siteUrl"]]
                if unverified:
                    msg = (f"{conn.email} is listed on {unverified[0]} only as an unverified user, and Google returns no data at that level. Ask the site's owner to add it as a Full user in Search Console "
                           "(Settings > Users and permissions), or verify ownership of the property with this account.")
                else:
                    msg = f"{conn.email} has no verified Search Console property for {host}. Add and verify the site in Search Console, or link the account that owns it."
                out["traffic"].update(state="no_property", account=conn.email, message=msg)
            else:
                out["traffic"].update(state="ok", account=conn.email, report=gsc.report(sc, site, out["range"], country, device))
        except GbpError as exc:
            out["traffic"].update(state="error", message=str(exc))
    kws = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id)))
    out["rankings"] = {"tracked": len(kws), "ranking": sum(1 for k in kws if k.rank), "checked_at": max((k.rank_checked_at for k in kws if k.rank_checked_at), default=None)}
    own = own_site_links(db, b.id)
    out["links"] = {"available": bool(own and own["backlinks"]), "source": "codigix_bot", "domain": own["domain"] if own else None,
                    "backlinks": own["backlinks"] if own else None, "referring_domains": own["referring_domains"] if own else None, "authority": None,
                    "reason": None if own and own["backlinks"] else (
                        "Our Discovery bot has not found backlinks yet: open Backlink Intelligence and run it." if own
                        else "Add your site under Backlink Intelligence and run the Discovery bot to see your backlinks.")}
    out["checks"] = domain_checks.checks(db, b, internal, out["traffic"])
    out["unavailable"]["paid"] = "Paid traffic and paid keywords come from Google Ads or a paid index; they aren't available for this project."
    return out
