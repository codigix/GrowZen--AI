"""What one page earns and how ready it is, for Page SEO: the keywords that matter for it (Search Console queries, tracked keywords, the plan, the words it uses), where each keyword is
used on the page, AI answers that cite it, and the AEO / GEO / SXO checks read from the live page (Page X-Ray, rendered in Chrome when the page is empty without JavaScript).
Nothing here is saved: it is read when asked and kept in memory for ten minutes."""
from __future__ import annotations

import re
import time
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business, GeoPrompt, GeoResult, Keyword
from . import google_rank, gsc, gsc_access, keyword_metrics, market

_cache: dict[tuple, tuple[float, Any]] = {}
TTL = 600


def _kept(key: tuple, make):
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    val = make()
    _cache[key] = (time.time(), val)
    if len(_cache) > 200:
        _cache.pop(next(iter(_cache)))
    return val


def _path(u: str) -> str:
    m = re.match(r"https?://[^/]+(/[^?#]*)?", u or "")
    return (m.group(1) if m and m.group(1) else "/").rstrip("/") or "/"


def gsc_queries(db: Session, b: Business, url: str, days: int = 90) -> dict[str, Any]:
    """The searches this page appeared for on Google (Search Console), most impressions first. {state, rows[], totals}."""
    host = google_rank.host_of(b.website)
    if not host:
        return {"state": "no_website", "rows": []}
    state, message, sc, site = gsc_access.search_console(db, b, host)
    if state != "ok":
        return {"state": "not_connected", "message": message, "rows": []}
    from . import report_filter  # noqa: PLC0415
    first, end = report_filter.period(days, gsc.LAG_DAYS)

    def make():
        body = {"startDate": first.isoformat(), "endDate": end.isoformat(), "dimensions": ["query"], "rowLimit": 60, "dataState": "final",
                "dimensionFilterGroups": [{"groupType": "and", "filters": [{"dimension": "page", "operator": "equals", "expression": url}]}]}
        rows = sc.query(site, body)
        return [{"keyword": r["keys"][0], "clicks": int(r.get("clicks") or 0), "impressions": int(r.get("impressions") or 0), "position": round(float(r.get("position") or 0), 1)}
                for r in sorted(rows, key=lambda r: -float(r.get("impressions") or 0))]
    try:
        rows = _kept(("gsc", b.id, url, end, days), make)
    except Exception as exc:  # noqa: BLE001
        return {"state": "error", "message": str(exc)[:200], "rows": []}
    return {"state": "ok", "days": days, "rows": rows}


def ai_citations(db: Session, b: Business, url: str) -> dict[str, Any]:
    """AI answers (from the project's saved AI-visibility checks) that cite this page."""
    path = _path(url)
    hits = []
    for g in db.scalars(select(GeoResult).where(GeoResult.business_id == b.id).order_by(GeoResult.created_at.desc()).limit(2000)):
        if any(_path(u) == path and u.split("/")[2].removeprefix("www.") == url.split("/")[2].removeprefix("www.") for u in (g.cited_urls or []) if u.startswith("http")):
            hits.append(g)
    prompts = {p.id: p.prompt for p in db.scalars(select(GeoPrompt).where(GeoPrompt.business_id == b.id))}
    checked = db.query(GeoPrompt).filter(GeoPrompt.business_id == b.id).count()
    return {"checked_prompts": checked, "cited_times": len(hits), "engines": sorted({g.engine for g in hits}),
            "prompts": [{"prompt": prompts.get(pid, ""), "engines": sorted({g.engine for g in hits if g.prompt_id == pid})} for pid in dict.fromkeys(g.prompt_id for g in hits)][:8]}


def _where(kw: str, title: str, desc: str, h1: str, text: str) -> dict[str, Any]:
    k = kw.lower()
    words = [w for w in re.findall(r"[a-z0-9']+", k) if len(w) > 2]
    def has(s: str) -> bool:
        s = (s or "").lower()
        return k in s or (bool(words) and all(w in s for w in words))
    return {"title": has(title), "description": has(desc), "h1": has(h1), "body": len(re.findall(re.escape(k), (text or "").lower())) if k else 0}


def keywords(db: Session, b: Business, page: dict, plan: dict | None, queries: dict, text: str) -> list[dict[str, Any]]:
    """The keywords that matter for this page, one list, each with where it comes from, its searches a month (Keyword Planner, or not measured) and where on the page it is used."""
    seen: dict[str, dict] = {}

    def add(kw: str, source: str, **extra):
        k = " ".join((kw or "").lower().split())
        if not k or len(k) > 90:
            return
        row = seen.setdefault(k, {"keyword": k, "sources": [], "clicks": None, "impressions": None, "position": None})
        if source not in row["sources"]:
            row["sources"].append(source)
        row.update({a: v for a, v in extra.items() if v is not None})

    for r in queries.get("rows", [])[:25]:
        add(r["keyword"], "Google Search Console", clicks=r["clicks"], impressions=r["impressions"], position=r["position"])
    path = _path(page["url"])
    for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id)):
        if k.target_url and _path(k.target_url) == path:
            add(k.keyword, "Tracked for this page", position=k.rank if not queries.get("rows") else None)
    if plan:
        for x in [plan.get("primary"), *(plan.get("secondary") or [])]:
            if isinstance(x, dict) and x.get("keyword"):
                add(x["keyword"], "SEO plan")
    for w in (page.get("found_keywords") or [])[:8]:
        add(str(w), "Words on the page")
    rows = list(seen.values())
    figures: dict = {}
    if rows and keyword_metrics.enabled():
        try:
            figures, _why = keyword_metrics.lookup([r["keyword"] for r in rows[:40]], market.serp_country(b))
        except Exception:  # noqa: BLE001
            figures = {}
    for r in rows:
        m = figures.get(r["keyword"])
        r["volume"] = m.get("volume") if m else None
        r["used"] = _where(r["keyword"], page.get("title", ""), page.get("description", ""), page.get("h1", ""), text)
        r["rank_score"] = (r["impressions"] or 0) * 1.0 + (1000 if "SEO plan" in r["sources"] else 0) + (300 if "Tracked for this page" in r["sources"] else 0) + (r["volume"] or 0) * 0.1
    rows.sort(key=lambda r: -r["rank_score"])
    return rows[:30]


# ---- AEO / GEO / SXO -------------------------------------------------------------------------------------------------------------------------------------------------------
def _sxo(x: dict, rendered: bool, soup) -> dict[str, Any]:
    checks = []

    def add(key, label, ok, detail, fix, weight=5):
        if rendered and key in ("cta", "a11y"):  # these read the page's own HTML, which is an empty shell here: not guessed
            checks.append({"key": key, "label": label, "passed": None, "weight": 0, "detail": "Not checked: this page is drawn by JavaScript, so its HTML has no buttons or links to read.", "fix": ""})
            return
        checks.append({"key": key, "label": label, "passed": bool(ok), "weight": weight, "detail": detail, "fix": fix})
    ms = x.get("response_ms")
    add("speed", "The server answers fast (under 800 ms)", ms is not None and ms < 800, f"{ms} ms to the first answer." if ms is not None else "Not measured.", "Use caching and a faster host or CDN.", 8)
    kb = x.get("size_kb") or 0
    add("size", "The page HTML is light (under 300 KB)", kb < 300, f"{kb} KB of HTML.", "Remove inline bloat and unused markup.", 4)
    add("https", "Served over HTTPS", x.get("https"), "HTTPS" if x.get("https") else "Not secure.", "Install a certificate and redirect http to https.", 6)
    vp = bool(soup.find("meta", attrs={"name": "viewport"}))
    add("mobile", "Works on phones (viewport set)", vp, "Viewport set." if vp else "No mobile viewport.", 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.', 8)
    tel = bool(soup.select('a[href^="tel:"]'))
    wa = bool(soup.select('a[href*="wa.me"], a[href*="whatsapp"]'))
    mail = bool(soup.select('a[href^="mailto:"]'))
    form = bool(soup.find("form"))
    add("cta", "A clear way to act (call, WhatsApp, form or booking)", tel or wa or form, ", ".join(n for n, v in (("call link", tel), ("WhatsApp", wa), ("form", form), ("email link", mail)) if v) or "No call, WhatsApp or form found in the HTML.", "Put a call button, WhatsApp link or enquiry form above the fold.", 8)
    re_ease = (x.get("content") or {}).get("reading_ease")
    add("readable", "Easy to read (reading ease 50 or more)", re_ease is None or re_ease >= 50, f"Reading ease {re_ease}." if re_ease is not None else "Not enough text to score.", "Shorter sentences and simpler words.", 4)
    words = (x.get("content") or {}).get("word_count") or 0
    add("depth", "Enough content to answer the visitor (300+ words)", words >= 300, f"{words} words.", "Answer the visitor's questions fully on this page.", 6)
    links = ((x.get("content") or {}).get("links") or {})
    add("links", "Links lead on to related pages (3+ internal links)", (links.get("internal") or 0) >= 3, f"{links.get('internal', 0)} internal links.", "Link to the next step: services, pricing, contact.", 4)
    add("a11y", "Images have alt text and links have names", all(c["passed"] for c in (x.get("scores", {}).get("seo", {}).get("checks") or []) if c["key"].startswith("a11y_link") or c["key"] == "alt"), "From the accessibility checks.", "Add alt text; give every link readable text.", 3)
    tot = sum(c["weight"] for c in checks)
    got = sum(c["weight"] for c in checks if c["passed"])
    return {"score": round(got / tot * 100) if tot else 0, "passed": sum(1 for c in checks if c["passed"]), "total": sum(1 for c in checks if c["passed"] is not None), "checks": checks}


def readiness(b: Business, url: str, js_only: bool) -> dict[str, Any]:
    """AEO (answer engines), GEO (AI assistants) and SXO (visitor experience) checks of the live page."""
    from bs4 import BeautifulSoup  # noqa: PLC0415
    from . import page_xray as xray  # noqa: PLC0415

    def make():
        res = None
        note = None
        if js_only and b.website:
            try:
                res = xray.run(url, render=True, own_site=b.website)
                note = "This page is empty without JavaScript, so it was read as a browser shows it (rendered in Chrome)."
            except Exception as exc:  # noqa: BLE001
                note = f"It could not be rendered ({str(exc)[:80]}), so the plain HTML was read."
        if res is None:
            res = xray.run(url)
        from . import page_tags  # noqa: PLC0415
        html, _r = page_tags.fetch(url)
        return res, note, BeautifulSoup(html, "html.parser")
    res, note, soup = _kept(("ready", b.id, url, js_only), make)
    sc = res["scores"]
    rendered = bool((res.get("rendering") or {}).get("mode") == "render") or bool(js_only)
    return {"note": note, "rendered": rendered, "aeo": sc["aeo"], "geo": sc["geo"], "sxo": _sxo(res, rendered, soup), "seo": {"score": sc["seo"]["score"]},
            "robots_ai": res.get("robots", {}).get("ai_crawlers", []), "llms": res.get("llms_txt")}
