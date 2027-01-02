"""Page SEO: every page of the site with what it carries now (title, meta description, H1, canonical, keywords found in its text) and an SEO plan for it:
the keywords to target, a title, a meta description and an H1, written by AI from the page's own text and the business profile, with Google Keyword Planner
searches a month. A plan is stored only when the user saves it."""
from __future__ import annotations

import re
from urllib.parse import urlsplit
from typing import Any

import httpx
from bs4 import BeautifulSoup
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import User, current_user
from ..db import get_db, release_connection
from ..deps import get_business
from ..models import Audit, Business, Keyword, PagePlan, PageSeoCache
from ..services import ai, keyword_metrics, market
from ..services import meta_engine as me

router = APIRouter(prefix="/businesses/{business_id}/page-seo", tags=["page-seo"])

# Shared HTTP client: reuses TCP+TLS connections to the same host across calls
_http = httpx.Client(
    follow_redirects=True,
    headers={"User-Agent": "Mozilla/5.0 (compatible; PageSEO)"},
    limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
)
import atexit as _atexit
_atexit.register(_http.close)

_PAGE_CACHE_TTL = 1800  # 30 minutes: cached analysis is valid this long before background refresh
_PAGE_CACHE_MAX_BYTES = 500_000  # don't cache pages whose JSON result exceeds this

_inspect_cache: dict[str, tuple[float, dict]] = {}
_INSPECT_TTL = 600  # 10 minutes: tags/head read the live page once, then serve from memory

_photo_cache: dict[str, tuple[float, bytes | None]] = {}
_PHOTO_TTL = 1800  # 30 minutes: cover photo bytes rarely change


def _path(url: str) -> str:
    m = re.match(r"https?://[^/]+(/[^?#]*)?", url or "")
    return (m.group(1) if m and m.group(1) else "/")


def _norm(url: str) -> str:
    return (url or "").split("#")[0].rstrip("/") or url


def _latest_pages(db: Session, b: Business) -> tuple[list[dict], Any]:
    a = db.scalar(select(Audit).where(Audit.business_id == b.id, Audit.kind == "onpage", Audit.status == "done").order_by(Audit.id.desc()))
    return ((a.result or {}).get("pages", []) if a else []), (a.finished_at if a else None)


def _row(p: dict, plan: PagePlan | None, mapped: list[Keyword]) -> dict:
    return {
        "url": p["url"], "path": _path(p["url"]), "status": p.get("status"), "noindex": bool(p.get("noindex")),
        "title": p.get("title") or "", "title_length": p.get("title_length") or 0,
        "description": p.get("meta_description") or "", "description_length": p.get("meta_description_length") or 0,
        "h1": p.get("h1") or "", "h1_count": p.get("h1_count"), "h2_count": p.get("h2_count"), "canonical": p.get("canonical"),
        "og_title": p.get("og_title"), "og_image": bool(p.get("og_image")), "schema": p.get("schema_types") or [], "words": p.get("word_count"),
        "images_missing_alt": p.get("images_missing_alt"), "lang": p.get("lang"), "issues": len(p.get("issues") or []),
        "issue_list": [{"level": i.get("level"), "title": i.get("title")} for i in (p.get("issues") or [])][:12], "viewport": p.get("has_viewport"), "robots": p.get("robots_meta") or "",
        "html_kb": round((p.get("html_bytes") or 0) / 1024), "internal_in": p.get("inbound"), "js_only": bool(p.get("javascript_only")),
        "found_keywords": [k.get("keyword") or k.get("phrase") or str(k) for k in (p.get("top_keywords") or [])][:8] if p.get("top_keywords") and isinstance(p["top_keywords"][0], dict) else (p.get("top_keywords") or [])[:8],
        "tracked": [{"keyword": k.keyword, "rank": k.rank} for k in mapped],
        "plan": (plan.plan if plan else None), "plan_status": (plan.status if plan else None), "checked": not p.get("_unchecked"),
    }


_LEGAL = re.compile(r"privacy|terms|refund|return|cookie|disclaimer|policy|legal|sitemap", re.I)
_nav_cache: dict[int, tuple[float, list[dict]]] = {}
_SKIP_EXT = re.compile(r"\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4)$", re.I)


def _fetch_nav(b: Business) -> list[dict]:
    """HTTP GET to homepage, parse nav links, update cache. Called directly or from a background thread."""
    import time  # noqa: PLC0415
    from urllib.parse import urldefrag, urljoin, urlparse  # noqa: PLC0415
    from ..services import crawler  # noqa: PLC0415
    home = crawler.homepage(b.website or "")
    try:
        r = _http.get(home, timeout=httpx.Timeout(7, connect=4))
        soup = BeautifulSoup(r.text, "html.parser")
    except Exception:  # noqa: BLE001 -- the menu could not be read: no page is marked primary
        _nav_cache[b.id] = (time.time(), [])
        return []
    root = soup.find("header") or soup.find("nav") or soup.find(attrs={"role": "navigation"})
    host = urlparse(str(r.url)).netloc.lower().removeprefix("www.")
    out: list[dict] = [{"url": crawler._norm_url(home), "label": "Home"}]
    seen = {out[0]["url"]}
    for a in (root.find_all("a", href=True) if root else []):
        href = urldefrag(urljoin(str(r.url), a["href"]))[0]
        u = urlparse(href)
        if u.scheme not in ("http", "https") or u.netloc.lower().removeprefix("www.") != host or _SKIP_EXT.search(u.path):
            continue
        n = crawler._norm_url(href)
        if n in seen:
            continue
        seen.add(n)
        out.append({"url": n, "label": a.get_text(" ", strip=True)[:40] or _path(n)})
    out = out[:20]
    _nav_cache[b.id] = (time.time(), out)
    return out


def _primary(b: Business) -> list[dict]:
    """Nav menu links with stale-while-revalidate: expired cache returns stale data immediately and refreshes in the background."""
    import time  # noqa: PLC0415
    from ..services import lifecycle  # noqa: PLC0415
    hit = _nav_cache.get(b.id)
    if not hit:
        return _fetch_nav(b)  # true cold cache: must block
    ttl = 1800 if hit[1] else 300
    if time.time() - hit[0] < ttl:
        return hit[1]  # fresh
    # stale: return existing data, refresh in background (single-flight per business)
    lifecycle.run_single(f"nav-refresh-{b.id}", _fetch_nav, b)
    return hit[1]


def _live_page(url: str) -> dict | None:
    from ..services import crawler  # noqa: PLC0415
    try:
        r = _http.get(url, timeout=15)
        p = crawler.analyse_html(str(r.url), r.status_code, r.text)
        p["issues"] = crawler.page_issues(p)
        return p
    except Exception:  # noqa: BLE001
        return None


@router.get("")
def pages(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Each crawled page with its current SEO data and its saved plan. Run a site audit first to crawl the pages."""
    from ..services import site_guard  # noqa: PLC0415
    from .seo import _crawl_running  # noqa: PLC0415

    crawled, at = _latest_pages(db, b)
    total = len(crawled)
    crawled = [p for p in crawled if site_guard.same_host(p["url"], b.website) and not urlsplit(p["url"]).query]  # a crawl of an earlier address, and ?page= / ?tag= variants of a page, are not pages of this site
    stale_audit = bool(total) and not crawled
    plans = {_norm(p.url): p for p in db.scalars(select(PagePlan).where(PagePlan.business_id == b.id)) if site_guard.same_host(p.url, b.website)}
    kws = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id)))
    crawling = _crawl_running(db, b)
    release_connection(db)

    nav = _primary(b)  # stale-while-revalidate: returns immediately when stale data exists
    menu_read = len(nav) > 1
    if not menu_read:  # the menu is drawn by JavaScript or has no links in the HTML: the primary pages are the top-level ones (one path segment), without the legal pages and the blog's own posts
        top = [p["url"] for p in crawled if p["url"].rstrip("/").count("/") <= 3 and not _LEGAL.search(_path(p["url"]))]
        nav = [{"url": u, "label": "Home" if _path(u) == "/" else _path(u).strip("/").replace("-", " ").title()} for u in top]
    order = {_norm(n["url"]): (i, n["label"]) for i, n in enumerate(nav)}
    have = {_norm(p["url"]) for p in crawled}
    crawled = list(crawled) + [{"url": n["url"], "_unchecked": True} for n in nav if _norm(n["url"]) not in have]  # a menu page the crawl did not reach: listed, read only when it is opened (Check this page)
    # Pre-index keywords by path to avoid O(pages × keywords) matching
    kw_by_path: dict[str, list] = {}
    for k in kws:
        if k.target_url:
            kw_by_path.setdefault(_path(k.target_url), []).append(k)
    out = []
    for p in crawled:
        path = _path(p["url"])
        row = _row(p, plans.get(_norm(p["url"])), kw_by_path.get(path, []))
        pos = order.get(_norm(p["url"]))
        row["primary"], row["menu_label"], row["menu_order"] = pos is not None, (pos[1] if pos else None), (pos[0] if pos else 999)
        out.append(row)
    out.sort(key=lambda r: (r["menu_order"], r["path"]))
    return {"pages": out, "crawled_at": at.isoformat() if at else None, "ai": ai.is_configured(), "crawling": crawling, "menu_read": menu_read, "stale_audit": stale_audit}


def _cache_get(db: Session, business_id: int, url: str) -> PageSeoCache | None:
    return db.scalar(select(PageSeoCache).where(PageSeoCache.business_id == business_id, PageSeoCache.url == url))


def _cache_put(business_id: int, url: str, result: dict) -> None:
    """Upsert the cached analysis into the DB (own session: safe from any caller)."""
    import json as _json  # noqa: PLC0415
    from ..db import SessionLocal, utcnow  # noqa: PLC0415
    if len(_json.dumps(result, default=str)) > _PAGE_CACHE_MAX_BYTES:
        return
    with SessionLocal() as s:
        row = s.scalar(select(PageSeoCache).where(PageSeoCache.business_id == business_id, PageSeoCache.url == url))
        if row:
            row.result, row.fetched_at = result, utcnow()
        else:
            s.add(PageSeoCache(business_id=business_id, url=url, result=result))
        s.commit()


def _refresh_and_cache(business_id: int, url: str) -> None:
    """Fetch live page and store in DB cache. Runs in background thread."""
    p = _live_page(url)
    if p:
        _cache_put(business_id, url, p)


@router.get("/check")
def check_page(url: str, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Read ONE page now (a page the crawl did not reach) and return its row. Pages are read one at a time, when opened."""
    import time as _time  # noqa: PLC0415
    from ..services import lifecycle  # noqa: PLC0415
    saved = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url == url))
    cached = _cache_get(db, b.id, url)
    release_connection(db)

    if cached and cached.result:
        age = (_time.time() - cached.fetched_at.timestamp()) if cached.fetched_at else _PAGE_CACHE_TTL + 1
        if age >= _PAGE_CACHE_TTL:
            lifecycle.run_single(f"page-check-{b.id}-{url}", _refresh_and_cache, b.id, url)
        p = cached.result
    else:
        p = _live_page(url)
        if p:
            _cache_put(b.id, url, p)

    if not p:
        raise HTTPException(502, "The page could not be read.")
    row = _row(p, saved, [])
    for i in _primary(b):
        if _norm(i["url"]) == _norm(url):
            row["primary"], row["menu_label"] = True, i["label"]
    return row


class SuggestIn(BaseModel):
    url: str = Field(min_length=4, max_length=1000)
    focus: str = Field(default="", max_length=120)  # a keyword the user wants the page to target; empty = AI decides


_text_cache: dict[str, tuple[float, dict]] = {}
_TEXT_TTL = 600  # 10 minutes


def _read_text(url: str) -> dict:
    import time as _t  # noqa: PLC0415
    hit = _text_cache.get(url)
    if hit and _t.time() - hit[0] < _TEXT_TTL:
        return hit[1]
    try:
        r = _http.get(url, timeout=15)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(502, f"The page could not be read: {str(exc)[:120]}") from exc
    if r.status_code >= 400:
        raise HTTPException(502, f"The page answers {r.status_code}, so it cannot be planned.")
    soup = BeautifulSoup(r.text, "html.parser")
    for t in soup(["script", "style", "noscript", "nav", "footer", "header"]):
        t.decompose()
    heads = [h.get_text(" ", strip=True) for h in soup.find_all(["h1", "h2", "h3"])][:25]
    result = {"headings": heads, "text": " ".join(soup.get_text(" ", strip=True).split())[:3500]}
    _text_cache[url] = (_t.time(), result)
    if len(_text_cache) > 200:
        _text_cache.pop(next(iter(_text_cache)))
    return result


def _clean(v: Any, n: int) -> str:
    return " ".join(str(v or "").replace("\n", " ").split())[:n]


def _write_meta(db: Session, b: Business, p: dict, page: dict, out: dict, primary: str, focus: str | None, crawled: list[dict]) -> dict:
    """The meta engine for this page: read the situation, get candidates, score them against the current text, keep the better one."""
    mapped = [k for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.target_url.is_not(None))) if _norm(k.target_url) == _norm(p["url"])]
    ev = lambda k: (k.source or {}).get("eval") or {}  # noqa: E731
    best = max(mapped, key=lambda k: ev(k).get("score") or 0, default=None)
    if not focus and best is not None and primary == _clean(out.get("primary"), 90).lower():
        primary = best.keyword  # the keyword evaluation already chose this page's main keyword
    others = [x for x in crawled if _norm(x.get("url")) != _norm(p["url"]) and x.get("status") == 200 and not x.get("noindex")]
    others_t = [x.get("title") or "" for x in others]
    others_d = [x.get("meta_description") or "" for x in others]
    sit = me.situation({**p, "schema_types": p.get("schema_types") or []}, b, primary, _clean(out.get("intent"), 20).lower(), others_t, (ev(best).get("intent") if best else None))
    others_clean = [me.strip_brand(t, sit["brand_name"]) for t in others_t]
    words = set(me._content_stems(" ".join([*page["headings"], page["text"][:2500], p.get("h1") or ""])))
    titles, descs = [out.get("title") or ""], [out.get("description") or ""]
    if ai.is_configured():
        hints = [f"- Page type: {sit['page_type']}; search intent: {sit['intent']}."]
        hints.append("- The website adds its own brand name to every title: do NOT write the brand." if sit["site_adds_brand"] else
                     (f"- The brand name \"{sit['brand_name']}\" may be used only if it helps and there is room." if sit["brand_helps"] else "- Do not use the brand name unless there is plenty of room."))
        hints.append(f"- Use the place \"{sit['city']}\" naturally." if sit["want_place"] else "- Do not add a place name.")
        sys2 = ("You write meta titles and descriptions for one web page. Use only facts that are on the page or in the business profile. Write DIFFERENT structures, not one template "
                "(for example keyword first, benefit first, question, number or list, differentiator first). Titles must read naturally for a person, include the main keyword once, say what "
                "the page offers or answers, and stay under about 60 characters when that is possible without losing meaning. Never keyword-stuff, never repeat a word, never invent prices, "
                "awards or services. Descriptions: one or two sentences, about 120 to 155 characters, a reason to click, a clear action, no quotation marks. Reply with JSON only.")
        msg = (f"BUSINESS\n{ai.profile_text(b)}\n\nPAGE {p['url']}\nMAIN KEYWORD: {primary}\nOTHER KEYWORDS: {', '.join(_clean(x, 60) for x in (out.get('secondary') or [])[:6])}\n"
               f"CURRENT TITLE: {p.get('title') or '(none)'}\nCURRENT DESCRIPTION: {p.get('meta_description') or '(none)'}\nHEADINGS: {' | '.join(page['headings'][:12])}\n"
               f"PAGE TEXT: {page['text'][:1800]}\nTITLES OF THE SITE'S OTHER PAGES (do not repeat their wording or pattern): {' || '.join(others_clean[:25])}\n\nDECISIONS ALREADY MADE\n" + "\n".join(hints) +
               '\n\nReturn {"titles": ["6 different titles"], "descriptions": ["4 different descriptions"]}')
        try:
            res = ai.complete_json(sys2, msg, temperature=0.8, max_tokens=1400)
            titles += [_clean(x, 120) for x in (res.get("titles") or []) if isinstance(x, str)]
            descs += [_clean(x, 300) for x in (res.get("descriptions") or []) if isinstance(x, str)]
        except ai.AiUnavailable:
            pass
    if len(titles) < 3:
        titles += me.fallback_titles(primary, page["headings"], sit)
    if len(descs) < 2:
        descs += me.fallback_descriptions(primary, page["headings"], sit)
    return me.choose(primary, sit, p, others_clean, others_d, titles, descs, words, p.get("title") or "", p.get("meta_description") or "")


def text_problems(title: str, desc: str, primary: str) -> list[str]:
    """What is wrong with a proposed title or description (empty when fine): the limits, and a title that is only the keyword."""
    out = []
    t, k = " ".join((title or "").lower().split()), " ".join((primary or "").lower().split())
    if title is not None and title != "":
        if len(title) < 30 or len(title) > 62:
            out.append(f"The title is {len(title)} characters; it must be 30 to 60.")
        elif t == k or (k and set(t.split()) <= set(k.split()) | {"in", "the", "a", "for", "near", "me"}):
            out.append("The title is just the keyword; it must be a full phrase that also says what the page offers or where.")
    elif title == "" and desc == "":
        out.append("The title is missing.")
    if desc and not 120 <= len(desc) <= 160:
        out.append(f"The meta description is {len(desc)} characters; it must be 120 to 160.")
    return out


@router.post("/suggest")
def suggest(body: SuggestIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """An SEO plan for one page, not saved. Written from what the page says now and the business profile; the figures are Keyword Planner's, or marked not measured."""
    if not ai.is_configured():
        raise HTTPException(503, "AI is not set up, so a plan cannot be written.")
    crawled, _ = _latest_pages(db, b)
    p = next((x for x in crawled if _norm(x["url"]) == _norm(body.url)), None) or {"url": body.url}
    profile = ai.profile_text(b)
    tracked = [k.keyword for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id).limit(60))]
    country = market.serp_country(b)
    release_connection(db)  # the page and the AI are slow: the database connection is not held meanwhile
    page = _read_text(p["url"])
    system = ("You are a senior SEO. Plan ONE web page of a business: which search the page should win, and the title, meta description and H1 that do it. Base it only on what the page really "
              "says and what the business really offers; never promise or invent services, prices or places that are not in the text or profile. The title is at most 60 characters, the meta "
              "description 140 to 160 characters with a reason to click, one H1. Put the main keyword near the start of the title. Do not give search volumes. Reply with JSON only.")
    user_msg = (f"BUSINESS PROFILE\n{profile}\n\nPAGE {p['url']}\nCURRENT TITLE: {p.get('title') or '(none)'}\nCURRENT META DESCRIPTION: {p.get('meta_description') or '(none)'}\nCURRENT H1: {p.get('h1') or '(none)'}\n"
                f"HEADINGS: {' | '.join(page['headings']) or '(none)'}\nPAGE TEXT: {page['text'] or '(no readable text)'}\nKEYWORDS THE BUSINESS ALREADY TRACKS: {', '.join(tracked) or 'none'}\n"
                f"{('WANTED KEYWORD: ' + body.focus) if body.focus else ''}\n\n"
                'Return {"primary": "the one keyword this page should rank for", "secondary": ["4 to 8 related keywords the page can also cover"], "intent": "informational|commercial|transactional|local", '
                '"title": "...", "description": "...", "h1": "...", "notes": ["2 to 4 short, concrete things to add or fix on the page"]}')
    try:
        out = ai.complete_json(system, user_msg, temperature=0.3, max_tokens=1500)
    except ai.AiUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    primary = _clean(body.focus or out.get("primary"), 90).lower()
    secondary = [k for k in dict.fromkeys(_clean(x, 90).lower() for x in (out.get("secondary") or [])) if k and k != primary][:8]
    figures: dict = {}
    note = None
    if keyword_metrics.enabled():
        figures, why = keyword_metrics.lookup([primary, *secondary], country)
        note = why
    else:
        note = "Searches a month are not measured: Google Keyword Planner is not set up."

    def fig(k: str) -> dict:
        m = figures.get(k)
        return {"keyword": k, "volume": m.get("volume") if m else None, "competition": m.get("competition") if m else None}

    title, desc, h1 = _clean(out.get("title"), 90), _clean(out.get("description"), 260), _clean(out.get("h1"), 160)
    engine = _write_meta(db, b, p, page, out, primary, body.focus, crawled)
    title, desc = engine["title"] or title, engine["description"] or desc
    return {"url": p["url"], "primary": fig(primary), "secondary": [fig(k) for k in secondary], "intent": _clean(out.get("intent"), 20).lower(),
            "title": title, "description": desc, "h1": h1, "notes": [_clean(x, 200) for x in (out.get("notes") or [])][:4],
            "limits": {"title_ok": me.title_width(title) <= me.TITLE_PX, "description_ok": 400 <= me.desc_width(desc) <= me.DESC_PX}, "volume_note": note,
            "quality": engine["quality"], "title_options": engine["title_options"], "description_options": engine["description_options"], "decisions": engine["decisions"],
            "previous": {"title": p.get("title") or "", "description": p.get("meta_description") or ""},
            "source": "AI, from the page text and the business profile; searches a month from Google Keyword Planner"}


class SaveIn(BaseModel):
    url: str = Field(min_length=4, max_length=1000)
    plan: dict
    status: str = Field(default="draft", pattern="^(draft|done)$")


@router.put("/plan")
def save_plan(body: SaveIn, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Keep the plan for a page (the user's own edits included)."""
    row = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url == body.url))
    if row is None:
        row = PagePlan(business_id=b.id, url=body.url)
        db.add(row)
    row.plan, row.status = me.remember(row.plan, body.plan, body.plan.get("previous"), "saved by a person" if user else "engine"), body.status
    db.commit()
    return {"ok": True, "status": row.status}


@router.delete("/plan")
def delete_plan(url: str, b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    row = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url == url))
    if row is not None:
        db.delete(row)
        db.commit()
    return {"ok": True}


@router.get("/tags")
def tags(url: str, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """Every SEO tag the live page has now, each with its status, how much it matters, what it is for and the exact line to add when it is missing."""
    from ..services import page_tags  # noqa: PLC0415
    now, out = _read_and_build(db, b, url)
    return page_tags.annotate(now, out["html"], out["type"] == "article", out.get("lang", "en"))


def _inspect_cached(url: str) -> dict:
    """page_tags.inspect() with 10-minute in-memory cache."""
    import time as _t  # noqa: PLC0415
    from ..services import page_tags  # noqa: PLC0415
    hit = _inspect_cache.get(url)
    if hit and _t.time() - hit[0] < _INSPECT_TTL:
        return hit[1]
    result = page_tags.inspect(url)
    _inspect_cache[url] = (_t.time(), result)
    if len(_inspect_cache) > 200:
        _inspect_cache.pop(next(iter(_inspect_cache)))
    return result


def _read_and_build(db: Session, b: Business, url: str):
    from ..services import page_tags  # noqa: PLC0415
    crawled, _ = _latest_pages(db, b)
    p = next((x for x in crawled if _norm(x["url"]) == _norm(url)), None) or {"url": url}
    saved = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url.in_([url, url.rstrip("/"), url.rstrip("/") + "/"])))
    row = _row(p, saved, [])
    release_connection(db)
    try:
        now = _inspect_cached(url)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(502, f"The page could not be read: {str(exc)[:120]}") from exc
    ctx = _context(db, b, url, now)
    return now, {**page_tags.build_head(b, row, saved.plan if saved else None, now, ctx), "from_plan": bool(saved and saved.plan)}


def _context(db: Session, b: Business, url: str, now: dict) -> dict:
    """Real facts to fill the tags with: the best image we have (the page's own share image or an image on the page; the Google profile photo is only the background of the made share image), the dates the page was first seen and last changed in the sitemap."""
    from ..models import IndexPage  # noqa: PLC0415
    from ..services import page_tags  # noqa: PLC0415
    ctx: dict = {}
    have = next((i["value"] for g in now["groups"] for i in g["items"] if i["key"] == "og:image" and i["present"]), "")
    pics = [(have, "the page's own share image")] if have else []
    pics += [(u, "an image on the page") for u in (now.get("context") or {}).get("images", [])]
    for u, why in pics[:6]:
        dims = page_tags.measure(u)
        if dims and dims[0] >= 600 and dims[1] >= 315:
            ctx.update(image=u, image_dims=dims, image_from=why)
            break
    row = db.scalar(select(IndexPage).where(IndexPage.business_id == b.id, IndexPage.url.in_([url, url.rstrip("/"), url.rstrip("/") + "/"])))
    if row:
        first = row.first_seen_at.isoformat() if row.first_seen_at else None
        ctx["published"] = (row.lastmod and None) or first
        ctx["modified"] = row.lastmod or (row.changed_at.isoformat() if row.changed_at else first)
    return ctx


@router.get("/share-image")
def share_image(url: str, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """A 1200x630 share image for the page, made from its headline and the business name (on the Google profile photo when there is one). Download it and upload it to the website."""
    from fastapi.responses import Response  # noqa: PLC0415
    from ..services import page_tags  # noqa: PLC0415
    crawled, _ = _latest_pages(db, b)
    p = next((x for x in crawled if _norm(x["url"]) == _norm(url)), None) or {}
    saved = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url.in_([url, url.rstrip("/"), url.rstrip("/") + "/"])))
    headline = ((saved.plan or {}).get("h1") if saved and saved.plan else None) or p.get("h1") or p.get("title") or b.name
    photo = None
    if b.cover_photo and str(b.cover_photo).startswith("http"):
        import time as _t  # noqa: PLC0415
        hit = _photo_cache.get(b.cover_photo)
        if hit and _t.time() - hit[0] < _PHOTO_TTL:
            photo = hit[1]
        else:
            try:
                photo = _http.get(b.cover_photo, timeout=12).content
            except Exception:  # noqa: BLE001
                photo = None
            _photo_cache[b.cover_photo] = (_t.time(), photo)
    host = re.sub(r"^https?://(www\.)?", "", url).split("/")[0]
    name = b.name or host
    release_connection(db)
    return Response(page_tags.share_card(name, headline, host, photo), media_type="image/jpeg", headers={"Content-Disposition": 'attachment; filename="share-image.jpg"'})


@router.get("/head")
def head(url: str, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The <head> code to paste on the page: from its saved plan when there is one, else from what the page has now, with the business's real details."""
    _now, out = _read_and_build(db, b, url)
    return out


def _page_row(db: Session, b: Business, url: str):
    crawled, _ = _latest_pages(db, b)
    p = next((x for x in crawled if _norm(x["url"]) == _norm(url)), None) or {"url": url}
    saved = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url.in_([url, url.rstrip("/"), url.rstrip("/") + "/"])))
    return _row(p, saved, []), saved


@router.get("/keywords")
def page_keywords(url: str, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """The keywords that matter for one page, with where each comes from (Search Console, tracked, plan, the page's own words), searches a month, and where on the page it is used; plus Google
    figures for the page and the AI answers that cite it."""
    from ..services import page_insight  # noqa: PLC0415
    row, saved = _page_row(db, b, url)
    q = page_insight.gsc_queries(db, b, url)
    ai_ = page_insight.ai_citations(db, b, url)
    release_connection(db)
    try:
        text = _read_text(url)["text"]
    except HTTPException:
        text = ""
    rows = page_insight.keywords(db, b, row, saved.plan if saved else None, q, text)
    tot = {"clicks": sum(r["clicks"] for r in q["rows"]), "impressions": sum(r["impressions"] for r in q["rows"])} if q.get("rows") else None
    return {"keywords": rows, "gsc": {"state": q["state"], "message": q.get("message"), "days": q.get("days"), "totals": tot, "queries": len(q.get("rows", []))}, "ai": ai_}


@router.get("/readiness")
def page_readiness(url: str, b: Business = Depends(get_business), db: Session = Depends(get_db)):
    """AEO (answer engines), GEO (AI assistants) and SXO (visitor experience) checks of one page, read live."""
    from ..services import page_insight  # noqa: PLC0415
    row, _ = _page_row(db, b, url)
    release_connection(db)
    try:
        return page_insight.readiness(b, url, bool(row.get("js_only")))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(502, f"The page could not be checked: {str(exc)[:140]}") from exc
