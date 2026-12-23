"""Safety checks for what the SEO autopilot may do without a person: each answers (ok, reason). A change that fails stays waiting for a person, with the reason."""
from __future__ import annotations

import re
from typing import Any

from ..models import Business

STOP = {"the", "and", "for", "with", "near", "best", "in", "on", "of", "a", "an", "to", "me", "my", "your", "our", "you", "is", "are"}


def _words(t: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]{3,}", (t or "").lower()) if w not in STOP}


def business_words(b: Business) -> set[str]:
    out = _words(" ".join([b.name or "", b.primary_category or "", " ".join(s.get("name", "") for s in (b.services or []) if isinstance(s, dict))]))
    brief = getattr(b, "business_brief", None) or {}
    for k in ("offerings", "customer_search_terms"):
        out |= _words(" ".join(str(x) for x in brief.get(k) or []))
    sv = ((b.seo_autopilot or {}).get("services") or {})
    out |= _words(" ".join(r.get("service", "") for r in sv.get("rows") or []))
    return out


def keyword_ok(b: Business, kw: str) -> tuple[bool, str]:
    """A keyword may be tracked automatically only when it is about what the business sells and reads like a search."""
    n = len(kw.split())
    if n < 2 or n > 7:
        return False, "a search of 2 to 7 words is expected"
    if not (_words(kw) & business_words(b)):
        return False, "it shares no word with the business's services, category or customers' searches"
    if re.search(r"\b(unforgettable|amazing|ultimate|perfect|dream|magical)\b", kw, re.I) and n <= 4 and not re.search(r"\b(rent|rental|hire|buy|price|near|in)\b", kw, re.I):
        return False, "it reads like a slogan, not a search"
    return True, ""


def meta_ok(fields: dict[str, Any]) -> tuple[bool, str]:
    """A page title and description may go live automatically only when they are the right length and say what the page is about."""
    t, d = (fields.get("title") or "").strip(), (fields.get("description") or "").strip()
    if t and not 20 <= len(t) <= 65:
        return False, f"the title is {len(t)} characters (20 to 65 is expected)"
    if d and not 70 <= len(d) <= 170:
        return False, f"the description is {len(d)} characters (70 to 170 is expected)"
    kw = fields.get("focus_keyword") or ""
    if kw and t and not (_words(kw) & _words(t)):
        return False, "the title does not contain the page's main keyword"
    if re.search(r"\[[^\]]+\]|lorem ipsum|undefined|null", t + " " + d, re.I):
        return False, "it contains a template placeholder"
    return True, ""


def _host(u: str) -> str:
    from urllib.parse import urlsplit
    return (urlsplit(u or "").hostname or "").lower().removeprefix("www.")


def _walk(o: Any):
    yield o
    if isinstance(o, dict):
        for v in o.values():
            yield from _walk(v)
    elif isinstance(o, list):
        for v in o:
            yield from _walk(v)


def head_ok(url: str, fields: dict[str, Any], live_schema_types: set[str] | None = None, image_ok=None, page_html: str | None = None) -> tuple[bool, str]:
    """The other head values (canonical, share tags, structured data) may go live automatically only when they point at this site, name a real image, and claim nothing we cannot see on the page."""
    site = _host(url)
    for k in ("canonical", "og_url"):
        v = fields.get(k)
        if v and (_host(v) != site or not v.startswith("https://") and url.startswith("https://")):
            return False, f"the {k.replace('_', ' ')} does not point at this page's own site ({v[:80]})"
    if fields.get("canonical") and re.search(r"[?#]", fields["canonical"]):
        return False, "the canonical address has a query or fragment"
    if fields.get("analytics_id") and not re.fullmatch(r"G-[A-Z0-9]{6,}", str(fields["analytics_id"])):
        return False, "the Google Analytics ID is not a measurement ID (G-XXXX)"
    img = fields.get("og_image") or fields.get("twitter_image")
    if img:
        if not re.match(r"https://", img):
            return False, "the share image address is not an https address"
        if image_ok is not None and not image_ok(img):
            return False, "the share image does not load as an image"
    for node in fields.get("jsonld") or []:
        if not isinstance(node, dict) or not node.get("@type") or node.get("@context") not in ("https://schema.org", "http://schema.org"):
            return False, "a structured-data block has no @type or @context"
        if live_schema_types and node["@type"] in live_schema_types:
            return False, f"the page already has {node['@type']} structured data"
        for x in _walk(node):
            if isinstance(x, dict) and any(k in x for k in ("aggregateRating", "review", "ratingValue")):
                return False, "the structured data claims a rating or review that was not read from the page"
            if isinstance(x, dict) and "price" in x and not (page_html and re.sub(r"[^\d.]", "", str(x["price"])) and re.sub(r"[^\d.]", "", str(x["price"])) in re.sub(r"[,\s]", "", page_html)):
                return False, "the structured data claims a price that is not written on the page"
            if isinstance(x, dict):
                for k in ("datePublished", "dateModified"):  # a date is allowed only when the page itself states it
                    if k in x and not (page_html and str(x[k]) in page_html):
                        return False, "the structured data claims a date that is not written on the page"
    return True, ""


def image_loads(src: str) -> bool:
    """A HEAD request: the address answers 200 with an image type."""
    from .net import site_client
    try:
        with site_client(10) as c:
            r = c.head(src, follow_redirects=True)
            if r.status_code in (403, 405):
                r = c.get(src, follow_redirects=True)
        return r.status_code == 200 and (r.headers.get("content-type") or "").lower().startswith("image/")
    except Exception:  # noqa: BLE001
        return False
