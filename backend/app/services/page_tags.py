"""Every SEO tag of one page, read from its live HTML, and the <head> code that should be on it.

`inspect(url)` reports what the page has now, grouped like an SEO tag checklist: basic meta, Open Graph, Twitter/X, robots, hreflang, link attributes, images,
video and article data. `build_head(...)` writes the code to paste into the page's <head> from the user's own plan and the business's real details. A value we do not
have (an image, a publish date) is never invented: it is listed in `needs` and left as a clearly marked blank.
"""
from __future__ import annotations

import json
import re
from html import escape
from typing import Any
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup

UA = {"User-Agent": "Mozilla/5.0 (compatible; PageSEO)"}
OG = ["og:title", "og:description", "og:image", "og:image:alt", "og:image:width", "og:image:height", "og:url", "og:type", "og:site_name", "og:locale", "og:locale:alternate", "og:video", "og:video:url",
      "og:video:secure_url", "og:video:type", "og:audio", "og:audio:type", "og:determiner", "og:updated_time", "article:published_time", "article:modified_time", "article:author", "article:section", "article:tag"]
TW = ["twitter:card", "twitter:title", "twitter:description", "twitter:image", "twitter:image:alt", "twitter:site", "twitter:site:id", "twitter:creator", "twitter:creator:id", "twitter:domain", "twitter:url",
      "twitter:label1", "twitter:data1", "twitter:label2", "twitter:data2", "twitter:player", "twitter:player:width", "twitter:player:height", "twitter:player:stream", "twitter:app:name:iphone",
      "twitter:app:id:iphone", "twitter:app:name:ipad", "twitter:app:id:ipad", "twitter:app:name:googleplay", "twitter:app:id:googleplay"]
DIRECTIVES = ["index", "noindex", "follow", "nofollow", "noarchive", "nosnippet", "max-snippet", "max-image-preview", "max-video-preview", "notranslate", "noimageindex", "unavailable_after", "indexifembedded", "all", "none"]
LINK_RELS = ["canonical", "alternate", "prev", "next", "preconnect", "dns-prefetch", "preload", "prefetch", "modulepreload", "icon", "apple-touch-icon", "manifest"]
ANCHOR_RELS = ["nofollow", "sponsored", "ugc", "noopener", "noreferrer", "external"]
IMG_ATTRS = ["alt", "title", "src", "srcset", "sizes", "loading", "decoding", "fetchpriority", "width", "height", "longdesc"]
ARTICLE_LD = ["headline", "image", "datePublished", "dateModified", "author", "publisher", "wordCount"]
VIDEO_LD = ["name", "description", "thumbnailUrl", "duration", "uploadDate", "contentUrl", "embedUrl", "isFamilyFriendly", "expires", "interactionStatistic", "keywords"]


def fetch(url: str) -> tuple[str, httpx.Response]:
    r = httpx.get(url, timeout=15, follow_redirects=True, headers=UA)
    return r.text, r


def _meta(soup: BeautifulSoup, key: str, attr: str = "name") -> list[str]:
    return [(m.get("content") or "").strip() for m in soup.find_all("meta", attrs={attr: re.compile(f"^{re.escape(key)}$", re.I)})]


def _ld(soup: BeautifulSoup) -> list[dict]:
    out: list[dict] = []
    for s in soup.find_all("script", type=re.compile("ld\\+json", re.I)):
        try:
            data = json.loads(s.string or s.get_text() or "")
        except ValueError:
            continue
        for d in (data if isinstance(data, list) else data.get("@graph", [data]) if isinstance(data, dict) else []):
            if isinstance(d, dict):
                out.append(d)
    return out


def _types(d: dict) -> list[str]:
    t = d.get("@type")
    return [x for x in (t if isinstance(t, list) else [t]) if isinstance(x, str)]


def _item(key: str, values: list[str] | str | None, note: str = "") -> dict:
    vals = [v for v in ([values] if isinstance(values, str) else values or []) if v is not None and v != ""]
    return {"key": key, "present": bool(vals), "value": " | ".join(str(v) for v in vals)[:400], "note": note}


def inspect(url: str) -> dict[str, Any]:
    html, r = fetch(url)
    soup = BeautifulSoup(html, "html.parser")
    head_tags = len(soup.find_all("meta")) + len(soup.find_all("link"))
    groups: list[dict] = []

    title = soup.title.get_text(strip=True) if soup.title else ""
    charset = soup.find("meta", charset=True)
    canon = [l.get("href") for l in soup.find_all("link", rel=lambda v: v and "canonical" in (v if isinstance(v, list) else [v]))]
    html_tag = soup.find("html")
    basic = [_item("<title>", title), _item("meta description", _meta(soup, "description")), _item("meta robots", _meta(soup, "robots")), _item("meta googlebot", _meta(soup, "googlebot")), _item("meta bingbot", _meta(soup, "bingbot")),
             _item("meta charset", charset.get("charset") if charset else ""), _item("meta viewport", _meta(soup, "viewport")), _item("meta keywords", _meta(soup, "keywords")), _item("meta author", _meta(soup, "author")), _item("meta referrer", _meta(soup, "referrer")),
             _item("meta theme-color", _meta(soup, "theme-color")), _item('html lang=""', (html_tag.get("lang") if html_tag else "") or ""), _item("link canonical", canon)]
    groups.append({"id": "basic", "title": "Basic SEO meta tags", "items": basic})

    groups.append({"id": "og", "title": "Open Graph (Facebook, WhatsApp, LinkedIn)", "items": [_item(k, _meta(soup, k, "property") or _meta(soup, k)) for k in OG]})
    groups.append({"id": "twitter", "title": "Twitter / X cards", "items": [_item(k, _meta(soup, k) or _meta(soup, k, "property")) for k in TW]})

    content = ",".join(_meta(soup, "robots") + _meta(soup, "googlebot") + _meta(soup, "bingbot")).lower()
    xrobots = (r.headers.get("x-robots-tag") or "").lower()
    tokens = {t.split(":")[0].strip() for t in re.split(r"[,\s]+", f"{content},{xrobots}") if t}
    groups.append({"id": "robots", "title": "Robots and indexing directives", "items": [_item(d, "set" if d in tokens or any(t.startswith(d) for t in tokens) else "", "in the meta robots tag or the X-Robots-Tag header") for d in DIRECTIVES]})

    hl = [f"{l.get('hreflang')} → {l.get('href')}" for l in soup.find_all("link", rel=lambda v: v and "alternate" in (v if isinstance(v, list) else [v]), hreflang=True)]
    groups.append({"id": "hreflang", "title": "International SEO (hreflang)", "items": [_item("hreflang links", hl, "one link for each language or country version, plus x-default")]})

    rels: dict[str, int] = {}
    for l in soup.find_all("link", rel=True):
        for x in (l["rel"] if isinstance(l["rel"], list) else [l["rel"]]):
            rels[x.lower()] = rels.get(x.lower(), 0) + 1
    arel: dict[str, int] = {}
    ext = 0
    for a in soup.find_all("a", href=True):
        for x in (a.get("rel") or []):
            arel[x.lower()] = arel.get(x.lower(), 0) + 1
        if a["href"].startswith("http") and urljoin(url, a["href"]).split("/")[2].removeprefix("www.") != url.split("/")[2].removeprefix("www."):
            ext += 1
    items = [_item(f'<link rel="{x}">', [f"{rels[x]} found"] if x in rels else "") for x in LINK_RELS]
    items += [_item(f'<a rel="{x}">', [f"{arel[x]} links"] if x in arel else ([f"{ext} external links"] if x == "external" and ext else "")) for x in ANCHOR_RELS]
    groups.append({"id": "links", "title": "Technical link attributes", "items": items})

    imgs = soup.find_all("img")
    n = len(imgs)
    iitems = [_item("images on the page", str(n) if n else "")]
    for a in IMG_ATTRS:
        have = sum(1 for i in imgs if (i.get(a) or "").strip())
        it = _item(f"img {a}", f"{have} of {n} images" if have else "", "" if have == n else (f"{n - have} images without it" if n else ""))
        it["partial"] = bool(have and have < n)
        it["offenders"] = [urljoin(url, i.get("src") or "")[:140] for i in imgs if not (i.get(a) or "").strip()][:5] if n and have < n else []
        iitems.append(it)
    groups.append({"id": "images", "title": "Image SEO attributes", "items": iitems})

    lds = _ld(soup)
    videos = [d for d in lds if "VideoObject" in _types(d)]
    vtags = len(soup.find_all("video")) + len([i for i in soup.find_all("iframe") if re.search(r"youtube|vimeo", i.get("src") or "")])
    vitems = [_item("video elements / embeds", str(vtags) if vtags else ""), _item("VideoObject schema", f"{len(videos)} found" if videos else "")]
    for k in VIDEO_LD:
        vitems.append(_item(f"video:{k}", [str(v.get(k))[:120] for v in videos if v.get(k) not in (None, "", [])][:1]))
    groups.append({"id": "video", "title": "Video SEO metadata", "items": vitems})

    arts = [d for d in lds if {"Article", "BlogPosting", "NewsArticle"} & set(_types(d))]
    aitems = [_item("Article / BlogPosting schema", f"{len(arts)} found" if arts else "")]
    for k in ARTICLE_LD:
        aitems.append(_item(k, [json.dumps(a.get(k))[:120] if isinstance(a.get(k), (dict, list)) else str(a.get(k)) for a in arts if a.get(k) not in (None, "", [])][:1]))
    groups.append({"id": "article", "title": "Article / blog SEO metadata", "items": aitems})

    social: dict[str, str] = {}
    for a in soup.find_all("a", href=True):
        h = a["href"]
        for name, pat in (("twitter", r"(?:twitter|x)\.com/(?!share|intent|home)([A-Za-z0-9_]{1,15})/?$"), ("facebook", r"facebook\.com/(?!sharer|share)[^?#]+"), ("instagram", r"instagram\.com/[^?#]+"),
                          ("linkedin", r"linkedin\.com/(?:company|in)/[^?#]+"), ("youtube", r"youtube\.com/(?:@|channel/|c/|user/)[^?#]+")):
            m = re.search(pat, h)
            if m and name not in social:
                social[name] = (h.split("?")[0].rstrip("/") if name != "twitter" else "@" + m.group(1)) if h.startswith("http") else h
    pics: list[str] = []
    for i in soup.find_all("img"):
        src = (i.get("src") or (i.get("srcset") or "").split(" ")[0] or "").strip()
        if src and not src.startswith("data:") and not re.search(r"\.(svg|ico|gif)(\?|$)|logo|icon|avatar|sprite|pixel", src, re.I):
            u = urljoin(url, src)
            if u not in pics:
                pics.append(u)
    return {"url": url, "context": {"images": pics[:8], "social": social}, "status": r.status_code, "final_url": str(r.url), "empty_shell": head_tags < 6 and len(soup.get_text(" ", strip=True).split()) < 40,
            "schema_types": sorted({t for d in lds for t in _types(d)}), "groups": groups,
            "present": sum(1 for g in groups for i in g["items"] if i["present"]), "total": sum(len(g["items"]) for g in groups)}


def _q(s: Any) -> str:
    return escape(str(s or ""), quote=True)


def build_head(b: Any, page: dict, plan: dict | None, now: dict, ctx: dict | None = None) -> dict[str, Any]:
    """The code for the page's <head>. `page` is the crawl facts (url, title, description, h1, words...), `plan` the saved or fresh plan, `now` the live read from inspect()."""
    url = page["url"]
    by = {i["key"]: i["value"] for g in now["groups"] for i in g["items"] if i["present"]}
    title = (plan or {}).get("title") or page.get("title") or ""
    desc = (plan or {}).get("description") or page.get("description") or ""
    h1 = (plan or {}).get("h1") or page.get("h1") or title
    needs: list[str] = []
    path = "/" + url.split("//", 1)[-1].split("/", 1)[-1].strip("/") if url.count("/") > 2 else "/"
    is_post = path != "/" and (bool(re.match(r"^/(blogs?|news|articles?|posts?)/.+", path, re.I)) or bool({"BlogPosting", "Article", "NewsArticle"} & set(now.get("schema_types") or [])))
    country = (b.country or "IN").upper()
    lang = (by.get('html lang=""') or "en").split("-")[0]
    locale = f"{lang}_{country}"
    site = b.name or ""
    ctx = ctx or {}
    social = {**(now.get("context") or {}).get("social", {}), **{k: v for k, v in ((b.social_accounts or {}).items()) if k in ("facebook", "instagram") and v and k not in ((now.get("context") or {}).get("social", {}))}}
    image, dims, made = ctx.get("image") or "", ctx.get("image_dims"), False
    if not image:  # nothing on the site or the Google profile is usable: a share image is made by the software; the user uploads it to this address
        image, dims, made = f"{urljoin(url, '/')}images/share-{(path.strip('/').replace('/', '-') or 'home')}.jpg", (1200, 630), True
        needs.append(f"Download the share image made for this page (button below), upload it to {image} on your website, and keep this address")
    elif dims and (dims[0] < 600 or dims[1] < 315):
        needs.append(f"The image {image} is small ({dims[0]}×{dims[1]}): social sites want at least 1200×630. Use the share image made for this page instead")
    if not title:
        needs.append("A title: write the SEO plan for this page first")
    if not desc:
        needs.append("A meta description: write the SEO plan for this page first")
    kws = [k for k in dict.fromkeys(str((x or {}).get("keyword") or x or "").lower() for x in [(plan or {}).get("primary"), *((plan or {}).get("secondary") or [])]) if k][:10]
    if not kws:
        needs.append("Meta keywords and the plan's keywords: write the SEO plan for this page first")
    L = ["<!-- Basic SEO -->", f"<title>{_q(title)}</title>", f'<meta name="description" content="{_q(desc)}">',
         *([f'<meta name="keywords" content="{_q(", ".join(kws))}">'] if kws else []),
         '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">', '<meta charset="utf-8">',
         '<meta name="viewport" content="width=device-width, initial-scale=1">', f'<link rel="canonical" href="{_q(url)}">']
    L += [f'<link rel="alternate" hreflang="{lang}-{country}" href="{_q(url)}">', f'<link rel="alternate" hreflang="x-default" href="{_q(url)}">']
    if by.get("meta theme-color"):
        L.append(f'<meta name="theme-color" content="{_q(by["meta theme-color"])}">')
    L += ["", "<!-- Open Graph -->", f'<meta property="og:title" content="{_q(title)}">', f'<meta property="og:description" content="{_q(desc)}">',
          f'<meta property="og:url" content="{_q(url)}">', f'<meta property="og:type" content="{"article" if is_post else "website"}">']
    if site:
        L.append(f'<meta property="og:site_name" content="{_q(site)}">')
    L.append(f'<meta property="og:locale" content="{_q(locale)}">')
    if image:
        L += [f'<meta property="og:image" content="{_q(image)}">', f'<meta property="og:image:alt" content="{_q(h1)}">']
        if dims:
            L += [f'<meta property="og:image:width" content="{dims[0]}">', f'<meta property="og:image:height" content="{dims[1]}">']
    L += ["", "<!-- Twitter / X -->", f'<meta name="twitter:card" content="{"summary_large_image" if image else "summary"}">', f'<meta name="twitter:title" content="{_q(title)}">', f'<meta name="twitter:description" content="{_q(desc)}">']
    if image:
        L += [f'<meta name="twitter:image" content="{_q(image)}">', f'<meta name="twitter:image:alt" content="{_q(h1)}">']
    handle = by.get("twitter:site") or social.get("twitter")
    if handle:
        L.append(f'<meta name="twitter:site" content="{_q(handle)}">')
    if is_post:
        pub = by.get("article:published_time") or by.get("datePublished") or ctx.get("published") or ""
        mod = by.get("article:modified_time") or by.get("dateModified") or ctx.get("modified") or pub
        L += ["", "<!-- Article -->"]
        if pub:
            L += [f'<meta property="article:published_time" content="{_q(pub)}">', f'<meta property="article:modified_time" content="{_q(mod)}">']
        author = by.get("meta author") or by.get("article:author") or b.contact_name or site
        if author:
            L.append(f'<meta name="author" content="{_q(author)}">')
    ld: dict[str, Any] = {}
    if is_post:
        ld = {"@context": "https://schema.org", "@type": "BlogPosting", "headline": h1[:110], "description": desc, "mainEntityOfPage": url, "publisher": {"@type": "Organization", "name": site}}
        if image:
            ld["image"] = image
        if author:
            ld["author"] = {"@type": "Person" if b.contact_name and author == b.contact_name else "Organization", "name": author}
        if pub:
            ld["datePublished"], ld["dateModified"] = pub, mod
        if page.get("words"):
            ld["wordCount"] = page["words"]
    elif path == "/":
        ld = {"@context": "https://schema.org", "@type": "LocalBusiness" if (b.address or b.city) else "Organization", "name": site, "url": url}
        if desc:
            ld["description"] = desc
        if b.phone:
            ld["telephone"] = b.phone
        if image:
            ld["image"] = image
        if b.address or b.city:
            ld["address"] = {"@type": "PostalAddress", **({"streetAddress": b.address} if b.address else {}), **({"addressLocality": b.city} if b.city else {}), "addressCountry": country}
        if social:
            ld["sameAs"] = [v for k, v in social.items() if k != "twitter" and str(v).startswith("http")] + ([f"https://x.com/{social['twitter'].lstrip('@')}"] if social.get("twitter") else [])
        if b.lat is not None and b.lng is not None:
            ld["geo"] = {"@type": "GeoCoordinates", "latitude": b.lat, "longitude": b.lng}
    else:
        ld = {"@context": "https://schema.org", "@type": "WebPage", "name": title, "description": desc, "url": url, "isPartOf": {"@type": "WebSite", "name": site, "url": urljoin(url, "/")}}
    if ld:
        L += ["", "<!-- Structured data -->", '<script type="application/ld+json">', json.dumps(ld, indent=2, ensure_ascii=False), "</script>"]
    return {"html": "\n".join(L), "h1": h1, "needs": needs, "type": "article" if is_post else "page", "lang": lang, "image": image, "image_made": made, "image_from": ctx.get("image_from")}


def measure(url: str) -> tuple[int, int] | None:
    """(width, height) of an image on the web, or None when it cannot be read."""
    try:
        from io import BytesIO  # noqa: PLC0415
        from PIL import Image  # noqa: PLC0415
        r = httpx.get(url, timeout=12, follow_redirects=True, headers=UA)
        if r.status_code != 200 or len(r.content) > 6_000_000:
            return None
        return Image.open(BytesIO(r.content)).size
    except Exception:  # noqa: BLE001
        return None


def share_card(business: str, headline: str, host: str, photo: bytes | None = None) -> bytes:
    """A 1200x630 share image (JPEG) for a page: the page headline and the business name, on the photo when there is one, else on a colour."""
    from io import BytesIO  # noqa: PLC0415
    from PIL import Image, ImageDraw, ImageOps  # noqa: PLC0415
    from . import post_image as pi  # noqa: PLC0415
    w, h = 1200, 630
    top, bottom, text, accent, _soft = pi.STYLES["indigo"]
    g = Image.linear_gradient("L").resize((w, h))
    img = Image.composite(Image.new("RGB", (w, h), bottom), Image.new("RGB", (w, h), top), g)
    if photo:
        try:
            img = ImageOps.fit(Image.open(BytesIO(photo)).convert("RGB"), (w, h))
            img = Image.blend(img, Image.new("RGB", (w, h), (15, 23, 42)), 0.62)
        except Exception:  # noqa: BLE001
            pass
    d = ImageDraw.Draw(img)
    d.rectangle([60, 70, 72, h - 70], fill=accent)
    lines, f = pi._fit_headline(d, pi.clean_text(headline) or business, w - 220, 4)
    y = 100
    for ln in lines:
        d.text((100, y), ln, font=f, fill=text)
        y += int(f.size * 1.2)
    d.text((100, h - 120), pi.clean_text(business), font=pi._font(pi.FONTS_BOLD, 38, pi.clean_text(business)), fill=accent)
    d.text((100, h - 70), host, font=pi._font(pi.FONTS_REG, 28), fill=text)
    out = BytesIO()
    img.save(out, "JPEG", quality=88)
    return out.getvalue()


# ---- what each tag is for, and how much it matters -------------------------------------------------------------------------------------------------------------------------
# priority: must (every page), should (every page that wants good snippets and shares), opt (only when it applies), post (blog posts), video (pages with a video), na (not used by Google or the social sites any more)
_P: dict[str, tuple[str, str]] = {
    "<title>": ("must", "The headline Google shows. Unique per page, 25-60 characters, main keyword first."),
    "meta description": ("must", "The text under the headline. 120-160 characters with a reason to click."),
    "meta keywords": ("should", "Google ignores it, but Bing, Yandex and several SEO tools still read it. List the 5-10 keywords the page targets, comma separated. It does no harm."),
    "meta robots": ("opt", "Not needed: pages are indexed and followed by default. Set it only to change that (noindex for pages that must stay out) or to allow large previews."),
    "meta googlebot": ("opt", "Only to give Google rules that differ from other search engines. Normally leave it out."),
    "meta bingbot": ("opt", "Only to give Bing rules that differ from other search engines. Normally leave it out."),
    "meta charset": ("must", "Tells browsers the text encoding. Put it first in the head, utf-8."),
    "meta viewport": ("must", "Makes the page work on phones. Google indexes the mobile version."),
    "meta author": ("post", "The writer of a post. Useful on blog posts; optional elsewhere."),
    "meta referrer": ("opt", "Privacy control for the referrer sent to other sites. Optional."),
    "meta theme-color": ("opt", "Colours the phone browser bar to match your brand. Optional."),
    'html lang=""': ("must", "The page language. Helps Google and screen readers."),
    "link canonical": ("must", "The one official address of the page. Stops duplicate-URL problems."),
    "og:title": ("should", "The title when the link is shared on Facebook, WhatsApp, LinkedIn."), "og:description": ("should", "The description under a shared link."),
    "og:image": ("should", "The picture on a shared link. 1200x630 works everywhere."), "og:image:alt": ("should", "Describes the share picture for people who cannot see it."),
    "og:image:width": ("should", "Lets the share picture show at once, without waiting."), "og:image:height": ("should", "Lets the share picture show at once, without waiting."),
    "og:url": ("should", "The official address of the page for shares."), "og:type": ("should", "website for pages, article for posts."),
    "og:site_name": ("should", "Your business name shown above a shared link."), "og:locale": ("should", "Language and country, like en_IN."),
    "og:locale:alternate": ("opt", "Only if the page exists in other languages."), "og:determiner": ("opt", "Rarely used."), "og:updated_time": ("opt", "Optional: when the page last changed."),
    "og:video": ("video", "Only for pages that play a video."), "og:video:url": ("video", "Only for pages that play a video."), "og:video:secure_url": ("video", "Only for pages that play a video."), "og:video:type": ("video", "Only for pages that play a video."),
    "og:audio": ("na", "Only for pages that play audio."), "og:audio:type": ("na", "Only for pages that play audio."),
    "article:published_time": ("post", "When the post went live."), "article:modified_time": ("post", "When the post last changed."), "article:author": ("post", "Who wrote the post."),
    "article:section": ("post", "The blog category."), "article:tag": ("post", "The topics of the post."),
    "twitter:card": ("should", "summary_large_image shows a big picture on X."), "twitter:title": ("should", "Title on X. X falls back to og:title, but set it."), "twitter:description": ("should", "Description on X."),
    "twitter:image": ("should", "Picture on X."), "twitter:image:alt": ("opt", "Describes the picture on X."), "twitter:site": ("opt", "Your business account on X. Only if you have one."),
    "twitter:creator": ("opt", "The author's account on X. Only if they have one."), "twitter:domain": ("opt", "Optional."), "twitter:url": ("opt", "Optional."),
}
_NA_TWITTER = ("twitter:site:id", "twitter:creator:id", "twitter:label1", "twitter:data1", "twitter:label2", "twitter:data2", "twitter:player", "twitter:player:width", "twitter:player:height", "twitter:player:stream",
               "twitter:app:name:iphone", "twitter:app:id:iphone", "twitter:app:name:ipad", "twitter:app:id:ipad", "twitter:app:name:googleplay", "twitter:app:id:googleplay")
_IMG: dict[str, tuple[str, str]] = {
    "images on the page": ("opt", "How many images the page has."), "img alt": ("must", "Describe each image. Needed for image search and accessibility."), "img title": ("opt", "Optional tooltip. Alt text matters, the title attribute does not."),
    "img src": ("must", "The image address."), "img srcset": ("should", "Several sizes so phones download a smaller file."), "img sizes": ("opt", "Goes with srcset: how wide the image shows."),
    "img loading": ("should", 'loading="lazy" on images below the fold makes the page faster. Do not lazy-load the first image.'), "img decoding": ("opt", 'decoding="async" is optional.'),
    "img fetchpriority": ("opt", 'fetchpriority="high" on the main top image can improve loading speed.'), "img width": ("should", "Width and height stop the page jumping while it loads."),
    "img height": ("should", "Width and height stop the page jumping while it loads."), "img longdesc": ("na", "Old attribute no longer used.")}
_LINK = {'<link rel="canonical">': ("must", "See canonical above."), '<link rel="alternate">': ("opt", "Alternate versions of the page (language, mobile)."), '<link rel="prev">': ("na", "Google ignores prev/next now."),
         '<link rel="next">': ("na", "Google ignores prev/next now."), '<link rel="preconnect">': ("opt", "Speeds up loading from other hosts (fonts, analytics). Add for hosts you load from."),
         '<link rel="dns-prefetch">': ("opt", "Lighter version of preconnect."), '<link rel="preload">': ("opt", "For the one font or image needed at once."), '<link rel="prefetch">': ("opt", "Optional: loads the next page early."),
         '<link rel="modulepreload">': ("opt", "Only for JavaScript module sites."), '<link rel="icon">': ("should", "The small icon in the browser tab and Google results."),
         '<link rel="apple-touch-icon">': ("should", "The icon when added to an iPhone home screen."), '<link rel="manifest">': ("opt", "Only for installable web apps."),
         '<a rel="nofollow">': ("opt", "Use on links you do not vouch for."), '<a rel="sponsored">': ("opt", "Use on paid or affiliate links."), '<a rel="ugc">': ("opt", "Use on links users post (comments)."),
         '<a rel="noopener">': ("opt", "Add to links that open a new tab (browsers do it now by default)."), '<a rel="noreferrer">': ("opt", "Optional privacy setting."), '<a rel="external">': ("opt", "Optional marker.")}


def _line_for(key: str, head: str) -> str:
    """The line of the generated <head> that supplies this tag, if the generator writes one."""
    rows = head.split("\n")
    needle = {"<title>": "<title>", "link canonical": 'rel="canonical"', "hreflang links": 'hreflang="', 'html lang=""': ""}.get(key)
    if needle is None:
        if key.startswith("meta "):
            needle = f'name="{key[5:]}"'
        elif key.startswith(("og:", "article:")):
            needle = f'property="{key}"'
        elif key.startswith("twitter:"):
            needle = f'name="{key}"'
        else:
            needle = ""
    if not needle:
        return ""
    return "\n".join(r for r in rows if needle in r)[:600]


def annotate(now: dict, head: str, is_post: bool, lang: str = "en") -> dict:
    """Give every tag a status (ok, partial, missing, optional, na), how much it matters, what it is for and, where the generator writes it, the exact line to paste."""
    has_video = any(i["present"] and i["key"] in ("video elements / embeds", "VideoObject schema") for g in now["groups"] for i in g["items"])
    need = ok = 0
    for g in now["groups"]:
        for i in g["items"]:
            k = i["key"]
            pr, why = _P.get(k) or _IMG.get(k) or _LINK.get(k) or (("na", "Rarely needed.") if k in _NA_TWITTER else None) or (None, "")
            if k.startswith("video:") or k in ("video elements / embeds", "VideoObject schema"):
                pr, why = ("video", "Only for pages that have a video.")
            elif g["id"] == "article" and pr is None:
                pr, why = ("post", "For blog posts: tells Google the headline, dates, author and publisher.")
            elif g["id"] == "robots":
                pr, why = ("opt", "A directive you set only when you need it. Pages are indexable by default.") if pr is None else (pr, why)
            elif g["id"] == "hreflang":
                pr, why = ("opt", "Only for sites in several languages or countries. A single-language site can skip it; a self-reference is harmless.")
            pr = pr or "opt"
            if pr == "post":
                pr = "should" if is_post else ("opt" if k == "meta author" else "na")
            if pr == "video":
                pr = "should" if has_video else "na"
            partial = bool(i.get("partial"))
            if i["present"] and not partial:
                st = "ok"
            elif i["present"] and partial:
                st = "partial"
            else:
                st = {"must": "missing", "should": "missing", "opt": "optional", "na": "na"}[pr]
            if g["id"] == "robots" and k in ("noindex", "none", "nosnippet", "noimageindex") and i["present"]:
                st, why = "partial", "This keeps the page (or part of it) out of Google. Remove it if the page should rank."
            i.update(status=st, priority=pr, why=why, fix=_line_for(k, head) if st in ("missing", "partial") else "")
            if st == "missing" and k == 'html lang=""':
                i["fix"] = f'<html lang="{lang}">'
            if pr in ("must", "should"):
                need += 1
                ok += 1 if st == "ok" else 0
    for g in now["groups"]:
        g["todo"] = sum(1 for i in g["items"] if i["status"] in ("missing", "partial"))
    now["score"] = {"ok": ok, "of": need}
    return now
