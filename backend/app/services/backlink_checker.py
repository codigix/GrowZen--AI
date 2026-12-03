"""Backlink Checker: for each page that should link to you, is the link really there, and what kind of link is it?

Read live from the linking page (never from a guess):
  - working / link missing / page error, with the HTTP status
  - the link itself: anchor text, follow or nofollow (rel nofollow, sponsored, ugc, and a page-wide robots nofollow), where on the page it sits
  - whether the linking page is noindex (a link on a page Google will not index is worth little) or points its canonical somewhere else
  - the kind of site (directory, social, forum, blog, news, education, government, business website): decided by fixed rules, and labelled as such
Domain Authority, Page Authority, Spam Score and referring domains are MOZ's numbers: they can only come from Moz's own API (MOZ_ACCESS_ID and MOZ_SECRET_KEY in the server settings).
Without them these fields say "not available" and nothing is estimated or invented. The software's own link graph is a different, separately labelled source.
"""
import logging
import re
import threading
import time
from app.services.fanout import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlsplit

import httpx

from ..backlinks.extract import extract_page
from ..backlinks.urls import normalize_url, registrable_domain
from ..config import get_settings
from ..competitors import intel
from .net import site_client
from .url_safety import SSRFValidationError, resolve_and_validate, validate_url_shape

log = logging.getLogger("seo.backlink_checker")
MAX_BYTES = 2 * 1024 * 1024
MAX_SOURCES = 25
FETCH_TIMEOUT = 15
MOZ_URL = "https://lsapi.seomoz.com/v2/url_metrics"
SOCIAL = {"facebook.com", "instagram.com", "twitter.com", "x.com", "linkedin.com", "pinterest.com", "youtube.com", "tiktok.com", "threads.net", "snapchat.com", "t.me", "wa.me"}
FORUM = {"reddit.com", "quora.com", "stackexchange.com", "stackoverflow.com"}
BLOG_HOSTS = {"wordpress.com", "blogspot.com", "medium.com", "tumblr.com", "substack.com", "wixsite.com", "weebly.com", "blogger.com", "hashnode.dev"}


class CheckError(Exception):
    pass


_GOOGLE: dict[str, tuple[float, dict[str, Any] | None]] = {}


def google_configured() -> bool:
    from ..config import get_settings
    return bool(get_settings().serper_api_key.strip())


def google_presence(url: str) -> dict[str, Any] | None:
    """What google.com itself shows for this exact page: is it indexed (a `site:` search for the address finds it), and under what title and snippet. Read through Serper; None when it cannot be read.
    Kept a day. This is the only part of the Google result page that is data about the page: authority numbers shown by browser toolbars are added by the toolbar, not by Google."""
    import time
    from urllib.parse import urlsplit

    from ..config import get_settings
    if not google_configured():
        return None
    hit = _GOOGLE.get(url)
    if hit and time.time() - hit[0] < 86400:
        return hit[1]
    sp = urlsplit(url)
    key = (sp.hostname or "").removeprefix("www.") + (sp.path or "").rstrip("/")
    out = None
    try:
        r = httpx.post("https://google.serper.dev/search", headers={"X-API-KEY": get_settings().serper_api_key.strip(), "Content-Type": "application/json"}, json={"q": f"site:{key}", "num": 10}, timeout=20)
        if r.status_code == 200:
            items = r.json().get("organic") or []
            norm = lambda u: (urlsplit(u).hostname or "").removeprefix("www.") + (urlsplit(u).path or "").rstrip("/")  # noqa: E731
            match = next((i for i in items if norm(i.get("link") or "") == key), None)
            out = {"indexed": match is not None, "title": (match or {}).get("title"), "snippet": ((match or {}).get("snippet") or "")[:220], "position": (match or {}).get("position"), "pages_found": len(items)}
            _GOOGLE[url] = (time.time(), out)
    except (httpx.HTTPError, ValueError):
        out = None
    return out


_DFS: dict[str, tuple[float, dict[str, Any]]] = {}
DFS_URL = "https://api.dataforseo.com/v3/backlinks/"


def dfs_configured() -> bool:
    from ..config import get_settings
    return bool(get_settings().dataforseo_auth.strip())


def _dfs_call(endpoint: str, targets: list[str]) -> dict[str, dict[str, Any]]:
    from ..config import get_settings
    r = httpx.post(f"{DFS_URL}{endpoint}/live", json=[{"targets": targets}], headers={"Authorization": f"Basic {get_settings().dataforseo_auth.strip()}"}, timeout=40)
    body = r.json()
    task = (body.get("tasks") or [{}])[0]
    if 40200 in (body.get("status_code"), task.get("status_code")) or r.status_code == 402:
        raise CheckError("Your DataForSEO balance is empty: add funds in its Billing section, then try again.")
    if r.status_code != 200 or body.get("status_code") != 20000:
        raise CheckError(f"DataForSEO: {body.get('status_message') or r.status_code}")
    if task.get("status_code") != 20000:
        raise CheckError(f"DataForSEO: {task.get('status_message') or 'task failed'}")
    items = ((task.get("result") or [{}])[0] or {}).get("items") or []
    return {str(i.get("target")): i for i in items}


def dfs_scores(domains: list[str], pages: list[str]) -> dict[str, dict[str, Any]]:
    """DataForSEO's own authority numbers: DA-like = domain rank (0-1000 shown as 0-100), PA-like = page rank, spam = its backlink spam score (0-100).
    Keyed by domain and by page URL. {} without a login; raises CheckError with the reason when DataForSEO refuses. Kept a day per target."""
    import time
    if not dfs_configured():
        return {}
    now = time.time()
    out: dict[str, dict[str, Any]] = {}
    need_rank, need_spam = [], []
    for t in list(dict.fromkeys(domains + pages)):
        hit = _DFS.get(t)
        if hit and now - hit[0] < 30 * 86400:
            out[t] = hit[1]
        else:
            need_rank.append(t)
            if t in domains:
                need_spam.append(t)
    if need_rank:
        ranks = _dfs_call("bulk_ranks", need_rank[:100])
        spam = _dfs_call("bulk_spam_score", need_spam[:100]) if need_spam else {}
        for t in need_rank[:100]:
            rk = (ranks.get(t) or {}).get("rank")
            sp = (spam.get(t) or {}).get("spam_score")
            v = {"rank": round(rk / 10) if isinstance(rk, (int, float)) else None, "spam": sp}
            out[t] = v
            if v["rank"] is not None or sp is not None:  # a lookup that found nothing is not kept: it is asked again next time
                _DFS[t] = (now, v)
    return out


_OPR: dict[str, tuple[float, dict[str, Any]]] = {}


def opr_configured() -> bool:
    from ..config import get_settings
    return bool(get_settings().openpagerank_api_key.strip())


def opr_ranks(domains: list[str]) -> dict[str, dict[str, Any]]:
    """Open PageRank's 0-10 domain rank (from the Common Crawl link graph) for each domain. {} when no key or the service fails; kept a day per domain."""
    import time

    from ..config import get_settings
    if not opr_configured() or not domains:
        return {}
    now = time.time()
    out: dict[str, dict[str, Any]] = {}
    todo = []
    for d in dict.fromkeys(domains):
        hit = _OPR.get(d)
        if hit and now - hit[0] < 86400:
            out[d] = hit[1]
        else:
            todo.append(d)
    for i in range(0, len(todo), 100):
        chunk = todo[i:i + 100]
        try:
            r = httpx.get("https://openpagerank.com/api/v1.0/getPageRank", params=[("domains[]", d) for d in chunk], headers={"API-OPR": get_settings().openpagerank_api_key.strip()}, timeout=20)
            if r.status_code != 200:
                break
            for item in r.json().get("response", []):
                if item.get("status_code") == 200:
                    v = {"rank": item.get("page_rank_decimal"), "global_rank": item.get("rank")}
                    out[item["domain"]] = v
                    _OPR[item["domain"]] = (now, v)
        except (httpx.HTTPError, ValueError, KeyError):
            break
    return out


def moz_configured() -> bool:
    s = get_settings()
    return bool(getattr(s, "moz_access_id", "") and getattr(s, "moz_secret_key", ""))


def target_of(raw: str) -> dict[str, str]:
    """What the links must point to: a whole site ("example.com") or one page ("example.com/page")."""
    t = (raw or "").strip()
    if not t:
        raise CheckError("Enter the website or page the links should point to.")
    url = t if re.match(r"^https?://", t, re.I) else f"https://{t}"
    try:
        validate_url_shape(url)
        n = normalize_url(url)
    except (SSRFValidationError, ValueError) as exc:
        raise CheckError("That is not a valid website address.") from exc
    parts = urlsplit(n)
    host = registrable_domain((parts.hostname or "").lower())
    path = parts.path.rstrip("/")
    return {"domain": host, "path": path if path else "", "label": host + path}


def categorize(source_url: str, placement: str | None, title: str | None) -> dict[str, str]:
    """The kind of site the link is on, by fixed rules on the address and the page: a label, not a quality score."""
    parts = urlsplit(source_url)
    host = (parts.hostname or "").lower().removeprefix("www.")
    dom = registrable_domain(host)
    path = parts.path.lower()
    text = f"{host} {path} {(title or '').lower()}"
    if dom in SOCIAL or any(host.endswith("." + d) for d in SOCIAL):
        return {"key": "social", "label": "Social media", "why": "A social network."}
    if dom in FORUM or re.search(r"(^|[./-])(forum|forums|community|discuss|board)([./-]|$)", host + path):
        return {"key": "forum", "label": "Forum / community", "why": "A forum or Q&A site."}
    if host.endswith((".gov", ".gov.in", ".nic.in")) or ".gov." in host:
        return {"key": "government", "label": "Government", "why": "A government domain."}
    if host.endswith((".edu", ".ac.in", ".edu.in")) or ".edu." in host or ".ac." in host:
        return {"key": "education", "label": "Education", "why": "An education domain."}
    if dom in BLOG_HOSTS or any(host.endswith("." + d) for d in BLOG_HOSTS) or re.search(r"(^|[./-])blog([./-]|$)|/blog/|/\d{4}/\d{2}/", host + path):
        return {"key": "blog", "label": "Blog", "why": "A blog platform or a blog post address."}
    if dom in ("wikipedia.org", "wikimedia.org", "wikihow.com", "britannica.com") or host.endswith(".wikipedia.org"):
        return {"key": "reference", "label": "Reference / encyclopedia", "why": "A reference site."}
    if intel.is_directory(host) or re.search(r"(directory|listing|yellowpages|business-list|classified|citation|local-?listing)", text):
        return {"key": "directory", "label": "Directory / listing", "why": "A directory or listing site."}
    if re.search(r"(news|press|times|herald|post|magazine|journal)", host) or re.search(r"/(news|press|article)/", path):
        return {"key": "news", "label": "News / press", "why": "A news or press site."}
    if placement == "comment":
        return {"key": "comment", "label": "Comment", "why": "The link is in a comment."}
    return {"key": "website", "label": "Business website", "why": "An ordinary website."}


def _fetch(url: str) -> tuple[int | None, str, str | None, int, str | None]:
    """(status, html, final_url, ms, error). Up to 2 MB of the page; redirects are followed (each hop is checked for private addresses)."""
    began = time.monotonic()
    try:
        with site_client(FETCH_TIMEOUT) as c, c.stream("GET", url) as r:
            body = bytearray()
            for chunk in r.iter_bytes():
                body += chunk
                if len(body) > MAX_BYTES:
                    break
            ctype = r.headers.get("content-type", "").lower()
            text = body.decode(r.encoding or "utf-8", errors="replace") if ("html" in ctype or not ctype) else ""
            return r.status_code, text, str(r.url), int((time.monotonic() - began) * 1000), None if text or r.status_code >= 400 else f"The page is not HTML ({ctype or 'unknown type'})."
    except SSRFValidationError as exc:
        return None, "", None, int((time.monotonic() - began) * 1000), str(exc)
    except httpx.TimeoutException:
        return None, "", None, int((time.monotonic() - began) * 1000), "The page took too long to answer."
    except httpx.HTTPError as exc:
        return None, "", None, int((time.monotonic() - began) * 1000), f"The page could not be opened ({type(exc).__name__})."


REDIRECT_SEGMENTS = frozenset({"redirect", "out", "go", "away", "exit", "link", "outgoing", "click", "r", "l", "jump", "external", "leave", "goto", "redir"})
REDIRECT_PARAMS = frozenset({"url", "u", "to", "target", "dest", "destination", "goto", "redirect", "redirect_to", "link", "href"})
BLOCKED_STATUSES = frozenset({401, 403, 405, 429, 503})  # the site refused our check: that says nothing about whether the link is there


def unwrap_redirect(href: str) -> str | None:
    """Where a link goes when the page sends it through its own redirect (justpaste.it/redirect/<id>/https%3A%2F%2Fyour-site..., site.com/out?url=...): the address inside, or None.
    Only a redirect-like address counts, so a "share on Facebook" button (sharer?u=...) is not taken for a link."""
    from urllib.parse import parse_qsl, unquote
    p = urlsplit(href)
    segs = [x for x in p.path.lower().split("/") if x]
    if not any(x in REDIRECT_SEGMENTS for x in segs[:-1]) and not (segs and segs[-1] in REDIRECT_SEGMENTS):
        return None
    for k, v in parse_qsl(p.query):
        if k.lower() in REDIRECT_PARAMS and re.match(r"^https?://", v, re.I):
            return v
    m = re.search(r"(https?(?::|%3A)(?:/|%2F){2}[^\s]+)", p.path + ("?" + p.query if p.query else ""), re.I)
    if not m:
        return None
    inner = unquote(m.group(1))
    if re.match(r"^https?%3A", inner, re.I):  # encoded twice
        inner = unquote(inner)
    return inner if re.match(r"^https?://", inner, re.I) and (urlsplit(inner).hostname or "") != (p.hostname or "") else None


def _matches(href: str, tgt: dict[str, str]) -> bool:
    p = urlsplit(href)
    host = (p.hostname or "").lower().removeprefix("www.")
    if not (host == tgt["domain"] or host.endswith("." + tgt["domain"]) or registrable_domain(host) == tgt["domain"]):  # www. and subdomains of the target count
        return False
    return not tgt["path"] or (p.path.rstrip("/") + "/").startswith(tgt["path"] + "/") or p.path.rstrip("/") == tgt["path"]


# One request at a time to a site, with a short gap: a long list of pages of one site (a paste site, a directory) would otherwise look like an attack and be answered with 429.
_HOST_GAP = 1.2
_host_locks: dict[str, threading.Lock] = {}
_host_last: dict[str, float] = {}
_gate = threading.Lock()


def _polite(host: str) -> None:
    with _gate:
        lock = _host_locks.setdefault(host, threading.Lock())
    with lock:
        wait = _host_last.get(host, 0.0) + _HOST_GAP - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        _host_last[host] = time.monotonic()


def _blank(source_url: str) -> dict[str, Any]:
    return {"source_url": source_url[:1000], "source_domain": "", "state": "page_error", "http_status": None, "final_url": None, "ms": None, "error": None, "links": [], "link": None,
            "follow": None, "page_noindex": None, "page_nofollow": None, "canonical_elsewhere": None, "category": None, "checked_at": datetime.now(timezone.utc).isoformat()}


def _analyse(out: dict[str, Any], html: str, final: str | None, source_url: str, tgt: dict[str, str], rendered: bool = False) -> dict[str, Any]:
    """Read one page's HTML: is there a link to the target (also through the page's own redirect), how it is marked, and what kind of page it is. A page that draws its content with JavaScript is
    loaded in headless Chrome (the same guarded renderer the crawler uses) and read again, so it ends as working or missing and not as undecided."""
    import dataclasses
    page = extract_page(html, final or source_url)
    seen_links = []
    for lk in page.links:  # a link sent through the page's own redirect is a link to the address inside it
        inner = unwrap_redirect(lk.target_url)
        seen_links.append(dataclasses.replace(lk, target_url=inner, internal=False) if inner else lk)
    mine = [lk for lk in seen_links if not lk.internal and _matches(lk.target_url, tgt)]
    out["page_noindex"], out["page_nofollow"] = page.noindex, page.nofollow_all
    if page.canonical and registrable_domain((urlsplit(page.canonical).hostname or "").lower()) not in ("", out["source_domain"]):
        out["canonical_elsewhere"] = page.canonical[:300]
    out["category"] = categorize(final or source_url, mine[0].placement if mine else None, page.title)
    out["title"] = (page.title or "")[:200]
    if rendered:
        out["rendered"] = True
    if not mine:
        words = len(re.sub(r"<(script|style)[\s\S]*?</\1>|<[^>]+>", " ", html, flags=re.I).split())
        if words < 60 and re.search(r"<script", html, re.I) and not rendered:  # the page draws its content with JavaScript: a plain read cannot see links added by it
            try:
                from ..backlinks import renderer  # noqa: PLC0415
                if renderer.available():
                    return _analyse(out, renderer.render(final or source_url), final, source_url, tgt, rendered=True)
                out["render_error"] = "Chrome is not installed on the server, so JavaScript pages cannot be read."
            except Exception as exc:  # noqa: BLE001 - the plain result stands
                out["render_error"] = str(exc)[:160]
            out["state"], out["js_built"], out["block"] = "unconfirmed", True, "js"
            out["error"] = "The page builds its content with JavaScript and could not be loaded in a browser here" + (f" ({out['render_error']})" if out.get("render_error") else "") + ". Use “Check from page source” on the row."
            return out
        # The page loads but has no link to the target. Does it carry the domain's own information? The domain written out, or the brand name taken from it: then the page is about the
        # business and counts as working (evidence "mention" or "brand"), not as missing. A link is the strongest evidence and is kept separate.
        text_only = re.sub(r"<(script|style)[\s\S]*?</\1>|<[^>]+>", " ", html, flags=re.I)
        brand = tgt["domain"].split(".")[0]
        if tgt["path"]:  # a link to one particular page was asked for: only that link counts
            out["state"] = "link_missing"
        elif re.search(re.escape(tgt["domain"]), text_only, re.I):  # in what a visitor reads, not in an address inside a link to another page
            out["state"], out["evidence"] = "working", "mention"
            out["note"] = "The page loads and carries your domain, but not as a link."
        elif len(brand) >= 4 and re.search(r"(?<![a-z0-9])" + re.escape(brand) + r"(?![a-z0-9])", text_only, re.I):
            out["state"], out["evidence"] = "working", "brand"
            out["note"] = f"The page loads and names your brand ({brand}), but has no link to your site."
        else:
            out["state"] = "link_missing"
        return out
    out["state"], out["evidence"] = "working", "link"
    out["links"] = [{"href": lk.target_url[:500], "anchor": lk.anchor_text, "rel": lk.rel_attributes, "type": lk.link_type, "placement": lk.placement} for lk in mine[:5]]
    first = mine[0]
    rel = set(first.rel_attributes)
    out["link"] = out["links"][0]
    out["follow"] = "nofollow" if ("nofollow" in rel or page.nofollow_all) else "sponsored" if "sponsored" in rel else "ugc" if "ugc" in rel else "dofollow"
    return out


def _fetch_as_browser(url: str) -> tuple[int | None, str, str | None]:
    """A second try for a page that refused the plain check: the same request with a real Chrome's TLS and header fingerprint (curl_cffi, a local library), then the page loaded in
    headless Chrome on this machine. No outside service. Every address is checked for private hosts first. (status, html, final_url); html is '' when both fail."""
    status, html, final = None, "", None
    try:
        from curl_cffi import requests as cr  # noqa: PLC0415
        resolve_and_validate(url)
        r = cr.get(url, impersonate="chrome", timeout=FETCH_TIMEOUT, allow_redirects=True, max_redirects=5)
        final = str(r.url)
        resolve_and_validate(final)  # where the redirects ended must be a public address too
        status, html = r.status_code, (r.text[:MAX_BYTES] if r.status_code < 400 else "")
    except Exception:  # noqa: BLE001 - fall through to the browser
        pass
    if html:
        return status, html, final
    try:
        from ..backlinks import renderer  # noqa: PLC0415
        if renderer.available():
            return 200, renderer.render(url), url
    except Exception:  # noqa: BLE001
        pass
    return status, "", final


def check_one(source_url: str, tgt: dict[str, str]) -> dict[str, Any]:
    out = _blank(source_url)
    try:
        source_url = normalize_url(source_url if re.match(r"^https?://", source_url, re.I) else f"https://{source_url}")
        validate_url_shape(source_url)
    except (SSRFValidationError, ValueError):
        out["error"] = "That is not a valid page address."
        return out
    out["source_url"] = source_url[:1000]
    out["source_domain"] = registrable_domain((urlsplit(source_url).hostname or "").lower())
    host = (urlsplit(source_url).hostname or "").lower()
    for wait in (0, 3, 8):  # a site that says "too many requests" or "busy" is asked again, politely, a little later
        if wait:
            time.sleep(wait)
        _polite(host)
        status, html, final, ms, err = _fetch(source_url)
        if status not in (429, 503):
            break
    out.update(http_status=status, final_url=final, ms=ms, error=err)
    if status is None or status >= 400 or not html:
        out["error"] = err or (f"The page answered {status}." if status else "The page could not be read.")
        if status in BLOCKED_STATUSES:  # the site refused the plain check: try as a real browser would, here on the server, before giving up
            b_status, b_html, b_final = _fetch_as_browser(source_url)
            if b_html:
                out.update(http_status=b_status, final_url=b_final or final, error=None, via_browser=True)
                return _analyse(out, b_html, b_final or final, source_url, tgt)
        if status in BLOCKED_STATUSES:  # a refusal is not a broken page, and not a missing link
            out["state"], out["block"] = "unconfirmed", "refused"
            out["error"] = f"The site blocks automated checks (it answered {status}). Open the page in your browser and use “Check from page source” on the row: the link is then checked properly."
        return out
    return _analyse(out, html, final, source_url, tgt)


def check_html(source_url: str, html: str, tgt: dict[str, str]) -> dict[str, Any]:
    """The same check on a page's source that a person copied from their browser (a site that blocks automated reads): no page is fetched, the link is looked for in what was pasted."""
    out = _blank(source_url)
    try:
        source_url = normalize_url(source_url if re.match(r"^https?://", source_url, re.I) else f"https://{source_url}")
        validate_url_shape(source_url)
    except (SSRFValidationError, ValueError):
        out["error"] = "That is not a valid page address."
        return out
    out["source_url"] = source_url[:1000]
    out["source_domain"] = registrable_domain((urlsplit(source_url).hostname or "").lower())
    out["pasted"] = True
    if len(html.strip()) < 200 or "<" not in html:
        out["error"] = "That does not look like a page's source. In your browser press Ctrl+U on the page, select everything, copy, and paste it here."
        return out
    res = _analyse(out, html, None, source_url, tgt, rendered=True)
    if res.get("state") == "link_missing":
        # A page that draws its content with JavaScript has almost no text in its raw source (Ctrl+U), so "no link" there proves nothing: say so, and say what to copy instead.
        words = len(re.sub(r"<(script|style)[\s\S]*?</>|<[^>]+>", " ", html, flags=re.I).split())
        if words < 60 and re.search(r"<script", html, re.I):
            res["state"], res["block"], res["js_built"] = "unconfirmed", "js", True
            res["error"] = ("This source has almost no text: the page draws its content with JavaScript, so the link is not in it. In your browser press F12, open Elements, right-click the <html> line, "
                            "choose Copy, then Copy outerHTML, and paste that here instead.")
    return res


MOZ_QUOTA_MSG = "Moz accepted the login but this account has no lookups left for the period (its allowance is used up or is zero), so DataForSEO is used until Moz has quota again."
MOZ_PAUSE_SECONDS = 1800
_moz_pause_until = 0.0


def moz_paused() -> bool:
    """True for half an hour after Moz answered that the quota is used up: it is not asked again meanwhile, and DataForSEO is used. It is asked again after that, so Moz returns by itself when its quota renews."""
    return time.monotonic() < _moz_pause_until


def moz_available() -> bool:
    return moz_configured() and not moz_paused()


def moz_metrics(urls: list[str]) -> dict[str, dict[str, Any]]:
    """DA, PA, Spam Score and referring root domains for each URL, from Moz's API. {} when it is not configured; raises CheckError with the reason when Moz refuses."""
    s = get_settings()
    global _moz_pause_until
    if not moz_configured() or not urls:
        return {}
    if moz_paused():
        raise CheckError(MOZ_QUOTA_MSG)
    try:
        r = httpx.post(MOZ_URL, json={"targets": urls[:50]}, auth=(s.moz_access_id, s.moz_secret_key), timeout=30)
    except httpx.HTTPError as exc:
        raise CheckError(f"Moz could not be reached ({type(exc).__name__}).") from exc
    if r.status_code == 403 and "quota" in r.text.lower():
        _moz_pause_until = time.monotonic() + MOZ_PAUSE_SECONDS
        raise CheckError(MOZ_QUOTA_MSG)
    if r.status_code in (401, 403):
        raise CheckError("Moz refused the credentials: check MOZ_ACCESS_ID and MOZ_SECRET_KEY.")
    if r.status_code == 429:
        raise CheckError("Moz rate limit reached: try again later.")
    if r.status_code >= 400:
        raise CheckError(f"Moz answered {r.status_code}.")
    out: dict[str, dict[str, Any]] = {}
    for item in (r.json().get("results") or []):
        page = item.get("page") or item.get("root_domain")
        if not page:
            continue
        out[str(page)] = {"da": item.get("domain_authority"), "pa": item.get("page_authority"), "spam": item.get("spam_score"), "ref_domains": item.get("root_domains_to_root_domain"),
                          "ref_domains_page": item.get("root_domains_to_page")}
    return out


def check_many(sources: list[str], target: str) -> tuple[list[dict[str, Any]], str | None]:
    """Check up to 25 pages (five at a time) and add Moz's numbers when configured. Returns (rows, note about the metrics)."""
    tgt = target_of(target)
    urls = list(dict.fromkeys(s.strip() for s in sources if s and s.strip()))[:MAX_SOURCES]
    if not urls:
        raise CheckError("Add at least one page address to check.")
    with ThreadPoolExecutor(max_workers=5) as pool:
        rows = list(pool.map(lambda u: check_one(u, tgt), urls))
    if google_configured():
        with ThreadPoolExecutor(max_workers=5) as pool:
            for r, g in zip(rows, pool.map(lambda r: google_presence(r["final_url"] or r["source_url"]) if r["state"] != "page_error" else None, rows)):
                r["google"] = g
    note = None
    if moz_configured():
        try:
            m = moz_metrics([r["final_url"] or r["source_url"] for r in rows if r["state"] != "page_error"])
            for r in rows:
                got = m.get(r["final_url"] or r["source_url"]) or m.get(r["source_url"])
                r["moz"] = got
        except CheckError as exc:
            note = str(exc)
    return rows, note


def summarise(rows: list[dict[str, Any]]) -> dict[str, int]:
    return {"total": len(rows), "working": sum(1 for r in rows if r["state"] == "working"), "missing": sum(1 for r in rows if r["state"] == "link_missing"), "errors": sum(1 for r in rows if r["state"] == "page_error"), "unconfirmed": sum(1 for r in rows if r["state"] == "unconfirmed"),
            "dofollow": sum(1 for r in rows if r.get("follow") == "dofollow"), "nofollow": sum(1 for r in rows if r.get("follow") in ("nofollow", "sponsored", "ugc")),
            "noindex": sum(1 for r in rows if r.get("page_noindex"))}
