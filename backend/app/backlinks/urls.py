"""URL and domain normalization (PRD 9.3).

Scheme and host are lower-cased, IDNA-encoded, default ports and fragments dropped, dot segments resolved.
Query strings are kept (only tracking parameters are removed) so distinct URLs are never merged blindly.
"""
import functools
import hashlib
import posixpath
import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

TRACKING_PARAMS = frozenset({"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid", "msclkid", "mc_cid", "mc_eid"})
# Fallback only (used if tldextract is unavailable): common multi-part public suffixes.
_MULTI_SUFFIX = frozenset({
    "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "co.in", "net.in", "org.in", "gov.in", "ac.in", "firm.in", "gen.in", "ind.in", "res.in",
    "com.au", "net.au", "org.au", "edu.au", "gov.au", "co.nz", "org.nz", "co.za", "com.br", "com.mx", "com.ar", "com.tr", "com.sg", "com.my", "com.hk",
    "com.cn", "net.cn", "org.cn", "co.jp", "or.jp", "ne.jp", "co.kr", "com.pk", "com.bd", "com.ng", "co.ke", "com.eg", "com.sa", "com.ph", "com.vn",
    "co.id", "co.th", "co.il", "com.tw", "com.ua",
})
_IP = re.compile(r"^\d{1,3}(\.\d{1,3}){3}$")


def normalize_host(host: str) -> str:
    host = (host or "").strip().strip(".").lower()
    if not host:
        return ""
    try:
        return host.encode("idna").decode("ascii")
    except UnicodeError:
        return host


try:  # the full Public Suffix List, from the snapshot bundled with tldextract: no network access at run time
    import tldextract

    _PSL = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None)
except Exception:  # pragma: no cover - falls back to the small built-in list below
    _PSL = None


@functools.lru_cache(maxsize=4096)
def registrable_domain(host: str) -> str:
    host = normalize_host(host)
    if not host or _IP.match(host) or ":" in host:
        return host
    if _PSL is not None:
        ext = _PSL(host)
        if ext.suffix and ext.domain:
            return f"{ext.domain}.{ext.suffix}"
        return host
    labels = host.split(".")
    if len(labels) <= 2:
        return host
    if ".".join(labels[-2:]) in _MULTI_SUFFIX:
        return ".".join(labels[-3:])
    return ".".join(labels[-2:])


def host_of(url_or_domain: str) -> str:
    s = (url_or_domain or "").strip()
    if "://" not in s:
        s = "http://" + s
    return normalize_host(urlsplit(s).hostname or "")


def normalize_url(url: str) -> str:
    """Canonical fetch identity. Raises ValueError for non-http(s) or host-less input."""
    s = (url or "").strip()
    if "://" not in s:
        s = "http://" + s
    p = urlsplit(s)
    if p.scheme.lower() not in ("http", "https") or not p.hostname:
        raise ValueError(f"Unsupported URL: {url!r}")
    scheme = p.scheme.lower()
    host = normalize_host(p.hostname)
    port = p.port
    netloc = host if port in (None, 80 if scheme == "http" else 443) else f"{host}:{port}"
    path = p.path or "/"
    trailing = path.endswith("/")
    path = posixpath.normpath(path)
    if path == ".":
        path = "/"
    if trailing and not path.endswith("/"):
        path += "/"
    if not path.startswith("/"):
        path = "/" + path
    query = urlencode([(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True) if k.lower() not in TRACKING_PARAMS])
    return urlunsplit((scheme, netloc, path, query, ""))


def url_hash(url: str) -> bytes:
    return hashlib.sha256(url.encode("utf-8")).digest()


def text_hash(text: str | None) -> bytes | None:
    return hashlib.sha256(text.strip().lower().encode("utf-8")).digest() if text else None


# Pages of a site that list or react to things instead of being a place where someone linked to you: a blog's "likes", "following", tag and archive lists, comment / reblog / notes pages.
# The crawler returns a link for each of them (one anchor each), which made one tumblr blog look like 800 links. They are not counted as backlinks.
NOISE_PATH_PARTS = ("/likes", "/like/", "/following", "/followers", "/follow/", "/tagged/", "/tag/", "/archive", "/comment", "/reblog", "/notes/", "/replies")


# Google's own sharing and posting surfaces: a link from the Business Profile post, a maps share or a short link is the business linking to itself through Google, not a backlink.
GOOGLE_SHARE_HOSTS = frozenset({"share.google", "g.co", "g.page", "goo.gl", "maps.app.goo.gl", "posts.gle", "business.google.com", "plus.google.com", "business.site"})
GOOGLE_OWN_PATHS = ("/maps", "/localservices", "/business", "/local/business", "/search")


def is_google_share(url: str | None) -> bool:
    """True for a Google share / Business Profile post / maps link (share.google/..., g.co/..., maps.app.goo.gl/..., google.com/maps/...)."""
    parts = urlsplit(url or "")
    host = (parts.hostname or "").lower().removeprefix("www.")
    if host in GOOGLE_SHARE_HOSTS or host.endswith(".share.google"):
        return True
    return (host == "google.com" or host.endswith(".google.com")) and (parts.path or "").lower().startswith(GOOGLE_OWN_PATHS)


def is_noise_page(url: str | None) -> bool:
    """True for a page that only lists likes / follows / tags / comments (see NOISE_PATH_PARTS), and for Google's own share and post links."""
    if is_google_share(url):
        return True
    path = (urlsplit(url or "").path or "").lower().rstrip("/") + "/"
    return any(p in path or path.endswith(p.rstrip("/") + "/") for p in NOISE_PATH_PARTS)


# A directory, bookmarking or submission platform is a place the site is listed, not a page that links to it: it counts as a referring domain, never as a backlink.
SUBMISSION_PATHS = ("/submit", "/add-url", "/addurl", "/add-site", "/addsite", "/add-link", "/listurls", "/submission", "/suggest", "/new.php", "/members/", "/add_url", "/free-submission")
SUBMISSION_HOST_WORDS = ("directory", "submission", "bookmark", "addurl", "linklist", "webdir", "freewebsubmit", "listurls")


# Social and publishing platforms: what is posted there (a LinkedIn company page or post, a Medium article, a Quora answer) is a backlink from that page, listed page by page.
CONTENT_PLATFORMS = ("linkedin.com", "medium.com", "facebook.com", "instagram.com", "twitter.com", "x.com", "youtube.com", "pinterest.com", "quora.com", "reddit.com",
                     "slideshare.net", "threads.net", "tiktok.com", "tumblr.com", "substack.com", "wordpress.com", "blogspot.com")


def is_referral_only(url: str | None, category_key: str | None = None) -> bool:
    """True when the linking page is on a known directory / listing site, a bookmarking site or a submission form: a referring domain, not a backlink. Decided from the address only:
    a blog post that mentions a "listing" in its title is still a backlink."""
    from ..competitors import intel  # noqa: PLC0415
    parts = urlsplit(url or "")
    host = (parts.hostname or "").lower().removeprefix("www.")
    path = (parts.path or "").lower()
    if any(host == d or host.endswith(f".{d}") for d in CONTENT_PLATFORMS) and "submit" not in path:
        return False  # a post, article or company page you published there is a real page that links to you
    return intel.is_directory(host) or any(w in host for w in SUBMISSION_HOST_WORDS) or any(p in path for p in SUBMISSION_PATHS) or "submit" in path
