"""Finds a site's pages from its sitemap.xml (and robots.txt's Sitemap: lines and nested sitemap
indexes) so a whole site can be Lighthouse-audited in one request.

Every fetch goes through the SSRF-safe transport (DNS validated and pinned on each hop), since this
server makes the requests itself.
"""
import logging
import re
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree

import httpx

from .url_safety import SSRFSafeTransport, SSRFValidationError, resolve_and_validate

log = logging.getLogger("seo.sitemap")

MAX_SITEMAP_FILES = 10  # sitemap / sitemap-index files followed at most
FETCH_TIMEOUT_SECONDS = 30  # a busy shared server can take 15-20 s to answer
_NS = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}


class SitemapDiscoveryError(Exception):
    """No pages could be found for the site."""


def discover_site_urls(base_url: str, max_pages: int, *, client: httpx.Client | None = None) -> list[str]:
    """Up to max_pages same-host URLs from the site's sitemaps. `client` is for tests only; leave it
    unset so the SSRF-safe transport is always used."""
    return [u for u, _ in discover_site_entries(base_url, max_pages, client=client)]


def discover_site_entries(base_url: str, max_pages: int, *, client: httpx.Client | None = None, child_filter: "re.Pattern[str] | None" = None) -> list[tuple[str, str | None]]:
    """Up to max_pages (url, lastmod) pairs from the site's sitemaps; lastmod is the sitemap's own date for the page, or None."""
    validated = resolve_and_validate(base_url)
    origin = f"{validated.scheme}://{validated.hostname}" + (f":{validated.port}" if validated.port not in (80, 443) else "")
    # the usual places: Rank Math and Yoast answer on /sitemap_index.xml, WordPress itself on /wp-sitemap.xml
    candidates = [urljoin(origin + "/", p) for p in ("sitemap.xml", "sitemap_index.xml", "wp-sitemap.xml", "sitemap-index.xml", "sitemap/sitemap.xml")]

    owns_client = client is None
    if client is None:
        client = httpx.Client(transport=SSRFSafeTransport(), timeout=FETCH_TIMEOUT_SECONDS, follow_redirects=True,
                              headers={"User-Agent": "Mozilla/5.0 (compatible; CodigixSEOAuditBot/1.0; +https://codigixinfotech.com)"})
    discovered: dict[str, str | None] = {}
    try:
        for sm in _sitemaps_from_robots(client, origin):
            if sm not in candidates:
                candidates.append(sm)
        seen: set[str] = set()
        queue = list(candidates)
        while queue and len(seen) < MAX_SITEMAP_FILES and len(discovered) < max_pages:
            sitemap_url = queue.pop(0)
            if sitemap_url in seen:
                continue
            seen.add(sitemap_url)
            try:
                xml = _fetch(client, sitemap_url)
            except (httpx.HTTPError, SSRFValidationError) as exc:
                log.info("Could not fetch sitemap candidate %s: %s", sitemap_url, exc)
                continue
            if xml is None:
                continue
            try:
                root = ElementTree.fromstring(xml)
            except ElementTree.ParseError:
                continue
            tag = root.tag.lower()
            if tag.endswith("sitemapindex"):
                for loc in root.findall("sm:sitemap/sm:loc", _NS) or root.findall(".//{*}sitemap/{*}loc"):
                    if loc.text and (child_filter is None or child_filter.search(loc.text)):  # e.g. only the posts' sitemap of a site that keeps its blog posts apart from its pages
                        queue.append(loc.text.strip())
            elif tag.endswith("urlset"):
                for el in root.findall("sm:url", _NS) or root.findall(".//{*}url"):
                    loc = el.find("sm:loc", _NS) if el.find("sm:loc", _NS) is not None else el.find("{*}loc")
                    mod = el.find("sm:lastmod", _NS) if el.find("sm:lastmod", _NS) is not None else el.find("{*}lastmod")
                    page = ((loc.text if loc is not None else "") or "").strip()
                    if page and _same_host(page, validated.hostname) and page not in discovered:
                        discovered[page] = ((mod.text if mod is not None else "") or "").strip() or None
                        if len(discovered) >= max_pages:
                            break
    finally:
        if owns_client:
            client.close()

    if not discovered:
        raise SitemapDiscoveryError(f"No sitemap could be found or parsed for {origin} (tried /sitemap.xml and robots.txt's "
                                    "Sitemap: directive). Submit individual page URLs instead, or add a sitemap.xml to the site.")
    return list(discovered.items())[:max_pages]


def _sitemaps_from_robots(client: httpx.Client, origin: str) -> list[str]:
    try:
        body = _fetch(client, urljoin(origin + "/", "robots.txt"))
    except (httpx.HTTPError, SSRFValidationError):
        return []
    if body is None:
        return []
    return [line.split(":", 1)[1].strip() for line in body.decode("utf-8", errors="replace").splitlines() if line.lower().startswith("sitemap:")]


def _fetch(client: httpx.Client, url: str) -> bytes | None:
    """A sitemap, tried up to 3 times when the site is overloaded (a shared server answers 429, 503 or 508 "resource limit" when it is busy, or is slow to answer): a short pause and again."""
    import time
    for n in range(3):
        try:
            r = client.get(url)
        except (httpx.TimeoutException, httpx.NetworkError):
            if n == 2:
                raise
            time.sleep(3 * (n + 1))
            continue
        if r.status_code in (429, 500, 502, 503, 504, 508) and n < 2:
            time.sleep(3 * (n + 1))
            continue
        return r.content if r.status_code == 200 else None
    return None


def _same_host(url: str, hostname: str) -> bool:
    try:
        host = urlsplit(url).hostname
    except ValueError:
        return False
    def bare(h: str) -> str:
        h = h.lower()
        return h[4:] if h.startswith("www.") else h  # www.example.com and example.com are the same site
    return host is not None and bare(host) == bare(hostname)
