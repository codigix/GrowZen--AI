"""Backlink report and crawler status from our own deployed backlink crawler (CRAWLER_URL / CRAWLER_API_KEY).

GET /backlink-intel/crawler/report?domain=...   one domain: totals, referring domains, anchors, recent backlinks and history
GET /backlink-intel/crawler/status              the crawler's own health: workers, domains and links found, discovery sources

Read-only. Only what the crawler has stored is returned: a domain it has not seen says so, nothing is estimated."""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..auth import current_user
from ..db import get_db
from ..deps import get_business
from ..models import Business
from ..services import crawler_client as cc, provider_cache
from . import sync

router = APIRouter(prefix="/backlink-intel/crawler", tags=["backlinks"], dependencies=[Depends(current_user)])


def _guard(fn, *a, **kw):
    try:
        return fn(*a, **kw)
    except cc.CrawlerError as exc:
        raise HTTPException(503, str(exc)) from exc


@router.get("/report")
def report(domain: str = Query(min_length=3, max_length=300), limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0)) -> dict:
    try:
        name = cc.normalize_domain(domain)
    except ValueError:
        raise HTTPException(422, f"Not a valid domain: {domain!r}") from None
    b = _guard(cc.backlinks, name, page=offset // limit + 1, page_size=limit)
    rd = _guard(cc.referring_domains, name, page_size=100)
    an = _guard(cc.anchors, name)
    hi = _guard(cc.history, name, 30)
    return {"domain": name, "status": b.get("status"), "message": b.get("message"),
            "total_backlinks": b.get("total_backlinks", 0), "verified_backlinks": b.get("verified_backlinks", 0),
            "total_referring_domains": b.get("total_referring_domains", 0), "limit": limit, "offset": offset,
            "backlinks": b.get("backlinks", []), "referring_domains": rd.get("referring_domains", [])[:100],
            "anchors": an.get("anchors", [])[:50], "history": hi.get("events", [])}


@router.get("/status")
def status() -> dict:
    g = _guard(cc.global_status)
    d = _guard(cc.discovery_status)
    workers = [{k: w.get(k) for k in ("name", "status", "healthy", "runs", "errors", "last_success_at")} for w in g.get("workers", [])]
    return {"paused": g.get("paused"), "workers": workers, "discovered_domains": g.get("discovered_domains"), "discovered_urls": g.get("discovered_urls"),
            "outgoing_links": g.get("outgoing_links"), "domains_by_status": g.get("domains_by_status"), "urls_by_status": g.get("urls_by_status"),
            "sources": [{k: s.get(k) for k in ("name", "enabled", "status", "items_imported", "last_run")} for s in d.get("sources", [])]}


GAP_KIND = "crawler_gap"
GAP_FRESH_DAYS = 0.25  # six hours

biz_router = APIRouter(prefix="/businesses/{business_id}/backlink-intel/crawler", tags=["backlinks"], dependencies=[Depends(current_user)])


@biz_router.get("/competitor-backlinks")
def competitor_backlinks(competitor: str = Query(min_length=3, max_length=300), page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
                         b: Business = Depends(get_business)) -> dict:
    """The backlinks of one of this business's competitors (its referring domains and the pages that link to it), page by page, from our crawler."""
    domain = sync._domain_of(b.website)
    if not domain:
        raise HTTPException(422, "This project has no website.")
    try:
        comp = cc.normalize_domain(competitor)
    except ValueError:
        raise HTTPException(422, f"Not a valid domain: {competitor!r}") from None
    listed = _guard(cc.business_competitors, domain).get("competitors", [])
    if comp not in {(c.get("domain") or c.get("competitor_domain")) for c in listed}:
        raise HTTPException(404, f"{comp} is not one of this business's competitors on the crawler.")
    r = _guard(cc.competitor_backlinks, comp, page=page, page_size=page_size)
    return {"competitor": r.get("competitor"), "pagination": r.get("pagination"), "links": [
        {"id": x.get("id"), "source_url": x.get("source_url"), "source_domain": x.get("source_domain"), "target_url": x.get("destination_url"), "anchor": x.get("anchor_text"),
         "follow": x.get("link_class") or ("nofollow" if x.get("is_nofollow") else "follow"), "link_type": x.get("link_type"), "placement": x.get("placement"), "domain_rating": x.get("domain_rating"),
         "published_at": x.get("published_at"), "first_seen": x.get("first_seen"), "last_seen": x.get("last_seen"), "first_ingested_at": x.get("first_ingested_at")} for x in r.get("items") or []]}


@biz_router.get("/competitor-referring-domains")
def competitor_referring_domains(competitor: str = Query(min_length=3, max_length=300), page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
                                 b: Business = Depends(get_business)) -> dict:
    """The sites that link to one of this business's competitors, most links first, with how many links, how many follow, and when they were seen."""
    domain = sync._domain_of(b.website)
    if not domain:
        raise HTTPException(422, "This project has no website.")
    try:
        comp = cc.normalize_domain(competitor)
    except ValueError:
        raise HTTPException(422, f"Not a valid domain: {competitor!r}") from None
    listed = _guard(cc.business_competitors, domain).get("competitors", [])
    if comp not in {(c.get("domain") or c.get("competitor_domain")) for c in listed}:
        raise HTTPException(404, f"{comp} is not one of this business's competitors on the crawler.")
    r = _guard(cc.competitor_referring_domains, comp, page=page, page_size=page_size)
    return {"competitor": r.get("competitor"), "pagination": r.get("pagination"), "domains": [
        {"domain": x.get("referring_domain"), "backlinks": x.get("backlinks_count"), "follow": x.get("follow_count"), "nofollow": x.get("nofollow_count"), "sponsored": x.get("sponsored_count"),
         "ugc": x.get("ugc_count"), "pages": x.get("source_pages_count"), "linked_pages": x.get("linked_pages_count"), "domain_rating": x.get("domain_rating"),
         "first_seen": x.get("first_seen"), "last_seen": x.get("last_seen")} for x in r.get("items") or []]}


@biz_router.get("/gap")
def gap(competitor: str | None = Query(None, max_length=300), limit: int = Query(200, ge=1, le=2000), cursor: str | None = Query(None, max_length=512), refresh: bool = Query(False), b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Competitor backlink gap from our crawler for this business: who links the competitors but not the business. `competitor` (a domain) narrows it to
    one competitor; without it all of the business's competitors are included. Also returns the competitors to choose from."""
    domain = sync._domain_of(b.website)
    if not domain:
        raise HTTPException(422, "This project has no website, so there is no domain to compare.")
    if competitor:
        try:
            competitor = cc.normalize_domain(competitor)
        except ValueError:
            raise HTTPException(422, f"Not a valid domain: {competitor!r}") from None
    key = f"v3|{domain}|{competitor or ''}|{limit}|{cursor or ''}"
    if not refresh:  # the crawler is a separate service and its gap report is slow: keep the last answer for a while (Refresh asks for a new one)
        kept = provider_cache.get(GAP_KIND, key, GAP_FRESH_DAYS)
        if kept is not None:
            return {**kept, "cached": True}
    g_all = None
    try:
        listed = cc.business_competitors(domain).get("competitors", [])
        choices = [{"domain": c.get("domain") or c.get("competitor_domain"), "status": c.get("sync_status") or c.get("discovery_status"),
                    "known_backlinks": c.get("backlink_count", c.get("known_backlinks", 0)), "referring_domains": c.get("referring_domains_count"),
                    "follow": c.get("follow_count"), "nofollow": c.get("nofollow_count"), "added_at": c.get("added_at"), "last_synced_at": c.get("last_synced_at"),
                    "next_refresh_at": c.get("next_refresh_at"), "quality": c.get("sync_quality"), "error": c.get("last_error"), "provider_total": c.get("provider_total")} for c in listed]
    except cc.CrawlerError as exc:
        # The crawler's competitor list can fail for one business (a 500 from its side) while its gap report still works: the gap report names the
        # same competitors, so take the choices from it instead of showing nothing.
        g_all = _guard(cc.backlink_gap, domain, None, 1, None)
        if not g_all.get("competitors"):
            raise HTTPException(503, str(exc)) from exc
        choices = [{"domain": c.get("domain"), "status": c.get("sync_status"), "known_backlinks": c.get("backlink_count")} for c in g_all["competitors"]]
    choices = [c for c in choices if c["domain"] and not c["domain"].startswith(".")]  # a malformed entry such as ".edu.in" is not a website to compare
    if competitor and competitor not in {c["domain"] for c in choices}:
        raise HTTPException(404, f"{competitor} is not one of this business's competitors on the crawler.")
    if not choices:
        return {"business_domain": domain, "competitors_available": [], "selected": None, "gap": None}
    g = _guard(cc.backlink_gap, domain, competitor, limit, cursor)
    out = {"business_domain": domain, "competitors_available": choices, "selected": competitor, "gap": g}
    try:
        provider_cache.put(GAP_KIND, key, out)
    except Exception:  # noqa: BLE001 - failing to keep the answer must never fail the page
        pass
    return out
