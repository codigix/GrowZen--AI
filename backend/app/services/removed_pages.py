"""Pages that were taken off the website.

When a page is deleted from the site, the next audit notices it (the address answers 404/410, or shows a "not found" page with a 200),
and the agent then:
  1. marks the page as removed in Page Indexing and stops working on it (its page plan is deleted, keywords aimed at it are freed, fix tasks stop);
  2. tells IndexNow search engines (Bing and others) that the address is gone;
  3. takes it out of the site's sitemap (the code-fix step reads `removed_pages` from the project's autopilot state);
  4. prepares the Google request. Google has no API to request a removal and the Search Console connection here is read-only, so the person sends it
     in Search Console > Removals (the link is given). The agent then checks with URL Inspection and marks the request done once Google no longer shows the page.
Everything is read from the live site; nothing is guessed. A page that redirects to another address is a moved page, not a removed one."""
from __future__ import annotations

import logging
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Article, Business, IndexPage, Keyword, PagePlan

logger = logging.getLogger("removed_pages")
GONE = (404, 410)
NOT_FOUND = re.compile(r"\b(404|page not found|not found|no longer (?:exists|available)|does(?:n't| not) exist|page (?:is )?(?:missing|unavailable))\b", re.I)
MAX_CHECK = 80


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def state(b: Business) -> list[dict[str, Any]]:
    return list(((b.seo_autopilot or {}).get("removed_pages")) or [])


def gone_urls(b: Business) -> set[str]:
    return {x["url"].rstrip("/").lower() for x in state(b) if x.get("url")}


def _key(u: str) -> str:
    return u.split("#")[0].rstrip("/").lower()


def _title(html: str) -> str:
    m = re.search(r"<title[^>]*>(.*?)</title>", html[:80000], re.S | re.I)
    return " ".join(re.sub(r"<[^>]+>", " ", m.group(1)).split()) if m else ""


def fallback_signature(site: str) -> tuple[str, int] | None:
    """What the site shows for an address that does not exist. A single-page app often answers 200 with its home page for every unknown address
    (a soft 404): then (title, size) is that page's signature. None when the site answers a real 404."""
    import secrets
    try:
        r = httpx.get(site.rstrip("/") + f"/gz-missing-{secrets.token_hex(5)}/", timeout=15, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (compatible; GrowZenBot/1.0)"})
    except httpx.HTTPError:
        return None
    if r.status_code != 200 or "html" not in (r.headers.get("content-type") or "").lower():
        return None
    return _title(r.text), len(r.text)


def _live_gone(url: str, fb: tuple[str, int] | None = None, home: str = "") -> tuple[bool, str]:
    """Is the address really gone? An address that answers 404/410, or shows the site's own "page does not exist" answer (the fallback page, or a page that says
    "not found") with a 200. A redirect to another address is a moved page, not a removed one. Two tries, so a hiccup does not count."""
    if _key(url) == _key(home):
        return False, ""
    why = ""
    for _ in range(2):
        try:
            r = httpx.get(url, timeout=15, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (compatible; GrowZenBot/1.0)"})
        except httpx.HTTPError:
            return False, ""
        if _key(str(r.url)) != _key(url):  # sent somewhere else: moved
            return False, ""
        if r.status_code in GONE:
            why = f"The address answers HTTP {r.status_code}."
            continue
        if r.status_code == 200 and "html" in (r.headers.get("content-type") or "").lower():
            t = _title(r.text)
            h1 = re.search(r"<h1[^>]*>(.*?)</h1>", r.text[:80000], re.S | re.I)
            heads = f"{t} {re.sub('<[^>]+>', ' ', h1.group(1)) if h1 else ''}"
            if fb and t and t == fb[0] and abs(len(r.text) - fb[1]) <= max(400, fb[1] * 0.02):
                why = "The address answers 200 but shows the site's home page, the same as for any address that does not exist (a soft 404)."
                continue
            if NOT_FOUND.search(heads) and len(re.sub(r"<[^>]+>", " ", r.text).split()) < 400:
                why = "The address answers 200 but the page says it was not found (a soft 404)."
                continue
        return False, ""
    return bool(why), why


def sweep(db: Session, b: Business) -> dict[str, Any]:
    """Find pages that are gone, drop them from the automation, tell IndexNow, and check the Google requests made earlier."""
    from . import indexing
    if not b.website:
        return {"skipped": "no website"}
    rows = [r for r in db.scalars(select(IndexPage).where(IndexPage.business_id == b.id)) if r.g_state != "removed" and r.skip_reason != "removed" and indexing.needs_index(r.url)]
    arts = list(db.scalars(select(Article).where(Article.business_id == b.id, Article.react_url.is_not(None))))
    alive = {_key(a.react_url) for a in arts if a.react_status != "deleted"}  # a post published again under the same address is not a removed page
    deleted = {_key(a.react_url): a for a in arts if a.react_status == "deleted" and _key(a.react_url) not in alive}  # posts taken off the site on purpose
    # first the pages that left the sitemap, then the rest, so the pages most likely deleted are looked at first
    rows.sort(key=lambda r: (r.in_sitemap is True, r.url))
    rows = rows[:MAX_CHECK]
    with ThreadPoolExecutor(max_workers=8) as ex:
        fb = fallback_signature(b.website)
        res = list(ex.map(lambda r: _live_gone(r.url, fb, b.website), rows))
    new: list[dict[str, Any]] = []
    for r, (gone, why) in zip(rows, res):
        if not gone and _key(r.url) in deleted:
            gone, why = True, "The post was deleted from the website" + (" (the host may still serve an old copy of the page until it is removed from the server)." if True else ".")
        if not gone:
            continue
        r.g_state, r.skip_reason, r.in_sitemap = "removed", "removed", False
        r.g_reason = f"Removed from the website. {why}"[:255]
        new.append({"url": r.url, "gone_at": _now(), "why": why, "indexnow": None, "google": "to request"})
    have = state(b)
    known = {x["url"].rstrip("/").lower() for x in have}
    new = [x for x in new if x["url"].rstrip("/").lower() not in known]
    # a removed page comes off the automation: its page plan goes, keywords aimed at it are free to be mapped again
    for x in new:
        key = x["url"].rstrip("/").lower()
        for p in db.scalars(select(PagePlan).where(PagePlan.business_id == b.id)):
            if p.url.rstrip("/").lower() == key:
                db.delete(p)
        for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id)):
            if k.target_url and k.target_url.rstrip("/").lower() == key:
                k.target_url = None
    if new:  # tell the search engines that take submissions (IndexNow) that these addresses are gone
        try:
            st = indexing.setting(db, b)
            if st.key_verified_at:
                ok, _code, _msg = indexing.indexnow(indexing.host_of(b), st.indexnow_key, indexing.key_location(b, st.indexnow_key), [x["url"] for x in new])
                for x in new:
                    x["indexnow"] = bool(ok)
        except Exception:  # noqa: BLE001
            logger.exception("IndexNow removal notice failed")
    allp = have + new
    # Google: a page that URL Inspection no longer shows as indexed means Google dropped it, so its removal request counts as done
    open_ = [x for x in allp if x.get("google") == "to request"][:10]
    if open_:
        try:
            from . import gsc_access
            st_, _msg, sc, site = gsc_access.search_console(db, b, indexing.host_of(b))
            if st_ == "ok":
                for x in open_:
                    try:
                        res = indexing.parse_inspection(sc.inspect(site, x["url"]))
                        x["checked_at"] = _now()
                        x["google_state"] = res.get("state")
                        if res.get("state") != "indexed":
                            x["google"] = "done"
                    except Exception:  # noqa: BLE001 - quota or permission: try again tomorrow
                        pass
        except Exception:  # noqa: BLE001
            logger.exception("Google removal check failed")
    b.seo_autopilot = {**(b.seo_autopilot or {}), "removed_pages": allp[-200:]}
    db.commit()
    return {"found": len(new), "open": sum(1 for x in allp if x.get("google") == "to request"), "urls": [x["url"] for x in new]}


def request_link(b: Business) -> str:
    host = re.sub(r"^https?://", "", (b.website or "")).split("/")[0]
    return f"https://search.google.com/search-console/removals?resource_id={quote('sc-domain:' + host.removeprefix('www.'), safe='')}"


def summary(b: Business) -> dict[str, Any] | None:
    items = state(b)
    if not items:
        return None
    return {"items": items[-30:][::-1], "to_request": [x["url"] for x in items if x.get("google") == "to request"], "request_link": request_link(b)}
