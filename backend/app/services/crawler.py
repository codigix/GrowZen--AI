"""Small site crawler for technical and on-page SEO.

Reads robots.txt and the sitemap, then walks internal links (same host, capped) and checks each
page: status, title and meta description length, H1 count, word count, canonical, noindex,
images without alt text, structured data types, and broken internal links.
"""
import json
import re
from collections import deque
from typing import Any, Callable
from urllib.parse import urldefrag, urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

from . import audit_more
from .net import MOBILE_UA, site_client

UA = "CodigixSEOAuditBot/1.0 (+https://codigixinfotech.com)"
SKIP_EXT = re.compile(r"\.(jpg|jpeg|png|gif|webp|svg|pdf|zip|mp4|mp3|css|js|ico|woff2?)$", re.I)

# On-page keyword extraction (adapted from keyword_extractor.py): what a page's own title, meta
# description, headings, alt text and body copy actually emphasise -- no external API, so this
# works for any crawled page (ours or a competitor's), unlike search-keyword data from an API.
_KW_STOPWORDS = frozenset("""
a about above after again against all am an and any are as at be because been before being below between
both but by can cannot could did do does doing down during each few for from further had has have having
he her here hers herself him himself his how i if in into is it its itself just me more most my myself no
nor not now of off on once only or other our ours ourselves out over own same she should so some such than
that the their theirs them themselves then there these they this those through to too under until up very
was we were what when where which while who whom why will with would you your yours yourself yourselves
also get got us one two may might must shall using use used like new click read more learn home menu
login log sign signup register contact privacy policy terms cookie cookies copyright rights reserved
""".split())
_KW_WORD = re.compile(r"[a-zA-Z][a-zA-Z0-9'’-]{2,}")


def _kw_tokenize(text: str) -> list[str]:
    return [w.strip("'’-") for w in _KW_WORD.findall((text or "").lower())]


def _kw_ngrams(words: list[str], n: int) -> list[str]:
    return [" ".join(words[i:i + n]) for i in range(len(words) - n + 1) if all(w not in _KW_STOPWORDS for w in words[i:i + n])]


def extract_keywords(html: str, top_n: int = 15, *, _soup: BeautifulSoup | None = None) -> list[dict[str, Any]]:
    """Top keyword phrases this page's own content emphasises: multi-word phrases that repeat,
    then single words, from the title/meta description/alt text/body text with nav and footer
    chrome stripped out (a repeated mega-menu or footer link list would otherwise drown out the
    page's own content). Returns [] for a page with nothing to say (e.g. a 404 or empty body).
    Pass _soup to reuse an already-parsed document (mutated in place; caller must be done with it)."""
    soup = _soup if _soup is not None else BeautifulSoup(html or "", "html.parser")
    for tag in soup(["script", "style", "noscript", "svg", "iframe", "template", "nav", "footer"]):
        tag.decompose()
    for header in soup.find_all("header"):
        if header.find("nav"):
            header.decompose()
    title = soup.title.get_text(strip=True) if soup.title else ""
    meta = soup.find("meta", attrs={"name": re.compile("^description$", re.I)})
    meta_desc = (meta.get("content") or "").strip() if meta else ""
    alt_texts = [img["alt"].strip() for img in soup.find_all("img", alt=True) if img["alt"].strip()]
    body = soup.body or soup
    segments = [s for s in [title, meta_desc, *alt_texts, body.get_text(" ", strip=True)] if s and s.strip()]

    single: dict[str, int] = {}
    bi: dict[str, int] = {}
    tri: dict[str, int] = {}
    for seg in segments:
        words = _kw_tokenize(seg)
        for w in words:
            if w not in _KW_STOPWORDS and not w.isdigit():
                single[w] = single.get(w, 0) + 1
        for n, counter in ((2, bi), (3, tri)):
            for kw in _kw_ngrams(words, n):
                counter[kw] = counter.get(kw, 0) + 1
    bi = {k: v for k, v in bi.items() if v >= 2}
    tri = {k: v for k, v in tri.items() if v >= 2}

    ranked: list[tuple[str, int]] = []
    seen: set[str] = set()
    for counter in (tri, bi, single):
        for kw, count in sorted(counter.items(), key=lambda kv: -kv[1]):
            if kw not in seen:
                seen.add(kw)
                ranked.append((kw, count))
    return [{"keyword": kw, "count": count} for kw, count in ranked[:top_n]]


APP_ROOT = re.compile(r'<div[^>]+id=["\'](root|app|__next|__nuxt)["\']', re.I)


def renders_with_javascript(html: str, word_count: int) -> bool:
    """A single-page app: the raw HTML is an empty shell filled in by JavaScript."""
    return word_count < 60 and bool(APP_ROOT.search(html or ""))


def analyse_html(url: str, status: int, html: str) -> dict[str, Any]:
    """On-page facts for one page (pure function, used by tests)."""
    soup = BeautifulSoup(html or "", "html.parser")
    title = (soup.title.string or "").strip() if soup.title and soup.title.string else ""
    meta = soup.find("meta", attrs={"name": re.compile("^description$", re.I)})
    meta_desc = (meta.get("content") or "").strip() if meta else ""
    robots = soup.find("meta", attrs={"name": re.compile("^robots$", re.I)})
    canonical = soup.find("link", rel=lambda v: v and "canonical" in (v if isinstance(v, list) else [v]))
    text = soup.get_text(" ", strip=True)
    schema_types: list[str] = []
    for tag in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(tag.string or "{}")
        except (ValueError, TypeError):
            continue
        for node in (data if isinstance(data, list) else data.get("@graph", [data]) if isinstance(data, dict) else []):
            t = node.get("@type") if isinstance(node, dict) else None
            schema_types += t if isinstance(t, list) else [t] if t else []
    links = []
    for a in soup.find_all("a", href=True):
        href = urldefrag(urljoin(url, a["href"]))[0]
        if href.startswith("http"):
            links.append({"href": href, "text": a.get_text(" ", strip=True)})
    images = soup.find_all("img")
    h1s = soup.find_all("h1")
    html_tag = soup.find("html")

    def _meta(attr: str, name: str) -> str:
        tag = soup.find("meta", attrs={attr: re.compile(f"^{re.escape(name)}$", re.I)})
        return (tag.get("content") or "").strip()[:300] if tag else ""

    icon = soup.find("link", rel=lambda v: v and any("icon" in x.lower() for x in (v if isinstance(v, list) else [v])))
    # facts for the category scores (Images, Accessibility, E-E-A-T, AI / GEO, Performance)
    srcs = [(i.get("src") or "") for i in images]
    labelled = {l.get("for") for l in soup.find_all("label") if l.get("for")}
    fields = [f for f in soup.find_all(["input", "select", "textarea"]) if (f.get("type") or "text").lower() not in ("hidden", "submit", "button", "image", "reset")]
    unlabelled = sum(1 for f in fields if not (f.get("aria-label") or f.get("aria-labelledby") or f.get("title") or (f.get("id") and f.get("id") in labelled) or f.find_parent("label")))
    empty_links = sum(1 for a in soup.find_all("a", href=True) if not (a.get_text(strip=True) or a.get("aria-label") or a.get("title") or a.find("img", alt=True)))
    empty_buttons = sum(1 for b in soup.find_all("button") if not (b.get_text(strip=True) or b.get("aria-label") or b.get("title")))
    levels = [int(h.name[1]) for h in soup.find_all(re.compile(r"^h[1-6]$"))]
    heading_skips = sum(1 for a, b in zip(levels, levels[1:]) if b - a > 1)
    body_text = text.lower()
    mixed = len(re.findall(r"""(?:src|href)=["']http://""", html or "")) if url.startswith("https") else 0
    out = {
        "images_lazy": sum(1 for i in images if (i.get("loading") or "").lower() == "lazy"),
        "images_sized": sum(1 for i in images if i.get("width") and i.get("height")),
        "images_modern": sum(1 for u in srcs if re.search(r"\.(webp|avif|svg)(\?|$)", u, re.I) or re.search(r"/upload/[^\"']*\bf_(auto|webp|avif)\b|[?&](fm=(webp|avif)|auto=[^&]*format)", u, re.I)),  # Cloudinary f_auto and Unsplash/imgix auto=format send WebP or AVIF to browsers that take it
        "form_fields_unlabelled": unlabelled, "empty_links": empty_links, "empty_buttons": empty_buttons, "heading_skips": heading_skips,
        "landmarks": bool(soup.find(["main", "nav", "header", "footer"])), "iframes_untitled": sum(1 for f in soup.find_all("iframe") if not f.get("title")),
        "scripts": len(soup.find_all("script", src=True)), "stylesheets": len(soup.find_all("link", rel=lambda v: v and "stylesheet" in (v if isinstance(v, list) else [v]))),
        "mixed_content": mixed,
        "author": bool(_meta("name", "author") or soup.find(attrs={"rel": "author"}) or soup.find(attrs={"itemprop": "author"}) or re.search(r"\b[Bb]y\s+[A-Z][a-z]+ [A-Z][a-z]+", text)),
        "dated": bool(soup.find("time") or _meta("property", "article:published_time") or _meta("name", "date")),
        "question_headings": sum(1 for h in soup.find_all(["h2", "h3"]) if h.get_text(strip=True).endswith("?")),
        "lists_tables": len(soup.find_all(["ul", "ol", "table"])),
        "first_paragraph_words": len((soup.find("p").get_text(" ", strip=True).split() if soup.find("p") else [])),
        "external_links": sum(1 for l in links if urlparse(l["href"]).netloc.replace("www.", "") != urlparse(url).netloc.replace("www.", "")),
        "mentions_contact": bool(re.search(r"(\+?\d[\d\s().-]{8,}\d|[a-z0-9._-]+@[a-z0-9-]+\.[a-z]{2,})", body_text)),
        "og_title": _meta("property", "og:title"), "og_description": _meta("property", "og:description"), "og_image": _meta("property", "og:image"),
        "og_type": _meta("property", "og:type"), "og_url": _meta("property", "og:url"),
        "twitter_card": _meta("name", "twitter:card"), "theme_color": _meta("name", "theme-color"),
        "robots_meta": (robots.get("content") or "").strip() if robots else "",
        "favicon": bool(icon and icon.get("href")),
        "h2_count": len(soup.find_all("h2")),
        "lang": ((html_tag.get("lang") or "").strip() if html_tag else ""),
        "hreflang": len(soup.find_all("link", rel=lambda v: v and "alternate" in (v if isinstance(v, list) else [v]), hreflang=True)),
        "url": url, "status": status,
        "title": title, "title_length": len(title),
        "meta_description": meta_desc[:320],  # kept so the UI can show it and suggest a better one
        "meta_description_length": len(meta_desc),
        "h1_count": len(h1s),
        "h1": h1s[0].get_text(" ", strip=True)[:160] if h1s else "",
        "images_without_alt": [urljoin(url, i.get("src") or "") for i in images if not (i.get("alt") or "").strip() and i.get("src")][:8],
        "word_count": len(text.split()),
        "html_bytes": len(html or ""), "text_ratio": round(len(text) / max(1, len(html or "")) * 100, 1),
        "canonical": canonical.get("href") if canonical else None,
        "noindex": bool(robots and "noindex" in (robots.get("content") or "").lower()),
        "images": len(images),
        "images_missing_alt": sum(1 for i in images if not (i.get("alt") or "").strip()),
        "schema_types": sorted(set(schema_types)),
        "has_viewport": bool(soup.find("meta", attrs={"name": "viewport"})),
        "links": links,
        "generic_link_text": sum(1 for l in links if l["text"].lower() in ("click here", "here", "read more", "more", "link")),
        "javascript_only": renders_with_javascript(html, len(text.split())),
    }
    try:  # the extra checks' facts (canonical details, headers-free page facts, schema fields, accessibility, HTML validity ...); a failure here never stops the audit
        out.update(audit_more.facts(url, html or "", soup, text))
        out["headings"] = {f"h{n}": [h.get_text(" ", strip=True)[:160] for h in soup.find_all(f"h{n}")][:120] for n in range(1, 7)}
    except Exception:  # noqa: BLE001
        pass
    # extract_keywords last: it decomposes nav/footer/header tags, so soup is consumed here
    out["top_keywords"] = extract_keywords(html, _soup=soup)
    return out


# For each page problem: why it matters, where in the page it is changed, and what to aim for (the audit report shows these under the issue)
GUIDE: dict[str, dict[str, str]] = {
    "http_error": {"why": "Visitors and Google get an error instead of the page, so it cannot rank and the link is wasted.", "where": "The page itself, or the redirect rules of the site (.htaccess, hosting or the page's settings).", "target": "The page answers 200, or redirects with a 301 to the closest live page."},
    "javascript_only": {"why": "Search engines and AI crawlers may see an empty page, so none of its text or links count.", "where": "How the site is built: turn on server-side rendering or pre-rendering.", "target": "The page's text, headings and links are in the HTML the server sends."},
    "noindex": {"why": "Google is told not to show this page in search at all.", "where": "In <head>: <meta name=\"robots\" content=\"noindex\">, or the page's \"search engine visibility\" setting.", "target": "No noindex on pages that should rank."},
    "missing_title": {"why": "The title is the blue headline in Google and the strongest on-page signal for the keyword.", "where": "In <head>: the <title> tag (in a CMS: the SEO title field of the page).", "target": "A unique title of 50-60 characters with the main keyword near the start."},
    "title_length": {"why": "A title that is too long is cut off in Google; one that is too short wastes the space.", "where": "In <head>: the <title> tag (in a CMS: the SEO title field of the page).", "target": "50-60 characters, keyword first."},
    "missing_meta_description": {"why": "Without it Google picks any text from the page, which usually earns fewer clicks.", "where": "In <head>: <meta name=\"description\" content=\"...\"> (in a CMS: the meta description field).", "target": "150-160 characters, with the keyword and a reason to click."},
    "h1_count": {"why": "The H1 tells Google and visitors what the page is about; none or several blur that.", "where": "The page's main heading in the page content (the one big heading at the top).", "target": "Exactly one H1 that contains the main keyword."},
    "thin_content": {"why": "Pages with very little text rarely rank and do not answer the visitor's questions.", "where": "The body text of the page.", "target": "At least 300 words that answer the questions customers ask, with the keyword used naturally."},
    "missing_alt": {"why": "Images without alt text are invisible to Google image search and to screen readers.", "where": "Each image's alt attribute (in a CMS: the image's \"Alt text\" field in the media library or page editor).", "target": "A short description of each image, with the keyword where it fits."},
    "no_viewport": {"why": "Without it the page is not mobile-friendly, and Google ranks on the mobile version.", "where": "In <head> of the page template.", "target": "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> present."},
}
CURRENT = {"missing_title": "no title", "missing_meta_description": "no meta description"}


def _rendered(url: str, raw: dict[str, Any]) -> dict[str, Any] | None:
    """What JavaScript changes on the home page: the page read again in a real browser, compared with the HTML the server sent. None when no browser is installed."""
    from ..backlinks import renderer
    if not renderer.available():
        return None
    try:
        html = renderer.render(url)
    except Exception:  # noqa: BLE001
        return None
    q = analyse_html(url, 200, html)
    n = lambda u: (u or "").split("#")[0].rstrip("/").lower()  # noqa: E731
    w0, w1, l0, l1 = raw.get("word_count", 0), q["word_count"], len(raw.get("links") or []), len(q["links"])
    return {"title_changed": (raw.get("title") or "").strip() != (q["title"] or "").strip(), "desc_changed": (raw.get("meta_description") or "").strip() != (q["meta_description"] or "").strip(),
            "h1_changed": (raw.get("h1") or "").strip() != (q["h1"] or "").strip(), "canonical_changed": n(raw.get("canonical")) != n(q["canonical"]),
            "robots_changed": bool(raw.get("noindex")) != bool(q["noindex"]), "content_dependent": w1 >= 100 and w0 < w1 * 0.5, "links_dependent": l1 >= 5 and l0 < l1 * 0.5,
            "raw_words": w0, "rendered_words": w1, "raw_links": l0, "rendered_links": l1}


def with_guide(issues: list[dict[str, Any]], p: dict[str, Any]) -> list[dict[str, Any]]:
    """Adds the page address and the how-to fields (why, where, target, what it is now) to each page issue."""
    for i in issues:
        g = GUIDE.get(i["code"], {})
        i.update({"url": p["url"], **g})
        cur = {"title_length": p.get("title"), "h1_count": p.get("h1"), "thin_content": f"{p.get('word_count')} words", "missing_alt": f"{p.get('images_missing_alt')} images without alt text"}.get(i["code"]) or CURRENT.get(i["code"])
        if cur:
            i["current"] = cur
    return issues


def page_issues(p: dict[str, Any]) -> list[dict[str, Any]]:
    return with_guide(_page_issues(p), p)


# Pages a CMS makes by itself that are normally kept out of search on purpose: tag lists, author lists, "page 2, 3..." of a list, the default "uncategorized" category.
_ARCHIVE = re.compile(r"^/(tag|tags|author|authors|search|feed)(/|$)|/page/\d+/?$|^/(category|categories)/uncategori[sz]ed(/|$)", re.I)


def is_archive(url: str) -> bool:
    return bool(_ARCHIVE.search(urlparse(url).path or "/"))


FILTER_PARAMS = {"tag", "tags", "category", "cat", "q", "s", "search", "query", "page", "paged", "sort", "order", "orderby", "filter", "author", "year", "month", "view", "per_page", "limit"}


def is_filter_view(url: str) -> bool:
    """/blog?tag=Social%20Media: the list page with a filter on it, not a page of its own."""
    from urllib.parse import parse_qsl
    return any(k.lower() in FILTER_PARAMS for k, _ in parse_qsl(urlparse(url).query, keep_blank_values=True))


def _same_page(a: str, b: str) -> bool:
    return (a or "").split("#")[0].rstrip("/").lower() == (b or "").split("#")[0].rstrip("/").lower()


def _page_issues(p: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    path = urlparse(p["url"]).path or "/"
    if p["status"] < 400 and is_filter_view(p["url"]):  # a filtered list is judged by one question only: is it kept out of the index, or pointed at the list page?
        q = urlparse(p["url"]).query
        base = p["url"].split("?")[0]
        shown = f"{path}?{q}"
        if p.get("noindex") or (p.get("canonical") and not _same_page(p["canonical"], p["url"])):
            return [{"code": "filter_view_kept_out", "area": "Indexing", "level": "info", "title": f"{shown} is a filtered view of the list, kept out of the index", "fix": "Nothing to do."}]
        return [{"code": "filter_view_indexable", "area": "Indexing", "level": "warning", "title": f"{shown} is a filtered view of {path} that Google can index as a separate page",
                 "fix": f"Give every filtered view the canonical {base} (or noindex), so only the list page is indexed. Filter views repeat the list's posts and compete with it. Do not block them in robots.txt if Google has already indexed them: it could not then see the canonical."}]
    if p.get("noindex") and p["status"] < 400 and is_archive(p["url"]):  # kept out of search on purpose: nothing to fix, and no title or description is needed
        return [{"code": "archive_noindex", "area": "Indexing", "level": "info", "title": f"{path} is an automatic list page kept out of search (noindex)", "fix": "Nothing to do: tag, author and paged lists are normally not shown in search. Leave the noindex as it is."}]
    if p["status"] >= 400:
        return [{"code": "http_error", "area": "Crawlability", "level": "critical", "title": f"{path} returns {p['status']}", "fix": "Fix the page or 301-redirect it to the closest live page."}]
    if p.get("javascript_only"):
        out.append({"code": "javascript_only", "area": "Crawlability", "level": "critical", "title": f"{path} is empty without JavaScript",
                    "fix": "The page content is built in the browser. Use server-side rendering or pre-rendering so search engines and AI crawlers see the text, links and contact details."})
        return out
    if p["noindex"]:
        cat = bool(re.search(r"^/(category|categories|product-category|collections?)/", path, re.I))  # a real category page that is hidden: worth a look, but it may be on purpose
        out.append({"code": "noindex", "area": "Indexing", "level": "serious" if cat else "critical", "title": f"{path} has noindex", "fix": "Remove noindex if this page should rank." + (" If it is only a list of posts with nothing of its own to say, leave it." if cat else "")})
    if not p["title_length"]:
        out.append({"code": "missing_title", "area": "On-page", "level": "serious", "title": f"{path} has no title", "fix": "Add a unique 50-60 character title with the keyword near the start."})
    elif p["title_length"] > 60 or p["title_length"] < 25:
        out.append({"code": "title_length", "area": "On-page", "level": "warning", "title": f"{path} title is {p['title_length']} characters", "fix": "Keep titles 50-60 characters."})
    if not p["meta_description_length"]:
        out.append({"code": "missing_meta_description", "area": "On-page", "level": "warning", "title": f"{path} has no meta description", "fix": "Write 150-160 characters that earn the click."})
    if p["h1_count"] != 1:
        out.append({"code": "h1_count", "area": "On-page", "level": "warning", "title": f"{path} has {p['h1_count']} H1 headings", "fix": "Use exactly one H1 per page."})
    if p["word_count"] < 300:
        out.append({"code": "thin_content", "area": "On-page", "level": "warning", "title": f"{path} is thin ({p['word_count']} words)", "fix": "Answer the visitor's questions in more depth."})
    if p["images_missing_alt"]:
        out.append({"code": "missing_alt", "area": "Images", "level": "info", "title": f"{path}: {p['images_missing_alt']} images without alt text", "fix": "Add short descriptive alt text."})
    if not p["has_viewport"]:
        out.append({"code": "no_viewport", "area": "Mobile", "level": "serious", "title": f"{path} has no viewport tag", "fix": "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">."})
    return out


def frameable(headers: Any) -> bool:
    """Whether a browser may show the page inside an iframe (no X-Frame-Options / frame-ancestors block)."""
    if (headers.get("x-frame-options") or "").strip().lower() in ("deny", "sameorigin"):
        return False
    m = re.search(r"frame-ancestors([^;]*)", headers.get("content-security-policy") or "", re.I)
    return not m or "*" in m.group(1)


def _norm_host(netloc: str) -> str:
    """"www.example.com" and "example.com" are the same site for same-domain link filtering."""
    return netloc.lower().removeprefix("www.")


def _norm_url(url: str) -> str:
    """"/page" and "/page/" (and "" vs "/") are the same page, so they share one dedup key and
    aren't queued and crawled twice as cosmetic variants of each other."""
    parts = urlparse(url)
    path = parts.path or "/"
    if len(path) > 1 and path.endswith("/"):
        path = path.rstrip("/")
    return parts._replace(path=path).geturl()


def homepage(url: str) -> str:
    """The site's first page: scheme and host with "/", whatever page the URL points at. An audit always starts here."""
    url = (url or "").strip()
    url = url if url.startswith("http") else f"https://{url}"
    parts = urlparse(url)
    return f"{parts.scheme}://{parts.netloc}/"


def _sitemap_urls(client: httpx.Client, first: str, host: str, limit: int, host_ok: Callable[[str], bool] | None = None) -> list[str]:
    """Page URLs listed in the sitemap (following sitemap indexes one level deep). A single-page app has almost no links in its HTML, but its sitemap still lists every page."""
    found: list[str] = []
    queue = [first]
    seen: set[str] = set()
    while queue and len(found) < limit and len(seen) < 15:
        sm = queue.pop(0)
        if sm in seen:
            continue
        seen.add(sm)
        try:
            r = client.get(sm)
        except httpx.HTTPError:
            continue
        if r.status_code != 200:
            continue
        for loc in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", r.text):
            loc = loc.replace("&amp;", "&")
            if loc.lower().endswith(".xml") or "sitemap" in urlparse(loc).path.lower() and loc.lower().endswith((".xml", ".xml.gz")):
                queue.append(loc)
            elif (host_ok(_norm_host(urlparse(loc).netloc)) if host_ok else _norm_host(urlparse(loc).netloc) == host) and not SKIP_EXT.search(loc):
                found.append(loc)
    return list(dict.fromkeys(found))[:limit]


def _root(host: str) -> str:
    """The registrable part of a host ("blog.example.co.uk" -> "example.co.uk"): what "including all subdomains" is matched against."""
    parts = host.split(".")
    return ".".join(parts[-3:]) if len(parts) >= 3 and parts[-2] in ("co", "com", "org", "net", "ac", "gov", "edu") else ".".join(parts[-2:])


def _pattern(p: str) -> "re.Pattern[str]":
    """A rule from the audit settings: plain text matches anywhere in the address, and * stands for any characters."""
    return re.compile(".*".join(re.escape(x) for x in p.strip().split("*")), re.I)


CRAWL_WORKERS = 4  # pages fetched at the same moment: a shared web server answers 508 "resource limit" when it is asked for more


def _get(client: httpx.Client, url: str, tries: int = 2):
    """One GET, tried again once when the site is slow to answer: a busy shared server often times out the first request and answers the second."""
    for n in range(tries):
        try:
            return client.get(url)
        except (httpx.TimeoutException, httpx.NetworkError):
            if n == tries - 1:
                raise


class _Blank:
    """What stands in for robots.txt or the sitemap when the site did not answer them: not found, so the audit goes on instead of stopping."""
    status_code = 0
    text = ""
    headers: dict = {}


def _soft(client: httpx.Client, url: str):
    try:
        return _get(client, url)
    except httpx.HTTPError:
        return _Blank()


def _real(r, kind: str) -> bool:
    """A file counts as present only when the answer is that kind of file: a site that returns its home page for every address must not tick llms.txt or security.txt."""
    if r.status_code != 200:
        return False
    body = (r.text or "").lstrip()[:600]
    if re.match(r"(?is)<!doctype html|<html|<head|<body", body):
        return False
    if kind == "json":
        try:
            return isinstance(json.loads(r.text), dict)
        except ValueError:
            return False
    if kind == "xml":
        return "<urlset" in body or "<sitemapindex" in body or "<rss" in body or "<feed" in body or "<?xml" in body
    if kind == "security":
        return bool(re.search(r"(?im)^contact:", r.text))
    if kind == "image":
        return "image" in (r.headers.get("content-type") or "").lower() or "icon" in (r.headers.get("content-type") or "").lower()
    return len(body) >= 10


# (key, label, area, paths, kind, what it is for, how to fix)
SITE_FILES = [
    ("llms_txt", "llms.txt", "GEO / AIO", ["/llms.txt"], "text", "A plain-text guide to the site for AI assistants.", "Publish /llms.txt: who the business is, what it offers, links to the key pages."),
    ("llms_full", "llms-full.txt", "GEO / AIO", ["/llms-full.txt"], "text", "The longer version of llms.txt with the pages' own text.", "Publish /llms-full.txt (optional, helps AI assistants quote the site)."),
    ("feed", "RSS or Atom feed", "AEO / AIO", ["/feed", "/feed.xml", "/rss.xml", "/atom.xml", "/blog/feed", "/index.xml"], "xml", "Tells search and AI tools when the site publishes something new.", "Publish a feed of the blog or news pages."),
    ("security_txt", "security.txt", "SXO", ["/.well-known/security.txt", "/security.txt"], "security", "A contact for security reports: a trust signal.", "Add /.well-known/security.txt with a Contact line."),
    ("manifest", "Web app manifest", "SXO", ["/manifest.webmanifest", "/manifest.json", "/site.webmanifest"], "json", "Name, icons and colours when the site is added to a phone's home screen.", "Add a manifest.webmanifest and link it from the head."),
    ("agents_md", "AGENTS.md", "GEO / AIO", ["/AGENTS.md", "/.well-known/AGENTS.md", "/docs/AGENTS.md"], "text", "A short guide telling AI agents how to use the site.", "Publish /AGENTS.md (optional): what the site offers and how an agent should use it."),
    ("agent_manifest", "Agent manifest (.well-known)", "GEO / AIO", ["/.well-known/mcp.json", "/.well-known/agent-card.json"], "json", "Lets AI agents call the tools a site offers.", "Publish /.well-known/mcp.json or agent-card.json only if the site offers tools to agents."),
    ("favicon", "Favicon", "SEO / SXO", ["/favicon.ico", "/favicon.png", "/favicon.svg"], "image", "The small icon in browser tabs and in Google's results.", "Add a favicon (a square image, at least 48 by 48 pixels)."),
    ("apple_icon", "Home-screen icon", "SXO", ["/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"], "image", "The icon iPhones use when the site is saved to the home screen.", "Add /apple-touch-icon.png (180 by 180 pixels)."),
]


def _site_files(client: httpx.Client, start: str, robots_text: str, sitemap_ok: bool) -> list[dict[str, Any]]:
    """Every standard file a site needs, each read from the live site: present, or not. Nothing here is guessed."""
    out: list[dict[str, Any]] = []
    for key, label, area, paths, kind, why, fix in SITE_FILES:
        hit = None
        for path in paths:
            r = _soft(client, urljoin(start, path))
            if _real(r, kind):
                hit = urljoin(start, path)
                break
        out.append({"key": key, "label": label, "area": area, "found": hit is not None, "url": hit, "why": why, "fix": fix})
    out.append({"key": "sitemap_in_robots", "label": "Sitemap line in robots.txt", "area": "SEO", "found": bool(re.search(r"(?im)^sitemap:\s*\S+", robots_text or "")), "url": None,
                "why": "Lets every crawler find the sitemap without guessing.", "fix": "Add a line: Sitemap: https://your-site/sitemap.xml to robots.txt."})
    try:  # does the home page have a Markdown version, by content negotiation or at /index.md?
        r = client.get(start, headers={"Accept": "text/markdown"})
        md = "markdown" in (r.headers.get("content-type") or "").lower()
        if not md:
            md = _real(_soft(client, urljoin(start, "/index.md")), "text")
        out.append({"key": "markdown", "label": "Markdown version of the page", "area": "GEO / AIO", "found": md, "url": None,
                    "why": "An AI agent can read the page without the HTML around it.", "fix": "Answer Accept: text/markdown for the home page, or publish /index.md (optional)."})
    except Exception:  # noqa: BLE001
        pass
    try:  # a missing page must answer 404; a site that answers 200 for any address ("soft 404") confuses Google
        r = _soft(client, urljoin(start, "/growzen-no-such-page-4f9a2c"))
        out.append({"key": "real_404", "label": "Missing pages answer 404", "area": "SEO / SXO", "found": r.status_code in (404, 410), "url": None,
                    "why": "Google drops removed pages only when they say so, and visitors get a clear dead-end page.", "fix": "Make the site return the 404 status (with a helpful page) for addresses that do not exist."})
    except Exception:  # noqa: BLE001
        pass
    return out


def crawl(start_url: str, max_pages: int = 25, timeout: float = 15, on_progress: Callable[[dict[str, Any]], None] | None = None, options: dict[str, Any] | None = None) -> dict[str, Any]:
    """`on_progress` (optional) gets an event per step so a caller can show the scan live:
    {"step": "robots" | "sitemap" | "fetching" | "page", ...}.
    `options` (the audit settings): pages_to_crawl website | sitemap | subfolder, subdomains, allow / disallow (address rules), ignore_params (query
    parameters that do not make a different page), user_agent desktop | mobile."""
    opts = options or {}
    report = on_progress or (lambda event: None)
    mode = opts.get("pages_to_crawl") or "website"
    raw = start_url if (start_url or "").startswith("http") else f"https://{start_url}"
    start = homepage(start_url)  # always the first page, so the crawl and the site-wide checks begin at the homepage
    prefix = urlparse(raw).path.rstrip("/") if mode == "subfolder" else ""
    if prefix:  # a subfolder audit begins inside the folder
        start = start.rstrip("/") + prefix + "/"
    host = _norm_host(urlparse(start).netloc)
    root = _root(host)
    host_ok = (lambda h: h == host or h.endswith("." + root) or h == root) if opts.get("subdomains") else (lambda h: h == host)
    allow = [_pattern(x) for x in opts.get("allow") or [] if x.strip()]
    disallow = [_pattern(x) for x in opts.get("disallow") or [] if x.strip()]
    ignored = {x.strip().lower() for x in opts.get("ignore_params") or [] if x.strip()}

    def clean(url: str) -> str:
        """Without the query parameters the settings say do not change the page, so ?utm_source=x is not crawled as another page."""
        if not ignored or "?" not in url:
            return url
        parts = urlparse(url)
        kept = [q for q in parts.query.split("&") if q and q.split("=")[0].lower() not in ignored]
        return parts._replace(query="&".join(kept)).geturl()

    def permitted(url: str) -> bool:
        path = urlparse(url).path or "/"
        if prefix and not (path == prefix or path.startswith(prefix + "/")):
            return False
        return (not allow or any(p.search(url) for p in allow)) and not any(p.search(url) for p in disallow)

    client = site_client(timeout, MOBILE_UA if opts.get("user_agent") == "mobile" else None)
    site: dict[str, Any] = {"start_url": start, "host": host, "max_pages": max_pages, "options": opts}
    try:
        robots = _soft(client, urljoin(start, "/robots.txt"))
        site["robots_txt"] = robots.status_code == 200
        site["robots_blocks_all"] = bool(re.search(r"(?im)^user-agent:\s*\*\s*$[\s\S]*?^disallow:\s*/\s*$", robots.text)) if robots.status_code == 200 else False
        report({"step": "robots", "found": site["robots_txt"], "blocks_all": site["robots_blocks_all"]})
        sitemap_urls = re.findall(r"(?im)^sitemap:\s*(\S+)", robots.text) if robots.status_code == 200 else []
        # robots.txt may list something that is not an XML sitemap (an RSS feed, a wrong address): try each listed address, then the usual places, and keep the first real one.
        sm_first = None
        site["sitemap"] = False
        for cand in dict.fromkeys([*sitemap_urls[:5], *(urljoin(start, p) for p in ("/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml", "/sitemap-index.xml"))]):
            sm = _soft(client, cand)
            if sm.status_code == 200 and ("<urlset" in sm.text or "<sitemapindex" in sm.text):
                sm_first, site["sitemap"] = cand, True
                break
        site["https"] = start.startswith("https")
        try:  # every standard file of a good site (llms.txt, feed, manifest, icons, security.txt, a real 404 page ...), each checked on the live site
            site["files"] = _site_files(client, start, robots.text if robots.status_code == 200 else "", site["sitemap"])
        except httpx.HTTPError:
            site["files"] = []
        site["llms_txt"] = any(f["key"] == "llms_txt" and f["found"] for f in site["files"])  # not a page that answers 200 for any address
        report({"step": "files", "found": sum(1 for f in site["files"] if f["found"]), "of": len(site["files"])})
        rb = robots.text if robots.status_code == 200 else ""
        blocked = []
        for bot in ("GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "CCBot"):
            if re.search(rf"(?im)^user-agent:\s*{bot}\s*$[\s\S]*?^disallow:\s*/\s*$", rb):
                blocked.append(bot)
        site["ai_bots_blocked"] = blocked
        report({"step": "sitemap", "found": site["sitemap"]})
        listed = [clean(u) for u in _sitemap_urls(client, sm_first, host, max_pages * 2, host_ok) if permitted(u)] if site["sitemap"] else []
        site["sitemap_pages"] = len(listed)
        site["sitemap_urls"] = listed[:300]
        seen: set[str] = set()  # URLs already queued or dequeued, so the same link isn't crawled twice
        fetched: set[str] = set()  # resolved (post-redirect) URLs of pages already captured
        queue = deque([start, *listed])  # the homepage first, then every page the sitemap lists; links found on pages are added behind them
        pages: list[dict[str, Any]] = []
        broken: list[dict[str, str]] = []
        from concurrent.futures import ThreadPoolExecutor
        pool = ThreadPoolExecutor(max_workers=CRAWL_WORKERS)
        from . import cancel
        while queue and len(pages) < max_pages:
            cancel.check()  # a person pressed Stop in the SEO autopilot
            batch: list[str] = []  # up to CRAWL_WORKERS pages are fetched at the same moment: a site answers many requests at once, and one at a time was the slow part of every audit
            while queue and len(batch) < min(CRAWL_WORKERS, max_pages - len(pages)):
                nxt = queue.popleft()
                if _norm_url(nxt) in seen:
                    continue
                seen.add(_norm_url(nxt))
                batch.append(nxt)
            if not batch:
                continue
            report({"step": "fetching", "url": batch[0], "done": len(pages), "queued": len(queue)})

            def _one(u: str):
                try:
                    return _get(client, u), None
                except httpx.HTTPError as exc:
                    return None, exc
            got = list(pool.map(_one, batch)) if len(batch) > 1 else [_one(batch[0])]
            for url, (r, exc) in zip(batch, got):
                if len(pages) >= max_pages:
                    break
                if exc is not None:
                    broken.append({"url": url, "error": str(exc)[:120] or type(exc).__name__})
                    continue
                if "text/html" not in r.headers.get("content-type", ""):
                    continue
                if _root(_norm_host(urlparse(str(r.url)).netloc)) != root:  # a redirect to another website (another domain) is never read as this one
                    broken.append({"url": url, "error": "redirects to another website: " + _norm_host(urlparse(str(r.url)).netloc)})
                    continue
                resolved = _norm_url(str(r.url))
                if resolved in fetched:
                    continue  # this URL redirected to a page already crawled: same content, not a new one
                fetched.add(resolved)
                seen.add(resolved)  # the fetched URL may differ from the queued one after a redirect
                if not pages:  # the start URL may redirect to a different host (e.g. www -> bare domain)
                    host = _norm_host(urlparse(str(r.url)).netloc) or host
                p = analyse_html(str(r.url), r.status_code, r.text)
                try:
                    p.update(audit_more.header_facts(r))
                except Exception:  # noqa: BLE001
                    pass
                p["frameable"] = frameable(r.headers)
                h = r.headers
                p["sec"] = {"hsts": bool(h.get("strict-transport-security")), "csp": bool(h.get("content-security-policy")), "nosniff": (h.get("x-content-type-options") or "").lower() == "nosniff",
                            "referrer": bool(h.get("referrer-policy")), "frame": not p["frameable"]}
                p["elapsed_ms"] = int(r.elapsed.total_seconds() * 1000)
                p["compressed"] = bool(h.get("content-encoding"))
                p["cached"] = bool(h.get("cache-control") or h.get("etag") or h.get("expires"))
                if r.status_code >= 400:
                    broken.append({"url": url, "error": str(r.status_code)})
                pages.append(p)
                for link in p["links"] if mode != "sitemap" else []:  # sitemap-only: the pages the sitemap lists, not the links found on them
                    href = clean(link["href"])
                    if host_ok(_norm_host(urlparse(href).netloc)) and _norm_url(href) not in seen and not SKIP_EXT.search(href) and permitted(href):
                        queue.append(href)
                report({"step": "page", "page": {k: v for k, v in p.items() if k != "links"}, "queued": len(queue)})
        pool.shutdown(wait=False)
        # Internal linking: how many other crawled pages link to each page (0 = an orphan), and links going out.
        keys = {_norm_url(p["url"]) for p in pages}
        inbound: dict[str, set[str]] = {}
        graph: dict[str, set[str]] = {}
        for p in pages:
            me = _norm_url(p["url"])
            same = {_norm_url(link["href"]) for link in p.get("links", []) if _norm_host(urlparse(link["href"]).netloc) == host}
            p["internal_out"] = len(same - {me})
            graph[me] = (same & keys) - {me}
            for t in graph[me]:
                inbound.setdefault(t, set()).add(me)
        # Crawl depth: clicks from the homepage (the first page crawled); pages no crawled page links to have no depth
        depth: dict[str, int] = {}
        if pages:
            root = _norm_url(pages[0]["url"])
            depth[root] = 0
            todo = deque([root])
            while todo:
                cur = todo.popleft()
                for nxt in graph.get(cur, ()):
                    if nxt not in depth:
                        depth[nxt] = depth[cur] + 1
                        todo.append(nxt)
        for p in pages:
            p["inbound"] = len(inbound.get(_norm_url(p["url"]), ()))
            p["depth"] = depth.get(_norm_url(p["url"]))
        if pages:
            try:  # does JavaScript change what the home page says? (only when a browser is installed)
                site["rendered"] = _rendered(pages[0]["url"], pages[0])
            except Exception:  # noqa: BLE001
                site["rendered"] = None
        for p in pages[1:]:  # the heading outline and share tags are kept for the home page only (the report prints them)
            p.pop("headings", None)
            p.pop("social_tags", None)
        for p in pages:
            p.pop("links", None)
        site.update(pages=pages, broken=broken, crawled=len(pages))
        try:  # a few site-wide requests: www / http redirects, 404 page, sitemap quality, share image size
            site.update(audit_more.probes(client, start, site, pages, rb, sm_first))
        except Exception:  # noqa: BLE001
            pass
        return site
    finally:
        client.close()


def summarise(site: dict[str, Any]) -> tuple[int, list[dict[str, Any]]]:
    """Score (0-100) and issues for a crawl."""
    issues: list[dict[str, Any]] = []
    if not site.get("https"):
        issues.append({"code": "no_https", "area": "Security", "level": "serious", "title": "Site is not on HTTPS", "fix": "Install an SSL certificate and redirect HTTP to HTTPS."})
    if site.get("robots_blocks_all"):
        issues.append({"code": "robots_blocks_all", "area": "Crawlability", "level": "critical", "title": "robots.txt blocks all crawlers", "fix": "Remove 'Disallow: /' for User-agent: *."})
    if not site.get("sitemap"):
        issues.append({"code": "no_sitemap", "area": "Crawlability", "level": "warning", "title": "No XML sitemap found", "fix": "Publish /sitemap.xml and submit it in Search Console."})
    LEVEL = {"llms_txt": "warning", "real_404": "warning", "sitemap_in_robots": "warning", "favicon": "warning"}  # the rest are worth having, not a fault
    AREA = {"llms_txt": "AI search", "llms_full": "AI search", "feed": "AI search", "security_txt": "Security", "manifest": "Experience", "favicon": "Experience", "apple_icon": "Experience", "sitemap_in_robots": "Crawlability", "real_404": "Crawlability"}
    for f in site.get("files") or []:
        if not f["found"]:
            issues.append({"code": f"missing_{f['key']}", "area": AREA.get(f["key"], "Crawlability"), "level": LEVEL.get(f["key"], "info"), "title": f"{f['label']} not found", "fix": f["fix"]})
    pages = site.get("pages", [])
    if pages and not any("LocalBusiness" in t or t in ("Dentist", "MedicalClinic", "Restaurant", "Store") for p in pages for t in p["schema_types"]):
        issues.append({"code": "no_localbusiness_schema", "area": "Structured data", "level": "serious", "title": "No LocalBusiness schema on the site", "fix": "Add LocalBusiness JSON-LD to the home and contact pages."})
    def _own(p: dict) -> bool:  # a page that is noindex, or whose canonical names another address, is not competing with it: Google shows the canonical one
        if p.get("noindex") or is_filter_view(p["url"]):
            return False
        c = (p.get("canonical") or "").split("#")[0].rstrip("/").lower()
        return not c or c == p["url"].split("#")[0].rstrip("/").lower()  # with its query string: /products/?category=x is not /products/
    pages_own = [p for p in pages if _own(p)]
    titles = [p["title"] for p in pages_own if p["title"]]
    dupes = {t for t in titles if titles.count(t) > 1}
    if dupes:
        issues.append({"code": "duplicate_titles", "area": "On-page", "level": "warning", "title": f"{len(dupes)} duplicate page titles", "fix": "Give every page a unique title.",
                       "titles": sorted(dupes)[:10], "pages": [p["url"] for p in pages_own if p["title"] in dupes][:20]})
    weight = {"critical": 12, "serious": 6, "warning": 2, "info": 0.5}
    site_penalty = sum(weight.get(i["level"], 1) for i in issues)
    page_found = [page_issues(p) for p in pages]
    for p, found in zip(pages, page_found):
        p["issues"] = found  # kept with the page, so the UI shows each page's own problems
        issues += found
    # Page problems are averaged over the pages, so a big site isn't punished for its size.
    page_penalty = (sum(weight.get(i["level"], 1) for found in page_found for i in found) / len(pages)) * 4 if pages else 0
    score = max(0, min(100, round(100 - site_penalty - page_penalty))) if pages else 0
    return score, issues
