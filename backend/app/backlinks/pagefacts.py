"""What the page that carries a link says about itself, read from the page: its language, whether it is made for phones, how many links it has to other sites and inside itself, and where on
the page our link sits (header, navigation, sidebar, content or footer). A page is read once and the answer is kept for a few days, so opening the list again is fast.

The pages are other people's websites, so they are read through the safe client (it refuses private addresses) with a short time-out and a size limit."""
from __future__ import annotations

import hashlib
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from urllib.parse import urlsplit

import httpx
from bs4 import BeautifulSoup
from sqlalchemy.orm import Session

from ..models import Business
from ..services import provider_cache
from ..services.url_safety import SSRFSafeTransport, SSRFValidationError
from . import hub

log = logging.getLogger("seo.backlinks.pagefacts")
KEPT_DAYS = 3
MAX_BYTES = 1_500_000
MAX_ITEMS = 30
_PLACES = (("Footer", re.compile(r"footer|colophon", re.I)), ("Sidebar", re.compile(r"sidebar|widget|aside", re.I)), ("Navigation", re.compile(r"(^|[\s_-])(nav|navbar|menu)([\s_-]|$)", re.I)),
           ("Header", re.compile(r"header|masthead|topbar", re.I)), ("Content", re.compile(r"article|content|entry|post|main", re.I)))


def _host(url: str) -> str:
    return urlsplit(url if "//" in url else f"//{url}").netloc.lower().removeprefix("www.")


def _key(url: str) -> str:
    """A web address without the scheme, `www.` and a closing slash: two ways of writing the same page give one key."""
    p = urlsplit(url)
    return f"{p.netloc.lower().removeprefix('www.')}{p.path.rstrip('/')}".lower() + (f"?{p.query}" if p.query else "")


def _where(a: Any) -> str:
    """Where on the page a link is: the nearest part of the page that tells (a footer, a sidebar, the menu, the header, the article)."""
    found: set[str] = set()
    for el in a.parents:
        if not getattr(el, "name", None):
            continue
        tag = el.name.lower()
        words = " ".join([tag, *(el.get("class") or []), str(el.get("id") or ""), str(el.get("role") or "")])
        for name, pattern in _PLACES:
            if (name == "Footer" and tag == "footer") or (name == "Sidebar" and tag == "aside") or (name == "Navigation" and tag == "nav") or (name == "Header" and tag == "header") \
                    or (name == "Content" and tag in ("article", "main")) or pattern.search(words):
                found.add(name)
        if found and tag in ("body", "html"):
            break
    for name in ("Footer", "Sidebar", "Navigation", "Header", "Content"):  # the part that is most telling wins
        if name in found:
            return name
    return "Page"


def _fetch(url: str) -> str | None:
    """The page's HTML, or None when it cannot be read. Overridden in tests."""
    try:
        with httpx.Client(transport=SSRFSafeTransport(retries=0), timeout=8, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (compatible; GrowZenLinkReader/1.0)", "Accept": "text/html"}) as c:
            r = c.get(url)
    except (httpx.HTTPError, SSRFValidationError, ValueError):
        return None
    if r.status_code != 200 or "html" not in r.headers.get("content-type", "") or len(r.content) > MAX_BYTES:
        return None
    return r.text


def parse(html: str, page_url: str, own_domain: str) -> dict[str, Any]:
    """The facts of one page, and the place of each link on it that points to `own_domain`."""
    soup = BeautifulSoup(html, "html.parser")
    here = _host(page_url)
    ext = inn = 0
    places: dict[str, str] = {}
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
            continue
        if re.match(r"^(https?:)?//", href):
            h = _host(href)
            if h == here:
                inn += 1
            else:
                ext += 1
            if h == own_domain or h.endswith("." + own_domain):
                places.setdefault(_key(href if href.startswith("http") else "https:" + href), _where(a))
        else:
            inn += 1
    root = soup.find("html")
    lang = (root.get("lang") or "").split("-")[0].upper() if root else ""
    return {"read": True, "ext": ext, "int": inn, "lang": lang or None, "mobile": bool(soup.find("meta", attrs={"name": re.compile("^viewport$", re.I)})), "places": places}


def read_page(url: str, own_domain: str) -> dict[str, Any]:
    """One page's facts, from the kept answer when there is a fresh one. A page that cannot be read answers {"read": False} and is not kept (it may work next time)."""
    cache_key = hashlib.sha1(f"{url}|{own_domain}".encode()).hexdigest()
    kept = provider_cache.get("bl_page", cache_key, KEPT_DAYS)
    if kept is not None:
        return {k: v for k, v in kept.items() if k != "saved_at"}
    html = _fetch(url)
    if html is None:
        return {"read": False, "ext": None, "int": None, "lang": None, "mobile": None, "places": {}}
    out = parse(html, url, own_domain)
    provider_cache.put("bl_page", cache_key, out)
    return out


def link_facts(db: Session, b: Business, items: list[dict[str, Any]]) -> dict[str, Any]:
    """For up to MAX_ITEMS links ({id, source_url, target_url}): the facts of the page that carries each, and where the link sits on it."""
    domain = hub.own_domain(db, b.id)
    if not domain:
        return {"facts": {}}
    items = [x for x in items[:MAX_ITEMS] if str(x.get("source_url", "")).lower().startswith(("http://", "https://"))]
    urls = sorted({x["source_url"] for x in items})
    with ThreadPoolExecutor(max_workers=6) as pool:
        pages = dict(zip(urls, pool.map(lambda u: read_page(u, domain), urls)))
    out: dict[str, Any] = {}
    for x in items:
        pg = pages[x["source_url"]]
        places = pg.get("places") or {}
        target = _key(x["target_url"])
        place = places.get(target) or next((v for k, v in places.items() if k.split("?")[0] == target.split("?")[0]), None)
        out[str(x["id"])] = {"read": pg["read"], "ext": pg["ext"], "int": pg["int"], "lang": pg["lang"], "mobile": pg["mobile"], "placement": place}
    return {"facts": out}
