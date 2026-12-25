"""Organic rankings of one page: how strong its site is, what the page is about, the searches it shows for (measured now) and who it competes with.

Everything is read from a real source at the moment of the request and nothing is kept:
  * the page itself (title, headings, length, links, structured data),
  * Moz through Apify for the site (Domain Authority, referring domains, how many keywords the whole site ranks for),
  * Google Keyword Planner: the searches Google says the page is about (it reads the page) with their searches a month,
  * Google's results: for each of those searches, the top 20 pages with their real addresses, so the page's position and the pages it competes with are measured, not guessed,
  * for a page of the project's own site, Google Search Console: the real searches, clicks and positions, how they moved against the 90 days before, the daily clicks and the site's top pages.
What no source gives (traffic and traffic cost of other sites, history of positions, SERP features per keyword) is not shown.
"""
from __future__ import annotations

import logging
import re
from app.services.fanout import ThreadPoolExecutor
from datetime import date, timedelta
from types import SimpleNamespace
from typing import Any
from urllib.parse import urlsplit

from ..db import release_connection
from . import apify_metrics
from . import google_ads_client as ads
from . import keyword_difficulty as kd
from . import url_overview as uo
from .providers.base import intent_of

log = logging.getLogger("seo.organic_rankings")
MIN_VOLUME = 10


def _page_filter(body: dict[str, Any], url: str) -> dict[str, Any]:
    body["dimensionFilterGroups"] = [{"groupType": "and", "filters": [{"dimension": "page", "operator": "equals", "expression": url}]}]
    return body


def plain_search_console(sc):
    """The same Search Console client, built from plain values (the Google account's id, email and stored token) so another thread can use it without touching a database session or a
    loaded database object. Anything that is not a real client (a test double) is returned as it is."""
    from . import gsc  # noqa: PLC0415
    conn = getattr(getattr(sc, "client", None), "conn", None)
    if not isinstance(sc, gsc.SearchConsole) or conn is None:
        return sc
    return gsc.SearchConsole(SimpleNamespace(id=conn.id, email=conn.email, refresh_token_enc=conn.refresh_token_enc), getattr(sc, "host", None))


def own_site_context(db, b, url: str) -> dict[str, Any]:
    """The part of own_site_data that reads the database. Run it on the thread that owns `db` (the request's), BEFORE any worker starts: a session is never shared between threads.
    It returns plain values only: either the finished answer, or what the Search Console reads need (the client, the property, the page and the brand words)."""
    from . import google_rank, gsc_access, keyword_workspace  # noqa: PLC0415
    host = google_rank.host_of(b.website)
    if not host or google_rank.host_of(url) != host:
        return {"answer": {"own": False}}
    state, message, sc, site = gsc_access.search_console(db, b, host)
    if state != "ok":
        return {"answer": {"own": True, "note": message}}
    return {"sc": plain_search_console(sc), "site": site, "url": url, "brand": {w for w in keyword_workspace._brand(b) if len(w) > 3}}


def own_site_data(db, b, url: str) -> dict[str, Any]:
    """For a page of the project's own site: Google Search Console's searches for the page (last 90 days) and how each moved against the 90 days before, the daily clicks, the branded share, and the
    site's top pages. {own: False} for any other site."""
    return own_site_fetch(own_site_context(db, b, url))


def own_site_fetch(ctx: dict[str, Any]) -> dict[str, Any]:
    """The Search Console reads of own_site_data, from the plain values own_site_context gave. It uses no database session, so it is safe on any thread."""
    from . import gsc  # noqa: PLC0415
    if "answer" in ctx:
        return ctx["answer"]
    sc, site, url, brand = ctx["sc"], ctx["site"], ctx["url"], ctx["brand"]
    end = date.today() - timedelta(days=gsc.LAG_DAYS)
    cur, prev = (end - timedelta(days=89), end), (end - timedelta(days=179), end - timedelta(days=90))

    def q(window: tuple[date, date], dims: list[str], limit: int, page: str | None) -> list[dict[str, Any]]:
        body = gsc._body(window[0], window[1], dims, limit, None)
        if page:
            _page_filter(body, page)
        return sc.query(site, body)
    try:
        with ThreadPoolExecutor(max_workers=4) as pool:
            f_cur, f_prev = pool.submit(q, cur, ["query"], 500, url), pool.submit(q, prev, ["query"], 500, url)
            f_days, f_pages = pool.submit(q, cur, ["date"], 100, url), pool.submit(q, cur, ["page"], 25, None)
            now_rows, before_rows, day_rows, page_rows = f_cur.result(), f_prev.result(), f_days.result(), f_pages.result()
    except Exception as exc:  # noqa: BLE001 -- Google's own message is the reason
        return {"own": True, "note": str(exc)[:200]}

    def rows_of(rs: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
        return {(r.get("keys") or [""])[0]: {"keyword": (r.get("keys") or [""])[0], "views": int(r.get("impressions") or 0), "clicks": int(r.get("clicks") or 0),
                                              "position": round(float(r.get("position") or 0), 1), "ctr": round(100 * float(r.get("ctr") or 0), 1)} for r in rs}
    now, before = rows_of(now_rows), rows_of(before_rows)
    for k, r in now.items():
        r["branded"] = any(w in k for w in brand)
        r["previous"] = before[k]["position"] if k in before else None
    changes = {
        "new": [r for k, r in now.items() if k not in before],
        "lost": [{**r, "current": None} for k, r in before.items() if k not in now],
        "improved": [r for r in now.values() if r["previous"] is not None and r["position"] < r["previous"] - 0.5],
        "declined": [r for r in now.values() if r["previous"] is not None and r["position"] > r["previous"] + 0.5],
    }
    for lst in changes.values():
        lst.sort(key=lambda r: -r["views"])
    clicks = sum(r["clicks"] for r in now.values())
    views = sum(r["views"] for r in now.values())
    branded_clicks = sum(r["clicks"] for r in now.values() if r["branded"])
    return {"own": True, "note": None if now else "Search Console has no searches for this page in the last 90 days.",
            "rows": sorted(now.values(), key=lambda r: (-r["clicks"], -r["views"]))[:200], "changes": {k: v[:50] for k, v in changes.items()}, "counts": {k: len(v) for k, v in changes.items()},
            "totals": {"keywords": len(now), "clicks": clicks, "views": views, "branded_clicks": branded_clicks, "non_branded_clicks": clicks - branded_clicks},
            "series": [{"date": (r.get("keys") or [""])[0], "clicks": int(r.get("clicks") or 0), "views": int(r.get("impressions") or 0)} for r in sorted(day_rows, key=lambda r: (r.get("keys") or [""])[0])],
            "pages": [{"page": (r.get("keys") or [""])[0], "clicks": int(r.get("clicks") or 0), "views": int(r.get("impressions") or 0)} for r in sorted(page_rows, key=lambda r: -int(r.get("clicks") or 0))][:15]}


def summary(db, b, url: str, keyword: str | None, country: str) -> dict[str, Any]:
    """The quick part: the page, its site's strength, the searches Google says it is about, and (own pages) Search Console. The positions are measured separately, a few at a time."""
    site = kd.site_of(uo._public(url))
    geo = ads.geo_target_for(country)
    with ThreadPoolExecutor(max_workers=4) as pool:
        f_auth = pool.submit(uo.authority, site)
        f_ideas = pool.submit(lambda: ads.keyword_ideas([], limit=300, geo_target=geo, page_url=url))
        # The Google account is looked up on THIS thread, because it reads `db` (the request's session, which no other thread may use); the worker gets plain values only.
        # A failure is kept and raised where the worker's failure used to surface, so the order of errors is unchanged.
        own_ctx, own_error = None, None
        try:
            own_ctx = own_site_context(db, b, url)
        except Exception as exc:  # noqa: BLE001
            own_error = exc
        f_own = pool.submit(own_site_fetch, own_ctx) if own_error is None else None
        release_connection(db)  # the account is looked up and `db` is not used again: the connection is not held while Moz, Google Ads and Search Console are read
        page = uo.page_analysis(url)
        try:
            ideas = f_ideas.result()
        except Exception as exc:  # noqa: BLE001 -- without ideas the page's own phrases are used
            log.info("page ideas unavailable: %r", exc)
            ideas = []
        authority = f_auth.result()
        if own_error is not None:
            raise own_error
        own = f_own.result()
    seen: dict[str, dict[str, Any]] = {}
    for i in ideas:
        if (i.get("avg_monthly_searches") or 0) >= MIN_VOLUME:
            seen[i["keyword"].lower()] = {"keyword": i["keyword"].lower(), "volume": i["avg_monthly_searches"], "index": i.get("competition_index"), "cpc": i.get("high_top_of_page_bid"), "source": "Google reads the page"}
    own_phrases = [p for p in uo.phrases(page, keyword) if p not in seen]
    if own_phrases:
        try:
            got = ads.historical_metrics(own_phrases, geo_target=geo)
        except Exception:  # noqa: BLE001 -- the phrases are still listed
            got = {}
        for p in own_phrases:
            m = got.get(p) or {}
            seen[p] = {"keyword": p, "volume": m.get("volume"), "index": m.get("competition_index"), "cpc": m.get("cpc"), "source": "On the page"}
    items = sorted(seen.values(), key=lambda x: -(x["volume"] or 0))[:150]
    for x in items:
        x["intent"] = intent_of(x["keyword"])
    return {"page": page, "site": site, "authority": authority, "country": country, "keywords": items, "search_console": own}


def _norm_hit(o: dict[str, Any], wanted: set[str]) -> bool:
    return uo.norm(o["url"]) in wanted


def positions(url: str, country: str, keywords: list[str], also: str | None = None) -> list[dict[str, Any]]:
    """For each search: the page's position in Google's top 20 (None when it is not there) and the pages that are there, with their real addresses."""
    wanted = {uo.norm(url)} | ({uo.norm(also)} if also else set())

    def one(k: str) -> dict[str, Any]:
        res = kd._lofo(k, country, 20)
        if not res:
            return {"keyword": k, "measured": False, "position": None, "top": []}
        hit = next((o["position"] for o in res if _norm_hit(o, wanted)), None)
        return {"keyword": k, "measured": True, "position": hit, "top": [{"position": o["position"], "site": o["site"], "url": o["url"], "title": o["title"]} for o in res]}
    with ThreadPoolExecutor(max_workers=4) as pool:
        return list(pool.map(one, keywords[:8]))


def authorities(domains: list[str]) -> dict[str, dict[str, Any]]:
    """Domain Authority, referring domains and ranking keywords of a few sites (Moz through Apify). Sites already read are answered from the database; only the others are asked."""
    out: dict[str, dict[str, Any]] = {}
    for x in apify_metrics.check(list(dict.fromkeys(d.lower().removeprefix("www.") for d in domains))[:8]):
        sc = x.get("scores")
        if sc:
            out[x["domain"]] = {"da": sc.get("da"), "rd": sc.get("rd"), "ranking_keywords": sc.get("rk"), "spam": sc.get("spam")}
        elif x.get("error") and not x.get("cached"):
            log.info("authorities unavailable: %s", x["error"])
    return out
