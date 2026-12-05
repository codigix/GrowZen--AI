"""Client for our own deployed backlink crawler (CRAWLER_URL + CRAWLER_API_KEY).

Reads only what the crawler has stored. A missing setting or an unreachable crawler raises CrawlerError with the reason;
nothing is ever invented."""
from typing import Any
from urllib.parse import quote

import httpx

from ..config import get_settings


class CrawlerError(Exception):
    pass


def _client() -> httpx.Client:
    s = get_settings()
    if not s.crawler_enabled:
        raise CrawlerError("The backlink crawler is not set up: add CRAWLER_URL and CRAWLER_API_KEY to the backend settings.")
    key = s.crawler_api_key.strip()
    header = s.crawler_auth_header.strip() or "X-API-Key"
    value = f"Bearer {key}" if header.lower() == "authorization" else key
    return httpx.Client(base_url=s.crawler_url.strip().rstrip("/"), headers={header: value}, timeout=s.crawler_timeout_seconds)


def _call(method: str, path: str, **kw: Any) -> Any:
    try:
        with _client() as c:
            r = c.request(method, path, **kw)
    except httpx.HTTPError as exc:
        raise CrawlerError(f"The backlink crawler could not be reached: {exc.__class__.__name__}") from exc
    if r.status_code in (401, 403):
        raise CrawlerError("The backlink crawler refused the API key (check CRAWLER_API_KEY and CRAWLER_AUTH_HEADER).")
    if r.status_code >= 400:
        raise CrawlerError(f"The backlink crawler answered {r.status_code}: {r.text[:200]}")
    return r.json()


def normalize_domain(value: str) -> str:
    """A domain or URL reduced to its host without www. Raises ValueError for anything that is not a domain."""
    import re
    from urllib.parse import urlsplit
    raw = (value or "").strip().lower()
    host = (urlsplit(raw if "://" in raw else f"//{raw}").hostname or "").strip(".")
    host = host[4:] if host.startswith("www.") else host
    if len(host) > 253 or not re.fullmatch(r"([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", host):
        raise ValueError("not a domain")
    return host


def _d(domain: str) -> str:
    return quote(domain.strip().lower(), safe=".-")


def _legacy(x: dict) -> dict:
    """One link of GET /backlinks/{domain} (items[]) with the keys the rest of the app reads."""
    st = str(x.get("status") or "active").lower()
    rel = x.get("rel_attributes") or ""
    if x.get("is_nofollow") and "nofollow" not in str(rel).lower():
        rel = f"{rel} nofollow".strip()
    return {**x, "rel": rel, "is_active": st == "active", "link_status": "verified" if st == "active" else st,
            "last_verified": x.get("last_verified_at") or x.get("last_seen")}


def backlinks(domain: str, *, include_removed: bool = False, page: int = 1, page_size: int = 100):
    """GET /backlinks/{domain}: one page (page_size at most 500). Returns the crawler's answer plus `backlinks` (items with the app's keys),
    `total_pages` and the counts the crawler gives (backlink_count, total_link_count, sitewide_count)."""
    r = _call("GET", f"/backlinks/{_d(domain)}", params={"include_removed": include_removed, "page": page, "page_size": min(max(page_size, 1), 500)})
    pg = r.get("pagination") or {}
    r["backlinks"] = [_legacy(x) for x in (r.get("items") if r.get("items") is not None else r.get("backlinks")) or []]
    r["total_pages"] = pg.get("total_pages") or 1
    r["total_backlinks"] = r.get("backlink_count", pg.get("total", len(r["backlinks"])))
    return r


def referring_domains(domain: str, *, page: int = 1, page_size: int = 100):
    """GET /backlinks/{domain}/referring-domains: sites that link to the domain, most backlinks first. Returns the crawler's answer plus `referring_domains` (= items) and `total_pages`."""
    r = _call("GET", f"/backlinks/{_d(domain)}/referring-domains", params={"page": page, "page_size": min(max(page_size, 1), 500)})
    r["referring_domains"] = r.get("items") if r.get("items") is not None else r.get("referring_domains") or []
    r["total_pages"] = (r.get("pagination") or {}).get("total_pages") or 1
    return r


def all_referring_domains(domain: str, max_pages: int = 10) -> dict[str, dict]:
    """Every referring domain the crawler holds for `domain`, keyed by its name (read page by page, kept for ten minutes)."""
    import time
    hit = _RD.get(domain)
    if hit and time.time() - hit[0] < 600:
        return hit[1]
    out: dict[str, dict] = {}
    pg = 1
    while pg <= max_pages:
        r = referring_domains(domain, page=pg, page_size=500)
        for x in r["referring_domains"]:
            out[str(x.get("referring_domain") or "").lower().removeprefix("www.")] = x
        if pg >= r["total_pages"]:
            break
        pg += 1
    _RD[domain] = (time.time(), out)
    return out


_RD: dict[str, tuple[float, dict[str, dict]]] = {}


def anchors(domain: str):
    return _call("GET", f"/backlinks/{_d(domain)}/anchors")


def history(domain: str, limit: int = 200):
    return _call("GET", f"/backlinks/{_d(domain)}/history", params={"limit": limit})


def discovery_status():
    return _call("GET", "/discovery/status")


def discovery_statistics():
    return _call("GET", "/discovery/statistics")


def global_status():
    return _call("GET", "/crawler/global-status")


def onboard_business(domain: str) -> dict:
    """Register a business with the crawler (POST /discovery/onboard, body {"url": ...}): it is created, or served from PostgreSQL when it is already there
    (status "already_exists", served_from "database", with its backlink_count and referring_domain_count). Safe to repeat; only this route may call outside providers."""
    d = normalize_domain(domain)
    r = _call("POST", "/discovery/onboard", json={"url": f"https://{d}"})
    r["created"] = r.get("status") != "already_exists"
    return r


def start_pipeline(target_domain: str) -> dict:
    """POST /discovery/pipeline/{target_domain}/start: start or resume profile -> discovery -> crawling for that business. Only queues work (202);
    answers status "already_running" with its job_id when one is already going."""
    return _call("POST", f"/discovery/pipeline/{_d(normalize_domain(target_domain))}/start")


def add_competitors(business_domain: str, competitors: list[str]) -> dict:
    """Register competitors of ONE business (POST /businesses/{business_domain}/competitors). The crawler onboards the business first if needed, and
    only that business's gap includes these competitors. Safe to repeat. Answers 202 when ingestion was queued, 200 when nothing new was queued."""
    domains = [normalize_domain(d) for d in competitors]
    return _call("POST", f"/businesses/{_d(normalize_domain(business_domain))}/competitors", json={"competitor_domains": domains})


def remove_competitor(business_domain: str, competitor_domain: str) -> dict:
    """DELETE /businesses/{business_domain}/competitors/{competitor_domain}: removes only this business's link to the competitor; the crawler keeps the shared
    backlink data for other businesses that track it."""
    return _call("DELETE", f"/businesses/{_d(normalize_domain(business_domain))}/competitors/{_d(normalize_domain(competitor_domain))}")


def seed_urls(target_domain: str, urls: list[str]):
    """POST /api/v1/backlinks/seed-urls: pages (or whole sites) to start exploring from, to find links to `target_domain`. Seeds are queued with top priority. Answers 202 with
    seeds_received / seeds_queued / seeds_already_queued / seeds_duplicate / seeds_rejected[{seed, reason}] and pipeline_status; a list with no valid URL is a 422."""
    return _call("POST", "/api/v1/backlinks/seed-urls", json={"target_domain": normalize_domain(target_domain), "seed_urls": urls})


def seed(urls: list[str], target_domain: str | None = None):
    """Kept for older callers: seeds for the domain (the first URL's own host when none is given)."""
    from urllib.parse import urlsplit
    return seed_urls(target_domain or urlsplit(urls[0]).hostname or "", urls)


def backlink_gap(business_domain: str, competitor: str | None = None, limit: int = 200, cursor: str | None = None):
    """GET /businesses/{business_domain}/backlink-gap: referring domains that link the competitors but not this business (over the crawler's discovered index, not the whole
    internet). `competitor` limits it to one registered competitor. Pages are walked with `cursor` (the previous answer's pagination.next_cursor), which is fast at any depth.
    Returns the answer with the keys the app reads: opportunities, source_page_gap, summary, coverage, plus pagination, data_complete and snapshot."""
    params: dict = {"limit": min(max(limit, 1), 2000)}
    if competitor:
        params["competitor"] = normalize_domain(competitor)
    if cursor:
        params["cursor"] = cursor
    r = _call("GET", f"/businesses/{_d(normalize_domain(business_domain))}/backlink-gap", params=params)
    items = r.get("items") or []
    opps, pages = [], {}
    for x in items:
        samples = x.get("samples") or []
        opps.append({**x, "competitor_targets": x.get("competitor_domains") or [], "source_pages": [s.get("source_url") for s in samples if s.get("source_url")][:5],
                     "domain_rating": x.get("domain_rating")})
        for sm in samples:
            u = sm.get("source_url")
            if not u:
                continue
            pg = pages.setdefault(u, {"source_url": u, "referring_domain": x.get("referring_domain"), "competitor_targets": [], "links": []})
            if sm.get("competitor_domain") and sm["competitor_domain"] not in pg["competitor_targets"]:
                pg["competitor_targets"].append(sm["competitor_domain"])
            pg["links"].append({"anchor_text": sm.get("anchor_text"), "nofollow": bool(sm.get("is_nofollow")), "sponsored": bool(sm.get("is_sponsored")), "ugc": bool(sm.get("is_ugc")),
                                "placement": sm.get("placement"), "last_seen": sm.get("last_seen"), "first_seen": sm.get("first_seen"), "competitor_page": sm.get("destination_url")})
    comps = r.get("competitors") or []
    warns = [f"{c['domain']}: {w}" for c in comps for w in ([c["last_error"]] if c.get("last_error") else [])]
    warns += [f"{c['domain']} is still being read" for c in comps if c.get("sync_status") not in (None, "completed")]
    pg = r.get("pagination") or {}
    r.update(opportunities=opps, source_page_gap=list(pages.values()),
             summary={"gap_domains": pg.get("total", len(opps)), "gap_pages": len(pages), "shared_domains": None, "own_only_domains": None},
             coverage={"warnings": warns, "basis": "Over the sites our crawler has found, not the whole internet", "notes": r.get("notes") or []})
    return r


def competitor_backlinks(competitor_domain: str, *, page: int = 1, page_size: int = 25):
    """GET /competitors/{competitor_domain}/backlinks: the backlinks stored for a competitor, newest provider observation first (page_size at most 100).
    Dates are kept apart: published_at, first_seen / last_seen (the provider's) and first_ingested_at / last_observed_at (the crawler's). A field the provider does not give is null."""
    return _call("GET", f"/competitors/{_d(normalize_domain(competitor_domain))}/backlinks", params={"page": max(page, 1), "page_size": min(max(page_size, 1), 100)})


def competitor_referring_domains(competitor_domain: str, *, page: int = 1, page_size: int = 25):
    """GET /competitors/{competitor_domain}/referring-domains: the sites that link to a competitor, with their backlink counts (page_size at most 100)."""
    return _call("GET", f"/competitors/{_d(normalize_domain(competitor_domain))}/referring-domains", params={"page": max(page, 1), "page_size": min(max(page_size, 1), 100)})


def business_competitors(business_domain: str):
    """GET /businesses/{business_domain}/competitors: the competitors registered for this business, with their crawl status."""
    return _call("GET", f"/businesses/{_d(normalize_domain(business_domain))}/competitors")
