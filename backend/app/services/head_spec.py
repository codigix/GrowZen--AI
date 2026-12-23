"""Everything a page's <head> should carry, worked out from the page itself and the business profile, and written only where it is missing or wrong.

Besides the title and description (the meta engine), a page needs: its canonical address, the Open Graph tags (what WhatsApp, Facebook and LinkedIn show), the Twitter card, a share
image and structured data that matches the page. This module reads what the live page has now and returns only the values to add or fix. Everything comes from the page's own
address, text and image and from the business profile: nothing is invented (no prices, ratings, dates or services the business did not give).
"""
from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup

from . import keyword_intel as ki

HEAD_FIELDS = ("canonical", "og_title", "og_description", "og_type", "og_url", "og_site_name", "og_image", "twitter_card", "twitter_title", "twitter_description", "twitter_image", "jsonld", "analytics_id")
LABELS = {"canonical": "Canonical address", "og_title": "Share title (Open Graph)", "og_description": "Share description (Open Graph)", "og_type": "Share type (Open Graph)", "og_url": "Share address (Open Graph)",
          "og_site_name": "Site name (Open Graph)", "og_image": "Share image (Open Graph)", "twitter_card": "Twitter card", "twitter_title": "Twitter title", "twitter_description": "Twitter description",
          "twitter_image": "Twitter image", "jsonld": "Structured data", "analytics_id": "Google Analytics tag"}
IMG_MIN = 300  # a picture smaller than this (px) is an icon, not a share image


def _meta(soup: BeautifulSoup, **attrs) -> str:
    m = soup.find("meta", attrs=attrs)
    return (m.get("content") or "").strip() if m else ""


def read_head(html: str, url: str) -> dict[str, Any]:
    """What the page's head carries now."""
    soup = BeautifulSoup(html or "", "html.parser")
    can = soup.find("link", rel=lambda v: v and "canonical" in (v if isinstance(v, list) else [v]))
    types: list[str] = []
    for s in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(s.string or s.get_text() or "{}")
        except ValueError:
            continue
        for node in (data if isinstance(data, list) else data.get("@graph", [data]) if isinstance(data, dict) else []):
            if isinstance(node, dict):
                t = node.get("@type")
                types += [x for x in (t if isinstance(t, list) else [t]) if isinstance(x, str)]
    imgs = []
    for im in soup.find_all("img"):
        src = im.get("src") or im.get("data-src") or ""
        w = int(re.sub(r"\D", "", str(im.get("width") or "")) or 0)
        if src and not src.startswith("data:") and (w == 0 or w >= IMG_MIN) and not re.search(r"logo|icon|sprite|avatar|favicon", src, re.I):
            imgs.append(urljoin(url, src))
    h1 = soup.find("h1")
    return {"title": (soup.title.string or "").strip() if soup.title and soup.title.string else "", "description": _meta(soup, name=re.compile(r"^description$", re.I)),
            "canonical": (can.get("href") or "").strip() if can else "", "og_title": _meta(soup, property="og:title"), "og_description": _meta(soup, property="og:description"),
            "og_type": _meta(soup, property="og:type"), "og_url": _meta(soup, property="og:url"), "og_site_name": _meta(soup, property="og:site_name"), "og_image": _meta(soup, property="og:image"),
            "twitter_card": _meta(soup, name="twitter:card"), "twitter_title": _meta(soup, name="twitter:title"), "twitter_description": _meta(soup, name="twitter:description"),
            "twitter_image": _meta(soup, name="twitter:image"), "schema_types": sorted(set(types)), "h1": h1.get_text(" ", strip=True) if h1 else "", "images": imgs[:6],
            "robots": _meta(soup, name="robots"), "analytics": analytics_in(html or ""), "lang": (soup.html.get("lang") if soup.html else "") or ""}


def same_page(a: str, b: str) -> bool:
    ka, kb = urlsplit(a or ""), urlsplit(b or "")
    return ka.netloc.lower().removeprefix("www.") == kb.netloc.lower().removeprefix("www.") and (ka.path or "/").rstrip("/") == (kb.path or "/").rstrip("/")


def _address(b: Any) -> dict[str, Any] | None:
    street = (getattr(b, "address", None) or "").strip()
    city = (getattr(b, "city", None) or "").strip()
    if not (street or city):
        return None
    out: dict[str, Any] = {"@type": "PostalAddress"}
    if street:
        out["streetAddress"] = street
    if city:
        out["addressLocality"] = city
    if getattr(b, "country", None):
        out["addressCountry"] = b.country
    return out


def schema_for(url: str, ptype: str, b: Any, title: str, description: str, image: str | None, crumbs: list[tuple[str, str]]) -> list[dict[str, Any]]:
    """Structured data for this kind of page, from facts the business gave. Home: the business itself. Service / category: a Service it offers. Other pages: a breadcrumb trail.
    Never a price, a rating, an opening hour or a date the business did not give."""
    base = {"@context": "https://schema.org"}
    site = f"{urlsplit(url).scheme}://{urlsplit(url).netloc}"
    name = getattr(b, "name", None) or urlsplit(url).netloc
    out: list[dict[str, Any]] = []
    local = bool(getattr(b, "address", None) or getattr(b, "phone", None) or getattr(b, "place_id", None))
    if ptype == "home":
        org: dict[str, Any] = {**base, "@type": "LocalBusiness" if local else "Organization", "@id": site + "/#business", "name": name, "url": site + "/"}
        if image:
            org["image"] = image
        if getattr(b, "phone", None):
            org["telephone"] = b.phone
        addr = _address(b)
        if addr:
            org["address"] = addr
        if getattr(b, "lat", None) is not None and getattr(b, "lng", None) is not None:
            org["geo"] = {"@type": "GeoCoordinates", "latitude": b.lat, "longitude": b.lng}
        out.append(org)
        out.append({**base, "@type": "WebSite", "@id": site + "/#website", "name": name, "url": site + "/"})
    elif ptype in ("service", "product"):
        svc: dict[str, Any] = {**base, "@type": "Service", "name": re.sub(r"\s*[|\-–—]\s*" + re.escape(name.split()[0]) + r".*$", "", title or "", flags=re.I).strip() or (crumbs[-1][0] if crumbs else name),
                               "url": url, "provider": {"@type": "LocalBusiness" if local else "Organization", "name": name, "url": site + "/"}}
        if description:
            svc["description"] = description
        if image:
            svc["image"] = image
        if getattr(b, "city", None):
            svc["areaServed"] = {"@type": "City", "name": b.city}
        out.append(svc)
    if crumbs and ptype != "home":
        out.append({**base, "@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": i, "name": n, "item": u} for i, (n, u) in enumerate([("Home", site + "/"), *crumbs], 1)]})
    return out


def price_on_page(html: str) -> tuple[str, str] | None:
    """(price, currency) only when the page states ONE price: a product:price meta, an itemprop="price", or a single price element with a currency sign. Several different prices mean no answer."""
    soup = BeautifulSoup(html or "", "html.parser")
    amt, cur = _meta(soup, property="product:price:amount"), _meta(soup, property="product:price:currency")
    if amt and cur:
        return amt, cur
    ip = soup.find(attrs={"itemprop": "price"})
    if ip and (ip.get("content") or ip.get_text(strip=True)):
        c = soup.find(attrs={"itemprop": "priceCurrency"})
        num = re.sub(r"[^\d.]", "", (ip.get("content") or ip.get_text(strip=True)).replace(",", ""))
        code = (c.get("content") or c.get_text(strip=True)) if c else ""
        if num and re.fullmatch(r"[A-Z]{3}", code or ""):
            return num, code
    signs = {"₹": "INR", "$": "USD", "€": "EUR", "£": "GBP"}
    found: set[tuple[str, str]] = set()
    for el in soup.find_all(class_=re.compile(r"\bprice\b", re.I))[:12]:
        m = re.fullmatch(r"\s*([₹$€£])\s?([\d,]+(?:\.\d{1,2})?)\s*", el.get_text(" ", strip=True))
        if m:
            found.add((m.group(2).replace(",", ""), signs[m.group(1)]))
    return next(iter(found)) if len(found) == 1 else None


def product_schema(url: str, html: str, image: str | None, description: str) -> dict[str, Any] | None:
    """A Product with its price, only when the page itself states exactly one price (no rating, no stock claim)."""
    price = price_on_page(html)
    soup = BeautifulSoup(html or "", "html.parser")
    h1 = soup.find("h1")
    if not price or not h1 or not h1.get_text(strip=True):
        return None
    node: dict[str, Any] = {"@context": "https://schema.org", "@type": "Product", "name": h1.get_text(" ", strip=True)[:150], "url": url,
                            "offers": {"@type": "Offer", "price": price[0], "priceCurrency": price[1], "url": url}}
    if image:
        node["image"] = image
    if description:
        node["description"] = description
    return node


def snippet(fields: dict[str, Any], title: str = "", description: str = "") -> str:
    """The head tags as text a person can paste into the page's <head>: for a site the software cannot edit."""
    blank = "<html><head></head></html>"
    out = edit_head_html(blank, {**{k: v for k, v in fields.items() if k in HEAD_FIELDS}})
    inner = out.split("<head>", 1)[1].rsplit("</head>", 1)[0].strip()
    top = []
    if title:
        top.append(f"<title>{_esc(title)}</title>")
    if description:
        top.append(f'<meta name="description" content="{_esc(description)}">')
    return "\n".join([*top, inner]).strip()


def faq_nodes(html: str) -> list[dict[str, str]]:
    """Question and answer pairs that are really written on the page: <details><summary>Q</summary>A</details>, or a heading that ends with "?" followed by its paragraph. Needs at least 2."""
    soup = BeautifulSoup(html or "", "html.parser")
    pairs: list[tuple[str, str]] = []
    for d in soup.find_all("details"):
        q = d.find("summary")
        if q:
            a = " ".join(d.get_text(" ", strip=True).split())[len(q.get_text(" ", strip=True)):].strip()
            if a:
                pairs.append((q.get_text(" ", strip=True), a))
    if len(pairs) < 2:
        pairs = []
        for h in soup.find_all(["h2", "h3", "h4"]):
            q = h.get_text(" ", strip=True)
            nxt = h.find_next_sibling()
            if q.endswith("?") and nxt is not None and nxt.name in ("p", "div", "ul", "ol"):
                a = " ".join(nxt.get_text(" ", strip=True).split())
                if len(a) >= 20:
                    pairs.append((q, a))
    seen, out = set(), []
    for q, a in pairs:
        if q.lower() not in seen and 5 <= len(q) <= 200:
            seen.add(q.lower())
            out.append({"q": q, "a": a[:600]})
    return out[:10] if len(out) >= 2 else []


def faq_schema(html: str) -> dict[str, Any] | None:
    pairs = faq_nodes(html)
    if not pairs:
        return None
    return {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": x["q"], "acceptedAnswer": {"@type": "Answer", "text": x["a"]}} for x in pairs]}


def article_schema(url: str, html: str, b: Any, image: str | None) -> dict[str, Any] | None:
    """An Article for a blog post, from what the post itself says: its H1, the publish and modified time in its tags, its author tag. Nothing the page does not state."""
    soup = BeautifulSoup(html or "", "html.parser")
    h1 = soup.find("h1")
    if not h1 or not h1.get_text(strip=True):
        return None
    t = soup.find("time", attrs={"datetime": True})
    published = _meta(soup, property="article:published_time") or (t.get("datetime").strip() if t else "")
    node: dict[str, Any] = {"@context": "https://schema.org", "@type": "Article", "headline": h1.get_text(" ", strip=True)[:110], "mainEntityOfPage": url}
    if published:
        node["datePublished"] = published
    if _meta(soup, property="article:modified_time"):
        node["dateModified"] = _meta(soup, property="article:modified_time")
    author = _meta(soup, name="author")
    if author:
        node["author"] = {"@type": "Person", "name": author}
    if image:
        node["image"] = image
    if getattr(b, "name", None):
        node["publisher"] = {"@type": "Organization", "name": b.name}
    return node


_ANALYTICS = (("Google Analytics 4", r"googletagmanager\.com/gtag/js\?id=(G-[A-Z0-9]+)"), ("Google Tag Manager", r"googletagmanager\.com/gtm\.js\?id=(GTM-[A-Z0-9]+)|\bGTM-[A-Z0-9]{4,}\b"),
              ("Universal Analytics (stopped by Google in 2023)", r"\b(UA-\d{4,}-\d+)\b"), ("Google tag", r"\bgtag\(\s*['\"]config['\"]\s*,\s*['\"](G-[A-Z0-9]+|AW-\d+)"))


def analytics_in(html: str) -> list[str]:
    """Which Google measurement tags the page loads (read only: nothing is installed, because that needs the measurement ID of a data stream)."""
    return [name for name, pat in _ANALYTICS if re.search(pat, html or "")]


def crumbs_of(url: str, title: str) -> list[tuple[str, str]]:
    """The trail from the home page: each path segment, named from its words (the last one from the page's own title)."""
    parts = [p for p in (urlsplit(url).path or "/").strip("/").split("/") if p]
    site = f"{urlsplit(url).scheme}://{urlsplit(url).netloc}"
    out = []
    for i, p in enumerate(parts, 1):
        label = re.sub(r"\s*[|\-–—]\s*[^|\-–—]*$", "", title).strip() if i == len(parts) and title else p.replace("-", " ").title()
        out.append((label or p.replace("-", " ").title(), f"{site}/" + "/".join(parts[:i]) + "/"))
    return out


def build(url: str, live_html: str, b: Any, title: str, description: str, site_image: str | None = None, analytics_id: str | None = None) -> dict[str, Any]:
    """The head values to put on this page: only what is missing or wrong. Returns {} when the page is already complete."""
    live = read_head(live_html, url)
    ptype = ki.page_type({"url": url, "schema_types": live["schema_types"]})
    site = f"{urlsplit(url).scheme}://{urlsplit(url).netloc}"
    canonical = url if url.endswith("/") or "." in (urlsplit(url).path.rsplit("/", 1)[-1]) else url + "/"
    want_title = (title or live["title"]).strip()
    want_desc = (description or live["description"]).strip()
    image = live["og_image"] or (live["images"][0] if live["images"] else None) or site_image
    out: dict[str, Any] = {}
    if not live["canonical"] or not same_page(live["canonical"], url):
        out["canonical"] = canonical  # missing, or pointing at another page
    if not live["og_title"]:
        out["og_title"] = want_title
    if not live["og_description"] and want_desc:
        out["og_description"] = want_desc
    if not live["og_type"]:
        out["og_type"] = "article" if ptype == "blog" else "website"
    if not live["og_url"]:
        out["og_url"] = canonical
    if not live["og_site_name"] and getattr(b, "name", None):
        out["og_site_name"] = b.name
    if not live["og_image"] and image:
        out["og_image"] = image
    if not live["twitter_card"]:
        out["twitter_card"] = "summary_large_image" if (live["og_image"] or image) else "summary"
    if not live["twitter_title"]:
        out["twitter_title"] = want_title
    if not live["twitter_description"] and want_desc:
        out["twitter_description"] = want_desc
    if not live["twitter_image"] and (live["og_image"] or image):
        out["twitter_image"] = live["og_image"] or image
    wanted = schema_for(url, ptype, b, want_title, want_desc, image, crumbs_of(url, want_title))
    if ptype == "blog" and (urlsplit(url).path or "/").strip("/").count("/") >= 1:
        art = article_schema(url, live_html, b, image)
        if art:
            wanted.append(art)
    if ptype == "product":
        prod = product_schema(url, live_html, image, want_desc)
        if prod:
            wanted.append(prod)
    faq = faq_schema(live_html)
    if faq:
        wanted.append(faq)
    missing = [n for n in wanted if n.get("@type") not in live["schema_types"]]
    if missing:
        out["jsonld"] = missing  # only the types the page does not already carry
    if analytics_id and re.fullmatch(r"G-[A-Z0-9]{6,}", analytics_id) and not analytics_in(live_html):
        out["analytics_id"] = analytics_id  # the page loads no Google tag at all
    return out


# --------------------------------------------------------------------------------------------------------------------------------------------- writing
def _esc(v: str) -> str:
    return str(v).replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;")


def edit_head_html(html: str, fields: dict[str, Any]) -> str:
    """The page's HTML with the head values set: an existing tag is replaced, a missing one is added before </head>. JSON-LD blocks the site already has are left alone;
    ours carry data-growzen="schema" so a later run replaces them instead of adding a second copy."""
    out = html
    add: list[str] = []

    def meta(attr: str, key: str, val: str) -> None:
        tag = f'<meta {attr}="{key}" content="{_esc(val)}">'
        pat = re.compile(r"<meta\s+[^>]*" + attr + r"=[\"']" + re.escape(key) + r"[\"'][^>]*>", re.I)
        nonlocal out
        if pat.search(out):
            out = pat.sub(lambda _m: tag, out, count=1)
        else:
            add.append(tag)
    if fields.get("canonical"):
        tag = f'<link rel="canonical" href="{_esc(fields["canonical"])}">'
        pat = re.compile(r"<link\s+[^>]*rel=[\"']canonical[\"'][^>]*>", re.I)
        if pat.search(out):
            out = pat.sub(lambda _m: tag, out, count=1)
        else:
            add.append(tag)
    for k, key in (("og_title", "og:title"), ("og_description", "og:description"), ("og_type", "og:type"), ("og_url", "og:url"), ("og_site_name", "og:site_name"), ("og_image", "og:image")):
        if fields.get(k):
            meta("property", key, fields[k])
    for k, key in (("twitter_card", "twitter:card"), ("twitter_title", "twitter:title"), ("twitter_description", "twitter:description"), ("twitter_image", "twitter:image")):
        if fields.get(k):
            meta("name", key, fields[k])
    if fields.get("jsonld"):
        out = re.sub(r"<script[^>]*data-growzen=[\"']schema[\"'][^>]*>[\s\S]*?</script>\s*", "", out, flags=re.I)  # our earlier block is replaced, not duplicated
        for node in fields["jsonld"]:
            add.append('<script type="application/ld+json" data-growzen="schema">' + json.dumps(node, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + "</script>")
    if fields.get("analytics_id") and "googletagmanager.com/gtag/js" not in out:
        gid = fields["analytics_id"]
        add.append(f'<script async src="https://www.googletagmanager.com/gtag/js?id={gid}" data-growzen="analytics"></script>\n<script data-growzen="analytics">window.dataLayer=window.dataLayer||[];function gtag(){{dataLayer.push(arguments);}}gtag("js",new Date());gtag("config","{gid}");</script>')
    if add:
        block = "\n".join(add) + "\n"
        out = re.sub(r"</head>", lambda _m: block + "</head>", out, count=1, flags=re.I) if re.search(r"</head>", out, re.I) else out
    return out


SEO_PROPS = {"canonical": ("canonical", "canonicalUrl"), "og_title": ("ogTitle",), "og_description": ("ogDescription",), "og_image": ("ogImage", "image"), "og_type": ("ogType", "type"),
             "twitter_title": ("twitterTitle",), "twitter_description": ("twitterDescription",), "twitter_image": ("twitterImage",), "jsonld": ("schema", "jsonLd", "structuredData")}


def supported_props(seo_src: str) -> dict[str, str]:
    """Which of the head values the site's SEO component can take, and under which property name (read from the component's own code)."""
    out = {}
    for field, names in SEO_PROPS.items():
        for n in names:
            if re.search(r"\b" + n + r"\b", seo_src or ""):
                out[field] = n
                break
    return out


PAGE_ONLY = ("canonical", "og_url")  # values that belong to one address: never written into a file that every route shares


def is_shell(html: str) -> bool:
    """True for the empty page a single-page app serves for every route: its body holds an empty mount point and the content is drawn in the browser."""
    import re
    return bool(re.search(r"<div\s+id=[\"'](root|app|__next)[\"']\s*>\s*</div>", html or "", re.I))
