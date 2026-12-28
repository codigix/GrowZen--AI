"""The audit's extra checks: everything a full technical SEO audit looks at beyond the first twelve categories.

Three parts, all read from the live site (nothing is guessed; a check that cannot be made is shown as "not measured"):
  facts(...)         per-page facts read from the HTML the crawler already downloaded (no extra requests),
  header_facts(...)  per-page facts read from the response headers,
  probes(...)        a few site-wide requests (redirects, sitemap quality, share image size, AI files).
PAGE_CHECKS / SITE_CHECKS describe what to test with those facts; seo_categories.categorise() scores them with the rest."""
import re
from collections import Counter
from datetime import date
from typing import Any
from urllib.parse import parse_qsl, urljoin, urlparse

NEW_CATEGORIES = [("technical", "Technical SEO"), ("crawl", "Crawlability"), ("mobile", "Mobile"), ("i18n", "Internationalization"), ("legal", "Legal Compliance"),
                  ("js", "JavaScript Rendering"), ("redirects", "Redirects"), ("html", "HTML Validation")]

_GENERIC_ALT = {"image", "img", "photo", "picture", "pic", "banner", "graphic", "icon", "thumbnail", "logo", "image1", "untitled", "placeholder", "spacer"}
_FILE_ALT = re.compile(r"\.(jpe?g|png|webp|gif|svg|avif)$|^(img|dsc|dscn|image|photo|screenshot|pxl)[-_ ]?\d+", re.I)
_BAD_FILE = re.compile(r"^(img|dsc|dscn|image|photo|screenshot|untitled|picture|download|pxl|whatsapp image|banner|slide)[-_ ]?\(?\d*\)?$|^\d{6,}$|^[0-9a-f]{20,}$", re.I)
_ROLES = set("""alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img insertion link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem doc-abstract doc-acknowledgments doc-afterword doc-appendix doc-backlink doc-biblioentry doc-bibliography doc-biblioref doc-chapter doc-colophon doc-conclusion doc-cover doc-credit doc-credits doc-dedication doc-endnote doc-endnotes doc-epigraph doc-epilogue doc-errata doc-example doc-footnote doc-foreword doc-glossary doc-glossref doc-index doc-introduction doc-noteref doc-notice doc-pagebreak doc-pagelist doc-part doc-preface doc-prologue doc-pullquote doc-qna doc-subtitle doc-tip doc-toc graphics-document graphics-object graphics-symbol""".split())
_SECRETS = re.compile(r"AKIA[0-9A-Z]{16}|sk_live_[0-9a-zA-Z]{16,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|ghp_[A-Za-z0-9]{36}|xox[baprs]-[A-Za-z0-9-]{10,}")
_LIBS = {"jquery": r"jquery(?!-ui|-migrate)", "bootstrap": r"bootstrap", "react": r"react(?:\.|-dom)", "vue": r"vue(?:\.|@|/)", "lodash": r"lodash", "moment": r"moment(?:\.|-with)", "angular": r"angular(?:\.|/)", "popper": r"popper", "gsap": r"gsap|tweenmax"}
_SOCIAL = ("facebook.com", "instagram.com", "linkedin.com", "twitter.com", "x.com", "youtube.com", "pinterest.com", "threads.net", "wa.me", "t.me")
_AUTHORITY = re.compile(r"(\.gov(\.[a-z]{2})?|\.edu(\.[a-z]{2})?|\.ac\.[a-z]{2}|\.nic\.in|\.mil)$|^(www\.)?(wikipedia\.org|[a-z]{2}\.wikipedia\.org|who\.int|nih\.gov|w3\.org|schema\.org|developers\.google\.com|support\.google\.com|searchengineland\.com|moz\.com|ahrefs\.com|semrush\.com)$", re.I)
_CONSENT = re.compile(r"cookiebot|onetrust|cookieconsent|cookie-consent|cookie-notice|cookie_notice|iubenda|complianz|osano|termly|cookieyes|we use cookies|uses cookies|cookie settings|cookie preferences|accept (all )?cookies|gdpr", re.I)
_STOP = frozenset("a an and are as at be but by for from has have he her his i if in into is it its of on or our she so that the their them then there they this to was we were what when which who will with you your not can all more about also than these those just been being would could should".split())
_HEAD_OK = {"title", "meta", "link", "script", "style", "base", "noscript", "template"}


def _host(u: str) -> str:
    h = (urlparse(u).hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


def _norm(u: str) -> str:
    return (u or "").split("#")[0].rstrip("/").lower()


def _syllables(w: str) -> int:
    return max(1, len(re.findall(r"[aeiouy]+", w.lower())) - (1 if w.lower().endswith("e") and len(w) > 3 else 0))


def flesch(text: str) -> float | None:
    """Flesch reading ease (0 = very hard, 100 = very easy) of up to the first 3000 words; None for a page with too little text to judge."""
    words = re.findall(r"[A-Za-z][A-Za-z'’-]*", text or "")[:3000]
    if len(words) < 100:
        return None
    sentences = max(1, len([s for s in re.split(r"[.!?]+(?:\s|$)", text[:40000]) if len(s.split()) >= 3]))
    return round(206.835 - 1.015 * (len(words) / sentences) - 84.6 * (sum(_syllables(w) for w in words) / len(words)), 1)


def _ld_nodes(soup) -> tuple[list[dict], int]:
    """(every JSON-LD node on the page, number of JSON-LD blocks that are not valid JSON)."""
    import json
    nodes: list[dict] = []
    bad = 0
    for tag in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(tag.string or tag.get_text() or "{}")
        except (ValueError, TypeError):
            bad += 1
            continue
        stack = data if isinstance(data, list) else [data]
        while stack:
            n = stack.pop()
            if isinstance(n, dict):
                nodes.append(n)
                if isinstance(n.get("@graph"), list):
                    stack.extend(n["@graph"])
    return nodes, bad


def _types(n: dict) -> list[str]:
    t = n.get("@type")
    return [x for x in (t if isinstance(t, list) else [t]) if isinstance(x, str)]


# required (a fault) and recommended (a suggestion) fields by schema type
_REQ = {"Article": ["headline", "author", "datePublished"], "BlogPosting": ["headline", "author", "datePublished"], "NewsArticle": ["headline", "author", "datePublished"],
        "FAQPage": ["mainEntity"], "BreadcrumbList": ["itemListElement"], "Product": ["name"], "VideoObject": ["name", "thumbnailUrl", "uploadDate"], "Review": ["itemReviewed", "author"],
        "Organization": ["name"], "LocalBusiness": ["name", "address"], "WebSite": ["name"], "Person": ["name"]}
_LOCAL = {"LocalBusiness", "Dentist", "MedicalClinic", "Restaurant", "Store", "ProfessionalService", "HealthAndBeautyBusiness", "Physician", "BeautySalon", "AutoRepair", "RealEstateAgent", "LegalService", "FinancialService"}
_REC = {"Organization": ["sameAs", "contactPoint", "logo"], "LocalBusiness": ["openingHours", "geo", "priceRange", "image", "telephone"], "Article": ["image", "dateModified"], "BlogPosting": ["image", "dateModified"],
        "Product": ["offers", "image", "description"]}


def schema_problems(nodes: list[dict]) -> tuple[list[str], list[str], list[str]]:
    """(required fields missing, recommended fields missing, entities without an @id) from a page's JSON-LD."""
    req: list[str] = []
    rec: list[str] = []
    noid: list[str] = []
    for n in nodes:
        for t in _types(n):
            tt = "LocalBusiness" if t in _LOCAL else t
            miss = [f for f in _REQ.get(tt, []) if not n.get(f)]
            if tt == "Organization" and not n.get("name"):
                miss = ["name"]
            if miss:
                req.append(f"{t}: missing {', '.join(miss)}")
            miss = [f for f in _REC.get(tt, []) if not n.get(f) and not (f == "openingHours" and n.get("openingHoursSpecification"))]
            if miss:
                rec.append(f"{t}: missing {', '.join(miss)}")
            if tt in ("Organization", "LocalBusiness", "WebSite", "Person") and not n.get("@id"):
                noid.append(t)
    return req[:6], rec[:6], noid[:6]


def facts(url: str, html: str, soup, text: str) -> dict[str, Any]:
    """Per-page facts for the extra checks. Pure; one pass over the already-parsed page."""
    f: dict[str, Any] = {}
    page_host, https = _host(url), url.startswith("https")
    head = soup.find("head")
    title = soup.title.get_text(strip=True) if soup.title else ""
    h1 = soup.find("h1")
    h1t = h1.get_text(" ", strip=True) if h1 else ""
    md = soup.find("meta", attrs={"name": re.compile("^description$", re.I)})
    desc = (md.get("content") or "").strip() if md else ""
    # ---- canonical and robots
    canons = soup.find_all("link", rel=lambda v: v and "canonical" in (v if isinstance(v, list) else [v]))
    can = urljoin(url, canons[0].get("href") or "") if canons and canons[0].get("href") else ""
    f["canonical_url"] = can
    f["canonical_count"] = len(canons)
    f["canonical_conflict"] = len({c.get("href") for c in canons}) > 1
    f["canonical_in_body"] = bool(head) and any(c.find_parent("head") is None for c in canons)
    f["canonical_scheme_mismatch"] = bool(can) and urlparse(can).scheme != urlparse(url).scheme
    f["canonical_other_host"] = bool(can) and _host(can) != page_host
    f["canonical_fragment"] = bool(canons) and "#" in (canons[0].get("href") or "")
    rm = soup.find("meta", attrs={"name": re.compile("^robots$", re.I)})
    rc = (rm.get("content") or "").lower() if rm else ""
    f["robots_nosnippet"] = "nosnippet" in rc
    f["robots_obsolete"] = bool(re.search(r"noodp|noydir", rc))
    f["unavailable_after"] = (re.search(r"unavailable_after:\s*([^,]+)", rc) or [None, ""])[1].strip()
    f["title_eq_h1"] = bool(title and h1t and title.lower() == h1t.lower())
    f["title_eq_desc"] = bool(title and desc and title.lower() == desc.lower())
    # ---- technical
    low = f"{title} {h1t}".lower()
    f["soft_404"] = bool(re.search(r"\b404\b|not found|page (can.?t|cannot|could not) be found|no longer available", low))
    f["empty_html"] = not text.strip()
    f["gtm_ids"] = sorted(set(re.findall(r"GTM-[A-Z0-9]{4,8}", html)))[:5]
    f["ga_ids"] = sorted(set(re.findall(r"\b(G-[A-Z0-9]{8,12}|UA-\d{4,10}-\d{1,3})\b", html)))[:5]
    # ---- performance
    f["dom_nodes"] = len(soup.find_all(True))
    f["fonts_no_swap"] = sum(1 for l in soup.find_all("link", href=True) if "fonts.googleapis.com/css" in l["href"] and "display=" not in l["href"])
    inline = [s for s in soup.find_all("script") if not s.get("src") and (s.get("type") or "text/javascript").lower() in ("text/javascript", "application/javascript", "module", "")]
    f["inline_js_bytes"] = sum(len(s.string or "") for s in inline)
    f["inline_css_bytes"] = sum(len(s.string or "") for s in soup.find_all("style"))
    f["render_blocking"] = sum(1 for s in (head.find_all("script", src=True) if head else []) if not s.has_attr("async") and not s.has_attr("defer") and (s.get("type") or "").lower() != "module")
    srcs = [s["src"] for s in soup.find_all("script", src=True)]
    f["duplicate_libs"] = sorted(k for k, rx in _LIBS.items() if len({re.sub(r"\?.*", "", x) for x in srcs if re.search(rx, x, re.I)}) > 1)
    f["source_map"] = any("sourceMappingURL=" in (s.string or "") for s in inline)
    f["svg_big"] = sum(1 for s in soup.find_all("svg") if len(s.decode_contents()) > 5000)
    f["doc_write"] = any(re.search(r"document\.write\s*\(", s.string or "") for s in inline)
    # ---- links (every anchor, not only http ones)
    ids = {t.get("id") for t in soup.find_all(id=True)} | {t.get("name") for t in soup.find_all("a", attrs={"name": True})}
    anchors = soup.find_all("a")
    mal = ws = tel = local = down = frag = onclick = nofol = blank = 0
    hosts: set[str] = set()
    authority = 0
    for a in anchors:
        raw = a.get("href")
        h = (raw or "")
        hs = h.strip()
        if not hs.lower().startswith(("tel:", "mailto:")) and ((raw is not None and h != hs) or " " in hs):
            ws += 1
        if re.match(r"^(https?:/(?!/)|https?://https?:|www\.)", hs, re.I):
            mal += 1
        if hs.lower().startswith("tel:") and not re.match(r"^tel:\+?[\d\s().-]{5,}$", hs, re.I):
            tel += 1
        if hs.lower().startswith("mailto:") and not re.match(r"^mailto:[^@\s]+@[^@\s]+\.[^@\s?]+", hs, re.I):
            tel += 1
        if re.match(r"^(file:|https?://(localhost|127\.|0\.0\.0\.0|192\.168\.|10\.))", hs, re.I):
            local += 1
        full = urljoin(url, hs) if hs and not hs.startswith(("#", "javascript:", "mailto:", "tel:")) else ""
        if full.startswith("http"):
            hh = _host(full)
            internal = hh == page_host
            if internal and https and hs.lower().startswith("http://"):
                down += 1
            if internal and "nofollow" in " ".join(a.get("rel") or []).lower():
                nofol += 1
            if not internal:
                if any(hh == s or hh.endswith("." + s) for s in _SOCIAL):
                    hosts.add(hh)
                if _AUTHORITY.search(hh):
                    authority += 1
                if a.get("target") == "_blank" and not ({"noopener", "noreferrer"} & set(a.get("rel") or [])):
                    blank += 1
        m = re.match(r"^#([^\s!/]+)$", hs)
        if m and m.group(1) not in ids and m.group(1) not in ("top", "0"):
            frag += 1
        if (not hs or hs in ("#",) or hs.lower().startswith("javascript:")) and re.search(r"location|window\.open", a.get("onclick") or ""):
            onclick += 1
    f.update(href_malformed=mal, href_whitespace=ws, href_contact_invalid=tel, href_local=local, href_downgrade=down, href_fragment_broken=frag, href_onclick=onclick,
             internal_nofollow=nofol, blank_no_rel=blank, social_hosts=sorted(hosts), authority_links=authority)
    f["onclick_nav"] = onclick + sum(1 for t in soup.find_all(attrs={"onclick": True}) if t.name != "a" and re.search(r"location\s*[.=]|window\.open", t.get("onclick") or ""))
    # ---- images
    poor_alt = bad_name = 0
    for i in soup.find_all("img"):
        alt = (i.get("alt") or "").strip()
        if alt and (alt.lower() in _GENERIC_ALT or _FILE_ALT.search(alt) or len(alt) > 125):
            poor_alt += 1
        src = (i.get("src") or "")
        if src and not src.startswith("data:"):
            base = re.sub(r"\.[a-z0-9]{3,4}$", "", urlparse(src).path.rsplit("/", 1)[-1], flags=re.I)
            if base and _BAD_FILE.match(base):
                bad_name += 1
    f["alt_poor"], f["filename_poor"] = poor_alt, bad_name
    f["picture_invalid"] = sum(1 for p in soup.find_all("picture") if not p.find("img"))
    # ---- security in the page
    f["secrets"] = bool(_SECRETS.search(html))
    f["sri_missing"] = sum(1 for t in [*soup.find_all("script", src=True), *soup.find_all("link", rel=lambda v: v and "stylesheet" in (v if isinstance(v, list) else [v]), href=True)]
                           if _host(urljoin(url, t.get("src") or t.get("href"))) not in ("", page_host) and not t.get("integrity")
                           and not re.search(r"googleapis|gstatic|googletagmanager|google-analytics|doubleclick|facebook|clarity\.ms|hotjar", t.get("src") or t.get("href") or ""))
    f["form_insecure"] = sum(1 for fm in soup.find_all("form", action=True) if https and (fm["action"] or "").lower().startswith("http://"))
    f["password_http"] = (not https) and bool(soup.find("input", type="password"))
    f["protocol_relative"] = sum(1 for t in soup.find_all(["script", "link", "img", "iframe"]) if (t.get("src") or t.get("href") or "").startswith("//"))
    f["paste_blocked"] = sum(1 for t in soup.find_all(["input", "textarea"], attrs={"onpaste": True}) if re.search(r"return false|preventDefault", t.get("onpaste") or ""))
    # ---- accessibility
    f["list_bad"] = sum(1 for li in soup.find_all("li") if li.parent is not None and li.parent.name not in ("ul", "ol", "menu")) + sum(1 for l in soup.find_all(["ul", "ol"]) for c in l.find_all(recursive=False) if c.name not in ("li", "script", "template"))
    first = [a for a in anchors[:10]]
    f["skip_link"] = any((a.get("href") or "").startswith("#") and len(a.get("href") or "") > 1 and re.search(r"skip|jump to|main content", f"{a.get_text(' ', strip=True)} {' '.join(a.get('class') or [])}", re.I) for a in first)
    navs = soup.find_all("nav")
    f["nav_unlabelled"] = sum(1 for n in navs if not (n.get("aria-label") or n.get("aria-labelledby"))) if len(navs) > 1 else 0
    f["main_landmark"] = bool(soup.find("main") or soup.find(attrs={"role": "main"}))
    mism = 0
    for t in soup.find_all(["a", "button"], attrs={"aria-label": True}):
        vis = t.get_text(" ", strip=True).lower()
        if len(vis) >= 3 and vis[:60] not in (t.get("aria-label") or "").lower():
            mism += 1
    f["name_mismatch"] = mism
    f["autocomplete_missing"] = sum(1 for i in soup.find_all("input") if (i.get("type") or "").lower() in ("email", "tel") and not i.get("autocomplete"))
    cnt = Counter(t.get("id") for t in soup.find_all(id=True))
    f["dup_ids"] = sum(1 for _k, v in cnt.items() if v > 1)
    f["tabindex_positive"] = sum(1 for t in soup.find_all(attrs={"tabindex": True}) if re.match(r"^[1-9]\d*$", (t.get("tabindex") or "").strip()))
    f["bad_roles"] = sum(1 for t in soup.find_all(attrs={"role": True}) if any(r not in _ROLES for r in (t.get("role") or "").lower().split()))
    f["aria_hidden_focus"] = sum(1 for t in soup.find_all(attrs={"aria-hidden": "true"}) if (t.name in ("button", "select", "textarea") or (t.name == "a" and t.get("href")) or (t.name == "input" and (t.get("type") or "") != "hidden")) and (t.get("tabindex") or "") != "-1")
    body = soup.find("body")
    f["aria_hidden_body"] = bool(body and (body.get("aria-hidden") or "").lower() == "true")
    f["table_no_headers"] = sum(1 for t in soup.find_all("table") if (t.get("role") or "") not in ("presentation", "none") and not t.find("th"))
    f["video_no_captions"] = sum(1 for v in soup.find_all("video") if not v.find("track", attrs={"kind": re.compile("captions|subtitles", re.I)}))
    vp = soup.find_all("meta", attrs={"name": re.compile("^viewport$", re.I)})
    vc = " ".join((v.get("content") or "").lower() for v in vp)
    f["zoom_disabled"] = bool(re.search(r"user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*(0?\.\d+|1(\.0+)?)\b", vc))
    f["imgbtn_no_alt"] = sum(1 for i in soup.find_all("input", type="image") if not (i.get("alt") or "").strip())
    f["svg_no_name"] = sum(1 for s in soup.find_all("svg", attrs={"role": "img"}) if not (s.find("title") or s.get("aria-label") or s.get("aria-labelledby")))
    f["empty_headings"] = sum(1 for h in soup.find_all(re.compile(r"^h[1-6]$")) if not h.get_text(strip=True) and not h.find("img", alt=True))
    ht = soup.find("html")
    lang = (ht.get("lang") or "").strip() if ht else ""
    f["lang_invalid"] = bool(lang) and not re.match(r"^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$", lang)
    xl = (ht.get("xml:lang") or "").strip() if ht else ""
    f["lang_mismatch"] = bool(lang and xl and lang.lower().split("-")[0] != xl.lower().split("-")[0])
    # ---- content
    f["flesch"] = flesch(text)
    heads = [h.get_text(" ", strip=True).lower() for h in soup.find_all(re.compile(r"^h[1-6]$")) if h.get_text(strip=True)]
    f["dup_headings"] = sum(1 for _k, v in Counter(heads).items() if v > 1)
    toks = [w for w in re.findall(r"[a-z][a-z'’-]{2,}", text.lower())]
    if len(toks) >= 200:
        top, n = Counter(w for w in toks if w not in _STOP).most_common(1)[0]
        f["top_word"], f["top_word_share"] = top, round(n / len(toks), 3)
    f["mojibake"] = bool(re.search(r"Ã[\x80-\xbf]|â€[™œ\x9c\x9d\x93\x94¦]|Â[\xa0-\xbf]", text))
    f["unrendered_markup"] = bool(re.search(r"\{\{[^}]{1,60}\}\}|\{%[^%]{1,60}%\}|<\?php|\[(?:vc_|et_pb_|contact-form-7|gallery|caption)[^\]]*\]", text))
    f["placeholder_text"] = bool(re.search(r"lorem ipsum|dolor sit amet|your (text|content|title) here|placeholder text|sample page", text, re.I))
    yrs = [int(b or a) for a, b in re.findall(r"(?:©|&copy;|copyright)\s*(?:\(c\))?\s*(\d{4})(?:\s*[-–]\s*(\d{4}))?", text, re.I)]
    f["copyright_year"] = max(yrs) if yrs else None
    # ---- social
    f["og_dup"] = len(soup.find_all("meta", attrs={"property": "og:title"})) > 1
    f["twitter_image"] = bool(soup.find("meta", attrs={"name": "twitter:image"}))
    ou = soup.find("meta", attrs={"property": "og:url"})
    f["og_url_mismatch"] = bool(ou and can and ou.get("content") and _norm(urljoin(url, ou["content"])) != _norm(can))
    f["social_tags"] = {(m.get("property") or m.get("name")): (m.get("content") or "")[:300] for m in soup.find_all("meta") if re.match(r"^(og:|twitter:)", (m.get("property") or m.get("name") or ""), re.I)}
    f["geo_meta"] = bool(soup.find("meta", attrs={"name": re.compile(r"^(geo\.(region|placename|position)|ICBM)$", re.I)}))
    # ---- structured data
    nodes, bad = _ld_nodes(soup)
    req, rec, noid = schema_problems(nodes)
    f.update(jsonld_invalid=bad, schema_required_missing=req, schema_recommended_missing=rec, schema_no_id=noid,
             schema_address=any(("address" in n and n["address"]) or "PostalAddress" in _types(n) for n in nodes) or bool(soup.find("address")),
             schema_sameas=any(n.get("sameAs") for n in nodes if set(_types(n)) & ({"Organization"} | _LOCAL)))
    f["schema_noindex"] = bool(nodes) and "noindex" in rc
    # ---- mobile
    f["viewport_count"] = len(vp)
    f["viewport_fixed"] = bool(re.search(r"width\s*=\s*\d{3,}", vc))
    f["image_map"] = bool(soup.find("map") or soup.find(attrs={"usemap": True}))
    f["small_font"] = sum(1 for m in re.findall(r"font-size\s*:\s*(\d+(?:\.\d+)?)px", " ".join(t.get("style") or "" for t in soup.find_all(style=True))) if float(m) < 12)
    f["mobile_alt"] = bool(soup.find("link", attrs={"rel": "alternate", "media": re.compile("handheld|max-width", re.I)}))
    # ---- international and redirects
    alts = []
    for l in soup.find_all("link", rel=lambda v: v and "alternate" in (v if isinstance(v, list) else [v]), hreflang=True)[:40]:
        alts.append({"lang": (l.get("hreflang") or "").strip(), "href": (l.get("href") or "").strip()})
    f["hreflang_links"] = alts
    f["meta_refresh"] = bool(soup.find("meta", attrs={"http-equiv": re.compile("^refresh$", re.I)}))
    f["rel_pagination"] = bool(soup.find("link", rel=lambda v: v and any(x in ("next", "prev") for x in (v if isinstance(v, list) else [v]))))
    f["consent_banner"] = bool(_CONSENT.search(html[:400000]))
    f["tracking"] = bool(f["gtm_ids"] or f["ga_ids"] or re.search(r"fbq\(|connect\.facebook\.net|hotjar|clarity\.ms|googleadservices|doubleclick", html))
    # ---- HTML validity
    f["doctype"] = bool(re.search(r"^\s*(<!--.*?-->\s*)*<!doctype", html or "", re.I | re.S))
    f["charset"] = bool(soup.find("meta", charset=True) or soup.find("meta", attrs={"http-equiv": re.compile("content-type", re.I)}))
    f["head_count"] = len(re.findall(r"<head[\s>]", html or "", re.I))
    heads_t = head.find_all("title") if head else []
    f["title_count"] = len(heads_t)
    f["title_outside_head"] = bool(soup.title and head and soup.title.find_parent("head") is None)
    f["meta_desc_count"] = len(soup.find_all("meta", attrs={"name": re.compile("^description$", re.I)}))
    f["head_invalid"] = sum(1 for c in head.find_all(recursive=False) if c.name not in _HEAD_OK) if head else 0
    bases = soup.find_all("base")
    f["base_invalid"] = bool(bases) and (len(bases) > 1 or not re.match(r"^(https?://|/)", (bases[0].get("href") or "").strip()))
    return f


def header_facts(r) -> dict[str, Any]:
    """Per-page facts from the response headers (an httpx response): the extra security headers, disclosure, compression, cookies, canonical Link header, redirects."""
    h = r.headers
    url = str(r.url)
    https = url.startswith("https")
    out: dict[str, Any] = {}
    srv = (h.get("server") or "")
    out["disclosure"] = (srv if re.search(r"\d+\.\d+", srv) else "") or (f"x-powered-by: {h.get('x-powered-by')}" if h.get("x-powered-by") else "") or (f"x-generator: {h.get('x-generator')}" if h.get("x-generator") else "")
    out["encoding"] = (h.get("content-encoding") or "").lower()
    out["hx"] = {"coop": bool(h.get("cross-origin-opener-policy")), "permissions": bool(h.get("permissions-policy") or h.get("feature-policy")), "xfo": bool(h.get("x-frame-options"))}
    link = ", ".join(h.get_list("link")) if hasattr(h, "get_list") else (h.get("link") or "")
    m = re.search(r"<([^>]+)>\s*;[^,]*rel=\"?canonical\"?", link, re.I)
    out["link_canonical"] = urljoin(url, m.group(1)) if m else ""
    out["x_robots"] = (h.get("x-robots-tag") or "").lower()
    out["refresh_header"] = bool(h.get("refresh"))
    ct = (h.get("content-type") or "").lower()
    out["content_type"] = ct
    cookies = h.get_list("set-cookie") if hasattr(h, "get_list") else []
    out["cookies"] = {"count": len(cookies),
                      "no_secure": sum(1 for c in cookies if https and "secure" not in c.lower()), "no_httponly": sum(1 for c in cookies if "httponly" not in c.lower()),
                      "no_samesite": sum(1 for c in cookies if "samesite" not in c.lower()),
                      "long": sum(1 for c in cookies if (mm := re.search(r"max-age=(\d+)", c, re.I)) and int(mm.group(1)) > 400 * 86400)}
    out["redirects"] = [{"status": x.status_code, "to": str(x.headers.get("location") or "")[:200]} for x in (r.history or [])]
    return out


PAGE_CHECKS: list[tuple] = []  # (cat, id, name, label, weight, applies, fails, why, where, target, fix)
SITE_CHECKS: list[tuple] = []  # (cat, id, name, label, weight, ok(site, pages) -> True/False/None, why, where, target, fix)


def _pc(cat, cid, name, label, weight, fails, why, where, target, fix, applies=None):
    PAGE_CHECKS.append((cat, cid, name, label, weight, applies, fails, why, where, target, fix))


def _sc(cat, cid, name, label, weight, ok, why, where, target, fix):
    SITE_CHECKS.append((cat, cid, name, label, weight, ok, why, where, target, fix))


def _inner(p):
    return (urlparse(p["url"]).path or "/") not in ("/", "")


def _article(p):
    return _inner(p) and p.get("word_count", 0) >= 500


def _slug(p):
    return urlparse(p["url"]).path or "/"


# ---------------- core
_pc("core", "canon_scheme", "Canonical Protocol Mismatch", "have a canonical on a different protocol (http vs https)", 1, lambda p: p.get("canonical_scheme_mismatch"), "Google may treat the two protocols as two pages.", "In <head>: the canonical link, and the http-to-https redirect.", "Canonical and page use https.", "Redirect http to https and point the canonical to https.")
_pc("core", "canon_conflict", "Conflicting Canonical URLs", "name more than one canonical address", 1.5, lambda p: p.get("canonical_conflict") or p.get("canonical_count", 0) > 1, "Google ignores a canonical when the page names several.", "In <head>: the <link rel=\"canonical\"> tags (a plugin and the theme may both add one).", "Exactly one canonical.", "Keep one canonical tag.")
_pc("core", "canon_body", "Canonical Outside Head", "have the canonical tag outside the <head>", 1, lambda p: p.get("canonical_in_body"), "Google only reads the canonical in the head.", "The page template.", "The canonical is inside <head>.", "Move the canonical link into <head>.")
_pc("core", "canon_host", "Canonical on Another Host", "point their canonical to another website", 2, lambda p: p.get("canonical_other_host"), "The page tells Google that another website is the original.", "In <head>: the canonical link.", "A canonical on the same website.", "Point the canonical to this site's own address.")
_pc("core", "canon_fragment", "Canonical Without Fragment", "have a #fragment in the canonical address", 0.5, lambda p: p.get("canonical_fragment"), "Fragments are ignored by Google and show a mistake.", "In <head>: the canonical link.", "No # in the canonical.", "Remove the #fragment.")
_pc("core", "canon_header", "Canonical Header Validation", "send a canonical in the HTTP header that differs from the page's canonical", 1.5, lambda p: bool(p.get("link_canonical")) and bool(p.get("canonical_url")) and _norm(p["link_canonical"]) != _norm(p["canonical_url"]), "Two different canonicals leave Google to choose.", "The server's Link header and the <head>.", "Both name the same address.", "Make the header and the tag agree, or remove one.")
_pc("core", "canon_noindex", "Canonical and Noindex Conflict", "have both a canonical and a noindex", 1, lambda p: p.get("noindex") and bool(p.get("canonical")), "Noindex says drop the page, the canonical says it matters: Google follows neither reliably.", "In <head>: meta robots and canonical.", "One clear instruction.", "Remove noindex or the canonical.")
_pc("core", "title_h1", "Title Same as H1", "use exactly the same text for title and H1", 0.5, lambda p: p.get("title_eq_h1"), "A different title and H1 let a page cover two phrasings.", "The title tag and the H1.", "Different wording in the title and the H1.", "Reword one of them.")
_pc("core", "title_desc", "Title Same as Meta Description", "use the same text for title and description", 0.5, lambda p: p.get("title_eq_desc"), "The description should add to the title.", "The title tag and meta description.", "Different text.", "Write a separate description.")
_pc("core", "robots_obsolete", "Obsolete Robots Directives", "use robots directives Google no longer reads (noodp, noydir)", 0.25, lambda p: p.get("robots_obsolete"), "They do nothing.", "In <head>: meta robots.", "Only current directives.", "Remove them.")
_pc("core", "xrobots_mismatch", "Robots Directive Mismatch", "send an X-Robots-Tag that disagrees with the meta robots tag", 1.5, lambda p: bool(p.get("x_robots")) and ("noindex" in p["x_robots"]) != bool(p.get("noindex")), "When the header and the tag disagree, the stricter one wins, often by accident.", "The server headers and meta robots.", "The same directive in both.", "Make them agree.")
_pc("core", "unavailable_after", "Unavailable-After Date", "have an unavailable_after date that has passed", 1.5, lambda p: bool(re.match(r"\d{1,2} \w{3} \d{4}|\d{4}-\d{2}-\d{2}", p.get("unavailable_after") or "")) and _past(p["unavailable_after"]), "Google drops the page from search after that date.", "Meta robots unavailable_after.", "No past date.", "Remove or update the date.")
# ---------------- technical
_pc("technical", "soft404", "Soft 404 Detection", "look like an error page but answer 200", 2, lambda p: p.get("status") == 200 and p.get("soft_404") and p.get("word_count", 0) < 300, "Google may treat them as errors and waste its visits.", "The page or the server's 404 handling.", "Missing pages answer 404.", "Return the 404 status for missing content.")
_pc("technical", "empty_html", "Empty HTML", "have no readable text at all", 2, lambda p: p.get("empty_html") and p.get("status") == 200, "Nothing for Google to read.", "The page template.", "Real text in the HTML.", "Render the content on the server.")
_pc("technical", "gtm_multi", "Multiple Google Tag Manager Containers", "load more than one Tag Manager container", 0.5, lambda p: len(p.get("gtm_ids") or []) > 1, "Duplicate containers double-count and slow the page.", "The tracking snippets.", "One container.", "Keep one container.")
_pc("technical", "ga_multi", "Multiple Google Analytics Properties", "report to more than one Analytics property", 0.5, lambda p: len(p.get("ga_ids") or []) > 1, "Duplicate tags double-count visits.", "The tracking snippets.", "One property.", "Keep one tag.")
_pc("technical", "content_type", "Content-Type Header Check", "send HTML without a charset in the Content-Type header", 0.25, lambda p: bool(p.get("content_type")) and "html" in p["content_type"] and "charset" not in p["content_type"] and not p.get("charset"), "Browsers guess the character set.", "The server headers or a <meta charset>.", "A declared charset.", "Add a charset.")
# ---------------- performance
_pc("performance", "dom", "DOM Size", "have a very large page structure (over 1,500 elements)", 1.5, lambda p: p.get("dom_nodes", 0) > 1500, "A big DOM slows rendering and memory use, mostly on phones.", "The page template and repeated blocks.", "Under 1,500 elements.", "Remove unused wrappers; load long lists in parts.")
_pc("performance", "font_swap", "Font Loading", "load Google Fonts without display=swap", 1, lambda p: p.get("fonts_no_swap", 0) > 0, "Text stays invisible until the font arrives.", "The Google Fonts link.", "&display=swap on every font link.", "Add &display=swap.")
_pc("performance", "brotli", "Brotli Compression", "use gzip but not Brotli", 0.3, lambda p: p.get("encoding") == "gzip", "Brotli is 15 to 20 % smaller than gzip.", "The web server or CDN.", "Brotli.", "Turn on Brotli.")
_pc("performance", "inline_js", "Inline JS Size", "carry over 50 KB of inline JavaScript", 0.5, lambda p: p.get("inline_js_bytes", 0) > 50_000, "Inline code cannot be cached.", "The page template.", "Under 50 KB inline.", "Move scripts into cached files.")
_pc("performance", "inline_css", "Inline CSS Size", "carry over 50 KB of inline CSS", 0.5, lambda p: p.get("inline_css_bytes", 0) > 50_000, "Inline styles cannot be cached.", "The page template.", "Under 50 KB inline.", "Move styles into a cached file.")
_pc("performance", "blocking", "Render-Blocking Resources", "load scripts in the head that block the first paint", 1, lambda p: p.get("render_blocking", 0) > 0, "The page shows nothing until those scripts finish.", "Script tags in <head>.", "async or defer on head scripts.", "Add defer or async.")
_pc("performance", "dup_libs", "Duplicate JavaScript Libraries", "load the same JavaScript library twice", 1, lambda p: bool(p.get("duplicate_libs")), "The visitor downloads the same code twice.", "The script tags.", "One copy of each library.", "Remove the duplicate.")
_pc("performance", "sourcemap", "Exposed Source Maps", "expose a source map in inline code", 0.25, lambda p: p.get("source_map"), "It publishes your original source.", "The build settings.", "No source map in production.", "Disable source maps in production builds.")
_pc("images", "svg_big", "Inline SVG Size", "have large inline SVGs (over 5 KB)", 0.5, lambda p: p.get("svg_big", 0) > 0, "Inline SVGs add to every page load and cannot be cached.", "The page template.", "SVGs over 5 KB in their own file.", "Move large SVGs to files.")
# ---------------- links
_pc("links", "href_malformed", "Malformed Link Addresses", "have malformed link addresses", 2, lambda p: p.get("href_malformed", 0) > 0, "These links go nowhere.", "The links in the page.", "Every link is a valid address.", "Fix the addresses (https://, not https:/ or www.).")
_pc("links", "href_ws", "No Whitespace in Hrefs", "have spaces in link addresses", 0.5, lambda p: p.get("href_whitespace", 0) > 0, "Some crawlers read the address wrongly.", "The links in the page.", "No spaces.", "Trim the addresses.")
_pc("links", "href_contact", "Valid Tel & Mailto Links", "have invalid phone or email links", 1, lambda p: p.get("href_contact_invalid", 0) > 0, "Tapping them does nothing.", "tel: and mailto: links.", "Valid tel:+91... and mailto:name@site links.", "Fix them.")
_pc("links", "href_local", "No Localhost Links", "link to localhost or a local file", 2, lambda p: p.get("href_local", 0) > 0, "They only work on the developer's machine.", "The links in the page.", "No local addresses.", "Replace them with the live address.")
_pc("links", "href_down", "No HTTPS Downgrade Links", "link to the http version of their own pages", 1, lambda p: p.get("href_downgrade", 0) > 0, "Each click goes through a redirect.", "The internal links.", "Every internal link is https.", "Change http:// to https://.")
_pc("links", "href_frag", "No Broken Fragment Links", "have #links to a place that is not on the page", 0.5, lambda p: p.get("href_fragment_broken", 0) > 0, "Visitors click and nothing happens.", "The # links and the ids on the page.", "Every #link has a target.", "Add the id or remove the link.")
_pc("links", "onclick", "No Onclick Navigation", "navigate with onclick instead of a real link", 1, lambda p: p.get("onclick_nav", 0) > 0, "Google does not follow onclick navigation.", "Elements with onclick=location.", "Real <a href> links.", "Use real links.")
_pc("links", "nofollow_int", "Nofollow On Internal Links", "mark internal links nofollow", 0.5, lambda p: p.get("internal_nofollow", 0) > 0, "It wastes your own ranking strength.", "The internal links.", "No nofollow on internal links.", "Remove rel=nofollow.")
# ---------------- images
_pc("images", "alt_quality", "Image Alt Text Quality", "have image alt text that is a filename, generic or too long", 1, lambda p: p.get("alt_poor", 0) > 0, "Alt text like \"image\" or \"IMG_123.jpg\" tells nobody anything.", "Each image's alt attribute.", "A short description (under 125 characters).", "Describe the image in a few words.")
_pc("images", "filename", "Image Filename Quality", "use meaningless image filenames (IMG_1234, hashes)", 0.5, lambda p: p.get("filename_poor", 0) > 0, "Filenames are a small image-search signal.", "The image files.", "Descriptive hyphenated names.", "Rename images when you upload them.")
_pc("images", "picture", "Picture Element Validation", "have a <picture> without an <img>", 1, lambda p: p.get("picture_invalid", 0) > 0, "Without the <img> the picture does not show.", "The <picture> elements.", "An <img> inside every <picture>.", "Add the <img> fallback.")
# ---------------- security
_pc("security", "coop", "Cross-Origin-Opener-Policy", "do not send Cross-Origin-Opener-Policy", 0.25, lambda p: not (p.get("hx") or {}).get("coop", True), "Pages that open this one keep a reference to its window.", "Response header.", "Cross-Origin-Opener-Policy: same-origin", "Add the header.", applies=lambda p: "hx" in p)
_pc("security", "permissions", "Permissions-Policy", "do not send Permissions-Policy", 0.25, lambda p: not (p.get("hx") or {}).get("permissions", True), "It switches off browser features the site does not use.", "Response header.", "A Permissions-Policy header.", "Add the header.", applies=lambda p: "hx" in p)
_pc("security", "disclosure", "Software Version Disclosure", "show the server software and version in headers", 0.25, lambda p: bool(p.get("disclosure")), "It tells attackers which exploits to try.", "Response headers Server / X-Powered-By.", "No version numbers.", "Hide the version in the server settings.")
_pc("security", "sri", "Subresource Integrity", "load third-party files without an integrity check", 0.25, lambda p: p.get("sri_missing", 0) > 0, "A changed third-party file runs on your pages unchecked.", "Script and link tags for other websites.", "integrity= on third-party files.", "Add integrity attributes.")
_pc("security", "secrets", "Leaked Secrets", "contain what looks like a secret key", 4, lambda p: p.get("secrets"), "Anyone can read keys in the page source.", "The page source.", "No private keys in the page.", "Remove the key and replace it.")
_pc("security", "form_http", "Form HTTPS", "have a form that submits over http", 3, lambda p: p.get("form_insecure", 0) > 0, "The data is sent unprotected.", "The form's action.", "https actions.", "Change the form action to https.")
_pc("security", "pw_http", "Password Input on HTTP", "ask for a password on an http page", 4, lambda p: p.get("password_http"), "Passwords can be read on the network.", "The page address.", "Password fields only on https.", "Serve the page over https.")
_pc("security", "proto_rel", "Protocol-Relative URLs", "load files with // addresses", 0.25, lambda p: p.get("protocol_relative", 0) > 0, "An old pattern; use https.", "The src and href attributes.", "https:// addresses.", "Write https://.")
_pc("security", "paste", "Inputs Allow Pasting", "block pasting into form fields", 1, lambda p: p.get("paste_blocked", 0) > 0, "It stops password managers and hurts accessibility.", "The inputs' onpaste.", "Pasting allowed.", "Remove the paste block.")
_pc("security", "blank", "External Link Security", "open outside links in a new tab without rel=noopener", 0.25, lambda p: p.get("blank_no_rel", 0) > 0, "The new tab can reach back into your page.", "Links with target=_blank.", "rel=\"noopener noreferrer\".", "Add rel=\"noopener noreferrer\".")
_pc("security", "cookie_flags", "Cookie Security Flags", "set cookies without Secure, HttpOnly or SameSite", 0.5, lambda p: bool((p.get("cookies") or {}).get("count")) and ((p["cookies"].get("no_secure") or p["cookies"].get("no_httponly") or p["cookies"].get("no_samesite"))), "Unprotected cookies can be stolen or sent from other sites.", "The Set-Cookie headers.", "Secure; HttpOnly; SameSite on every cookie.", "Set the flags.")
_pc("security", "cookie_life", "Cookie Lifetime", "set cookies that live over 400 days", 0.25, lambda p: bool((p.get("cookies") or {}).get("long")), "Browsers cap cookies at 400 days.", "The Set-Cookie headers.", "Under 400 days.", "Shorten the lifetime.")
# ---------------- crawlability / structured data
_pc("crawl", "schema_noindex", "Schema + Noindex Conflict", "have structured data on a noindex page", 0.5, lambda p: p.get("schema_noindex"), "The markup cannot be used on a page kept out of search.", "Meta robots and JSON-LD.", "No markup on noindex pages.", "Remove one of them.")
_pc("crawl", "pagination", "Pagination Canonical", "are part of a paginated set but canonical to another page", 1, lambda p: p.get("canonical_url") and _norm(p["canonical_url"]) != _norm(p["url"]), "Pages 2, 3... should canonical to themselves.", "The paginated page's canonical.", "A self-canonical.", "Point the canonical to the page itself.", applies=lambda p: p.get("rel_pagination"))
_pc("structured", "jsonld_valid", "Structured Data Valid JSON", "have JSON-LD that is not valid JSON", 3, lambda p: p.get("jsonld_invalid", 0) > 0, "Google ignores the whole block.", "The JSON-LD script.", "Valid JSON.", "Fix the syntax (commas, quotes).")
_pc("structured", "schema_req", "Structured Data Required Fields", "have structured data missing required fields", 2, lambda p: bool(p.get("schema_required_missing")), "Google ignores markup with missing required fields.", "The JSON-LD of the page.", "Every required field filled.", "Add the missing fields.")
_pc("structured", "schema_rec", "Recommended Schema Fields", "have structured data missing recommended fields", 0.5, lambda p: bool(p.get("schema_recommended_missing")), "More fields make richer results.", "The JSON-LD of the page.", "The recommended fields where they apply.", "Add the fields that apply.")
_pc("structured", "schema_id", "Schema Entity @id", "have business or site entities without an @id", 0.5, lambda p: bool(p.get("schema_no_id")), "A stable @id lets Google join the entity across pages.", "The JSON-LD of the page.", "An absolute @id such as https://site/#organization.", "Add @id and reuse it on every page.")
# ---------------- accessibility
_pc("accessibility", "list", "List Structure", "have list items outside a list or odd children inside one", 1, lambda p: p.get("list_bad", 0) > 0, "Screen readers announce lists wrongly.", "The <ul>/<ol>/<li> markup.", "<li> only inside lists, only <li> inside lists.", "Fix the nesting.")
_pc("accessibility", "skip", "Skip Link", "have no skip link for keyboard users", 0.5, lambda p: not p.get("skip_link"), "Keyboard users must tab through the whole menu on every page.", "The top of the page template.", "A \"Skip to content\" link.", "Add a skip link to <main>.", applies=lambda p: p.get("word_count", 0) >= 100)
_pc("accessibility", "nav_label", "Landmark Regions", "have several nav landmarks and not all are labelled", 0.5, lambda p: p.get("nav_unlabelled", 0) > 0, "Screen reader users cannot tell the menus apart.", "The <nav> elements.", "aria-label on each nav.", "Label each nav.")
_pc("accessibility", "main", "Main Landmark", "have no <main> landmark", 1, lambda p: not p.get("main_landmark"), "Screen reader users cannot jump to the content.", "The page template.", "One <main>.", "Wrap the content in <main>.", applies=lambda p: p.get("word_count", 0) >= 100)
_pc("accessibility", "name_label", "Accessible Name Matches Visible Label", "have controls whose accessible name leaves out their visible text", 0.5, lambda p: p.get("name_mismatch", 0) > 0, "Voice control users say what they see and it does not work.", "aria-label on links and buttons.", "The aria-label contains the visible text.", "Start the aria-label with the visible text.")
_pc("accessibility", "autocomplete", "Autocomplete Tokens", "have email or phone fields without autocomplete", 0.5, lambda p: p.get("autocomplete_missing", 0) > 0, "Browsers cannot fill them in.", "The inputs.", "autocomplete=\"email\" / \"tel\".", "Add autocomplete.")
_pc("accessibility", "dup_ids", "Unique Element IDs", "reuse the same id on several elements", 1, lambda p: p.get("dup_ids", 0) > 0, "Labels and scripts attach to the wrong element.", "The id attributes.", "Every id is unique.", "Rename the duplicates.")
_pc("accessibility", "tabindex", "No Positive Tabindex", "use tabindex above 0", 0.5, lambda p: p.get("tabindex_positive", 0) > 0, "It breaks the natural tab order.", "The tabindex attributes.", "tabindex 0 or -1 only.", "Remove positive tabindex.")
_pc("accessibility", "roles", "Valid ARIA Roles and Attributes", "use ARIA roles that do not exist", 1, lambda p: p.get("bad_roles", 0) > 0, "Assistive tools ignore them.", "The role attributes.", "Valid ARIA roles.", "Correct the roles.")
_pc("accessibility", "aria_hidden", "aria-hidden Not Over Focusable Content", "hide focusable elements with aria-hidden", 1, lambda p: p.get("aria_hidden_focus", 0) > 0, "Keyboard users reach something screen readers cannot see.", "Elements with aria-hidden.", "No focusable elements inside aria-hidden.", "Add tabindex=-1 or remove aria-hidden.")
_pc("accessibility", "aria_body", "aria-hidden on Document", "hide the whole page with aria-hidden", 3, lambda p: p.get("aria_hidden_body"), "Screen readers see an empty page.", "<body aria-hidden>.", "None.", "Remove it.")
_pc("accessibility", "table_th", "Table Headers", "have data tables without header cells", 1, lambda p: p.get("table_no_headers", 0) > 0, "Screen readers cannot say which column a cell belongs to.", "The <table> markup.", "<th> in every data table.", "Add header cells.")
_pc("accessibility", "captions", "Video Captions", "have videos without captions", 1, lambda p: p.get("video_no_captions", 0) > 0, "Deaf visitors cannot follow the video.", "The <video> elements.", "A captions track.", "Add a <track kind=\"captions\">.")
_pc("accessibility", "zoom", "Zoom Disabled", "stop visitors from zooming", 2, lambda p: p.get("zoom_disabled"), "People with low vision cannot enlarge the page.", "The viewport meta tag.", "No user-scalable=no.", "Remove it.")
_pc("accessibility", "imgbtn", "Image Button Alt Text", "have image buttons without alt text", 1.5, lambda p: p.get("imgbtn_no_alt", 0) > 0, "The button has no name.", "<input type=image>.", "An alt on each.", "Add alt.")
_pc("accessibility", "svg_name", "SVG Image Alt Text", "have SVG images without a name", 1, lambda p: p.get("svg_no_name", 0) > 0, "Screen readers skip them.", "svg role=img.", "A <title> or aria-label.", "Add one.")
_pc("accessibility", "empty_h", "Headings Contain Content", "have empty headings", 1, lambda p: p.get("empty_headings", 0) > 0, "Screen readers announce a heading with nothing in it.", "The heading tags.", "Every heading has text.", "Remove or fill them.")
_pc("accessibility", "lang_valid", "Valid Element Language Tags", "have an invalid language code", 1, lambda p: p.get("lang_invalid"), "Screen readers choose the wrong voice.", "<html lang>.", "A valid code such as en or en-IN.", "Correct the code.")
_pc("accessibility", "lang_xml", "lang and xml:lang Mismatch", "have lang and xml:lang that disagree", 0.5, lambda p: p.get("lang_mismatch"), "Assistive tools get two answers.", "<html lang xml:lang>.", "The same language.", "Make them match.")
# ---------------- content
_pc("content", "reading", "Reading Level", "are very hard to read (Flesch score under 30)", 0.5, lambda p: p.get("flesch") is not None and p["flesch"] < 30, "Hard text loses visitors.", "The page copy.", "A Flesch score of 50 or more (plain language).", "Shorter sentences and simpler words.", applies=lambda p: p.get("flesch") is not None)
_pc("content", "dup_head", "Unique Heading Content", "repeat the same heading text", 0.5, lambda p: p.get("dup_headings", 0) > 0, "Repeated headings add no information.", "The headings.", "Each heading different.", "Reword the repeats.")
_pc("content", "stuffing", "Keyword Stuffing", "repeat one word far too often", 1.5, lambda p: p.get("top_word_share", 0) > 0.06, "Repeating a word reads badly and can be penalised.", "The page copy.", "No word above 6 % of the text.", "Vary the wording.", applies=lambda p: "top_word_share" in p)
_pc("content", "mojibake", "Mojibake In Visible Text", "show broken characters (Ã©, â€™)", 2, lambda p: p.get("mojibake"), "A text-encoding mistake.", "The page content or the database encoding.", "No broken characters.", "Re-save the text as UTF-8.")
_pc("content", "unrendered", "Unrendered Markup", "show template or shortcode text", 2, lambda p: p.get("unrendered_markup"), "Visitors see {{code}} or [shortcode].", "The page content.", "None.", "Fix the template or shortcode.")
_pc("content", "placeholder", "Placeholder Text", "contain placeholder text (lorem ipsum)", 3, lambda p: p.get("placeholder_text"), "Unfinished text on a live page.", "The page content.", "None.", "Replace with real text.")
_pc("content", "copyright", "Stale Copyright Year", "show an old copyright year", 0.5, lambda p: p.get("copyright_year") is not None and p["copyright_year"] < date.today().year, "An old year looks neglected.", "The footer.", "The current year.", "Use the current year (or a script).", applies=lambda p: p.get("copyright_year") is not None)
# ---------------- social
_pc("social", "twitter_img", "Twitter Card Markup", "have no image for the X / Twitter card", 0.5, lambda p: not p.get("twitter_image") and not p.get("og_image"), "The card has no picture.", "twitter:image or og:image.", "An image tag.", "Add twitter:image.", applies=lambda p: bool(p.get("twitter_card")))
_pc("social", "og_url", "Open Graph URL Matches Canonical", "have an og:url that differs from the canonical", 0.5, lambda p: p.get("og_url_mismatch"), "Shares may be counted on the wrong address.", "og:url and the canonical.", "The same address.", "Make og:url match.")
_pc("social", "og_dup", "Social Meta Declared Once", "declare Open Graph tags more than once", 0.5, lambda p: p.get("og_dup"), "Platforms pick one at random.", "The <head> (a theme and a plugin both add tags).", "Each tag once.", "Remove the duplicates.")
# ---------------- URL structure
_pc("url", "dbl_slash", "Double Slashes in URL Path", "have // in the address path", 0.5, lambda p: "//" in _slug(p), "Duplicate addresses for the same page.", "The permalink.", "No //.", "Fix the link.")
_pc("url", "spaces", "Spaces in URL", "have a space in the address", 1, lambda p: "%20" in p["url"] or " " in p["url"], "Spaces are encoded and ugly.", "The slug.", "Hyphens.", "Use hyphens.")
_pc("url", "non_ascii", "Non-ASCII Characters in URL", "have non-English characters in the address", 0.25, lambda p: bool(re.search(r"[^\x00-\x7f]|%[Cc][2-9A-Fa-f]%", p["url"])), "They are encoded into long codes.", "The slug.", "Plain letters.", "Use plain letters in the slug.")
_pc("url", "stop_words", "URL Stop Words", "have filler words in the address (the, and, of...)", 0.25, lambda p: len([w for w in re.split(r"[-/]", _slug(p).lower()) if w in ("the", "and", "of", "a", "an", "to", "in", "for", "is", "on")]) >= 2, "Short addresses read better.", "The slug.", "Key words only.", "Shorten the slug.")
_pc("url", "repeat", "Repetitive Path Segments", "repeat a folder name in the address", 0.5, lambda p: len([s for s in _slug(p).split("/") if s]) != len({s for s in _slug(p).split("/") if s}), "/blog/blog/ is a sign of a mistake.", "The page structure.", "No repeats.", "Fix the structure.")
_pc("url", "many_params", "Excessive URL Parameters", "have more than three query parameters", 1, lambda p: len(parse_qsl(urlparse(p["url"]).query)) > 3, "Many parameters create many copies.", "The links.", "Three or fewer.", "Remove parameters.")
_pc("url", "session", "Session IDs in URL", "carry a session id in the address", 2, lambda p: any(k.lower() in ("sessionid", "phpsessid", "jsessionid", "sid", "session_id") for k, _ in parse_qsl(urlparse(p["url"]).query)), "Every visitor gets a different address.", "The server's session settings.", "Cookies, not addresses.", "Move sessions to cookies.")
_pc("url", "tracking", "Tracking Parameters in URL", "carry tracking parameters (utm_, fbclid, gclid)", 1, lambda p: any(k.lower().startswith("utm_") or k.lower() in ("fbclid", "gclid", "msclkid") for k, _ in parse_qsl(urlparse(p["url"]).query)), "Tracked links become duplicate pages.", "The links that point here.", "Clean addresses.", "Do not link to tracked addresses internally.")
_pc("url", "search", "Internal Search URL", "are internal search result pages", 1, lambda p: bool(re.search(r"[?&](s|q|search|query)=", p["url"])) or bool(re.match(r"^/search(/|$)", _slug(p).lower())), "Search result pages are thin and endless.", "The search page.", "Search results kept out of Google.", "Add noindex to search results.", applies=lambda p: True)
# ---------------- E-E-A-T
_pc("eeat", "authority", "Citations", "link to no recognised authority (.gov, .edu, standards bodies)", 0.5, lambda p: p.get("authority_links", 0) == 0, "Citing trusted sources supports the claims.", "The article text.", "At least one authoritative link.", "Cite an authoritative source.", applies=_article)
# ---------------- mobile
_pc("mobile", "vp_fixed", "Viewport Fixed Width", "fix the viewport to a width in pixels", 2, lambda p: p.get("viewport_fixed"), "The page does not adapt to the phone's width.", "The viewport meta tag.", "width=device-width", "Use width=device-width.")
_pc("mobile", "vp_multi", "Multiple Viewport Tags", "have more than one viewport tag", 1, lambda p: p.get("viewport_count", 0) > 1, "Browsers use one and ignore the rest.", "The <head>.", "One tag.", "Remove the duplicate.")
_pc("mobile", "image_map", "Image Maps", "use image maps", 0.5, lambda p: p.get("image_map"), "Image maps do not resize on phones.", "<map> elements.", "Real links.", "Replace with links.")
_pc("mobile", "small_font", "Mobile Font Size", "set text smaller than 12 px", 1, lambda p: p.get("small_font", 0) > 0, "Text under 12 px is hard to read on a phone.", "Inline font-size styles.", "12 px or larger.", "Increase the size.")
_pc("mobile", "sep_mobile", "Separate Mobile URL", "use a separate mobile address", 1, lambda p: p.get("mobile_alt"), "A second site doubles the work and splits ranking.", "The alternate media link.", "One responsive address.", "Use a responsive design.")
# ---------------- redirects, rendering, html
_pc("redirects", "meta_refresh", "No Meta Refresh Redirect", "redirect with a meta refresh tag", 1.5, lambda p: p.get("meta_refresh"), "A slow redirect that passes little ranking.", "<meta http-equiv=refresh>.", "A 301 on the server.", "Use a server redirect.")
_pc("redirects", "refresh_header", "No HTTP Refresh Header", "redirect with a Refresh header", 1.5, lambda p: p.get("refresh_header"), "A slow redirect.", "The server header.", "A 301.", "Use a 301.")
_pc("redirects", "temp", "Redirect Type", "were reached through a temporary redirect (302/307)", 1, lambda p: any(x["status"] in (302, 303, 307) for x in p.get("redirects") or []), "Temporary redirects do not pass ranking permanently.", "The redirect rule.", "301 or 308 for moved pages.", "Change the redirect to 301.", applies=lambda p: bool(p.get("redirects")))
_pc("redirects", "chain", "Redirect Chain", "were reached through more than one redirect", 1, lambda p: len(p.get("redirects") or []) > 1, "Every hop adds delay and loses strength.", "The redirect rules.", "One hop.", "Redirect straight to the final address.", applies=lambda p: bool(p.get("redirects")))
_pc("js", "doc_write", "No document.write()", "use document.write()", 1, lambda p: p.get("doc_write"), "It blocks the page and browsers may stop it.", "Inline scripts.", "None.", "Replace with normal DOM calls.")
_pc("html", "doctype", "DOCTYPE Declaration", "have no DOCTYPE", 1.5, lambda p: not p.get("doctype"), "Browsers fall back to quirks mode.", "The first line.", "<!DOCTYPE html>", "Add it.")
_pc("html", "charset", "Charset Declaration", "declare no character set", 1, lambda p: not p.get("charset") and "charset" not in (p.get("content_type") or ""), "Special characters may break.", "<meta charset=\"utf-8\">.", "UTF-8 declared.", "Add the meta tag.")
_pc("html", "head_invalid", "Valid Head Elements", "have elements in <head> that do not belong there", 1.5, lambda p: p.get("head_invalid", 0) > 0, "A stray element closes the head early and hides the tags after it from Google.", "The <head>.", "Only meta, link, script, style, title, base.", "Move them to <body>.")
_pc("html", "head_multi", "Single Head Element", "have more than one <head>", 1.5, lambda p: p.get("head_count", 0) > 1, "Tags in the second head are ignored.", "The template.", "One head.", "Merge them.")
_pc("html", "title_head", "Title Element Inside Head", "have the title outside <head>", 1.5, lambda p: p.get("title_outside_head"), "Google may not read it.", "The title tag.", "Inside <head>.", "Move it.")
_pc("html", "title_multi", "Single Title Element", "have more than one title element", 1.5, lambda p: p.get("title_count", 0) > 1, "Google picks one at random.", "The <head> (a theme and a plugin both add one).", "One title.", "Remove the extra.")
_pc("html", "desc_multi", "Single Meta Description", "have more than one meta description", 1, lambda p: p.get("meta_desc_count", 0) > 1, "Google picks one at random.", "The <head>.", "One description.", "Remove the extra.")
_pc("html", "base", "Valid Base URL", "have an invalid or repeated <base>", 1, lambda p: p.get("base_invalid"), "Every relative link resolves wrongly.", "The <base> tag.", "One valid base.", "Fix it.")
_pc("html", "size", "HTML Document Size", "are over 500 KB of HTML", 1, lambda p: p.get("html_bytes", 0) > 500_000, "Google reads only the first 2 MB, and big pages load slowly.", "The page template.", "Under 500 KB.", "Move inline code into files.")
_pc("html", "html_placeholder", "No Placeholder Text", "contain placeholder text", 1, lambda p: p.get("placeholder_text"), "Unfinished text on a live page.", "The page content.", "None.", "Replace with real text.")


def _past(text: str) -> bool:
    from datetime import datetime
    for fmt in ("%d %b %Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(text.strip()[:11].strip(), fmt).date() < date.today()
        except ValueError:
            continue
    return False


def _pages_with(pages, key):
    return [p for p in pages if p.get(key) is not None]


# ---------------- site checks (True ok, False failing, None not measured)
def _tri(site, key):
    v = site.get(key)
    return v if v is None else bool(v)


_sc("technical", "www", "WWW Redirect", "The www and non-www addresses do not redirect to one another", 2, lambda s, pg: _tri(s, "www_redirect"), "Two addresses for one site split its ranking.", "The server or DNS redirect.", "One address redirects to the other.", "Redirect www to non-www (or the reverse).")
_sc("technical", "http_redirect", "HTTP to HTTPS Redirect", "The http address does not redirect to https", 3, lambda s, pg: _tri(s, "http_redirect"), "Visitors on http stay unprotected and Google sees two sites.", "The server redirect.", "http redirects to https.", "Add a 301 from http to https.")
_sc("technical", "trailing", "Trailing Slash Consistency", "The site mixes addresses with and without a trailing slash", 1.5, lambda s, pg: _trailing_ok(s, pg), "Both forms can be indexed as duplicates.", "The permalink setting.", "One style everywhere.", "Pick one style and redirect the other.")
_sc("technical", "custom404", "Custom 404 Page", "The 404 page is bare (no links to help the visitor)", 1, lambda s, pg: _tri(s, "custom_404"), "A helpful 404 page keeps visitors on the site.", "The 404 template.", "A 404 page with navigation.", "Design a 404 page with links.")
_sc("redirects", "loop", "No Redirect Loops", "Pages end in a redirect loop or a broken redirect", 3, lambda s, pg: not any("redirect" in (b.get("error") or "").lower() and "another website" not in (b.get("error") or "") for b in (s.get("broken") or [])), "Visitors and Google never reach the page.", "The redirect rules.", "No loops.", "Fix the rule.")
_sc("redirects", "case", "URL Case Normalization", "Addresses answer in upper case as a second copy of the page", 1, lambda s, pg: _tri(s, "case_ok"), "Upper and lower case addresses become duplicates.", "The server settings.", "Upper case redirects to lower case.", "Redirect to the lower-case address.")
_sc("crawl", "sm_noindex", "Noindex in Sitemap", "The sitemap lists pages that are set to noindex", 2, lambda s, pg: not [p for p in pg if p.get("noindex") and _norm(p["url"]) in {_norm(u) for u in s.get("sitemap_urls") or []}], "The sitemap and the page say opposite things.", "The sitemap and meta robots.", "Only indexable pages in the sitemap.", "Remove them from the sitemap or noindex.")
_sc("crawl", "sm_host", "Sitemap Domain Validation", "The sitemap lists addresses on another domain", 2, lambda s, pg: _sm(s, "foreign_hosts", lambda v: v == 0), "Google ignores addresses outside the site.", "The sitemap.", "Only this site's addresses.", "Remove them.")
_sc("crawl", "sm_limit", "Sitemap URL Limit", "The sitemap is over the limit (50,000 addresses or 50 MB)", 1, lambda s, pg: _sm(s, "urls", lambda v: v <= 50000) if _sm(s, "bytes", lambda v: v <= 52_428_800) is not False else False, "Google ignores the part over the limit.", "The sitemap.", "Split into several sitemaps.", "Use a sitemap index.")
_sc("crawl", "sm_lastmod", "Sitemap lastmod Quality", "The sitemap has no (or the same) lastmod date for its pages", 1, lambda s, pg: _sm(s, "lastmod_share", lambda v: v >= 0.5) if _sm(s, "same_date", lambda v: not v) is not False else False, "Dates help Google find changed pages.", "The sitemap.", "A true lastmod on every page.", "Set lastmod to the real edit date.")
_sc("crawl", "robots_assets", "Blocked Resources", "robots.txt blocks scripts or styles", 2, lambda s, pg: _tri(s, "robots_assets_ok"), "Google cannot render the pages as visitors see them.", "/robots.txt.", "CSS and JS are crawlable.", "Remove the Disallow lines for them.")
_sc("crawl", "crawl_delay", "Crawl Delay", "robots.txt sets a crawl delay", 0.5, lambda s, pg: _tri(s, "crawl_delay_ok"), "Google ignores it and other bots slow down.", "/robots.txt.", "No Crawl-delay.", "Remove it.")
_sc("structured", "sd_valid_site", "Structured Data Present", "No page has structured data", 1, lambda s, pg: any(p.get("schema_types") for p in pg), "Markup helps Google understand the pages.", "JSON-LD.", "Schema on key pages.", "Add JSON-LD.")
_sc("social", "share_image", "Share Image Loads", "The share image is smaller than 600 x 315 or does not load", 2, lambda s, pg: _share(s), "Small images are shown as a tiny thumbnail or not at all.", "The og:image file.", "1200 x 630 JPEG or PNG under 5 MB.", "Serve a larger share image.")
_sc("social", "profiles", "Social Profile Links", "No link to a social profile on the site", 1, lambda s, pg: any(p.get("social_hosts") for p in pg), "Profiles tie the brand to its other pages.", "The header or footer.", "Links to your profiles, and sameAs in the schema.", "Add profile links.")
_sc("eeat", "address", "Physical Address", "No physical address on the site", 1.5, lambda s, pg: any(p.get("schema_address") for p in pg), "A real address is a trust signal.", "The footer or contact page and the schema.", "An address.", "Show the address and add it to the schema.")
_sc("eeat", "geo", "Geo Meta Tags", "A local business with no geo meta tag", 0.5, lambda s, pg: True if not any(set(p.get("schema_types") or []) & _LOCAL for p in pg) else any(p.get("geo_meta") for p in pg), "Geo tags help local search.", "<head> of the home page.", "geo.region and geo.placename.", "Add the tags.")
_sc("legal", "consent", "Cookie Consent", "The site uses tracking but shows no cookie consent notice", 0.5, lambda s, pg: not any(p.get("tracking") for p in pg) or any(p.get("consent_banner") for p in pg), "Many countries require consent before tracking cookies.", "A consent tool.", "A consent banner where tracking is used.", "Add a consent tool.")
_sc("js", "render_title", "Title Modified by JavaScript", "JavaScript changes the title after the page loads", 1.5, lambda s, pg: _rend(s, "title_changed"), "Google may index the first title, not the changed one.", "The scripts that set the title.", "The title is in the HTML.", "Put the title in the server HTML.")
_sc("js", "render_desc", "Meta Description Changed After Rendering", "JavaScript changes the meta description", 1, lambda s, pg: _rend(s, "desc_changed"), "Google may index the first description.", "The scripts.", "The same in the HTML.", "Put it in the server HTML.")
_sc("js", "render_h1", "H1 Modified by JavaScript", "JavaScript changes the H1", 1, lambda s, pg: _rend(s, "h1_changed"), "The H1 Google sees may differ from the visitor's.", "The scripts.", "The H1 is in the HTML.", "Put it in the server HTML.")
_sc("js", "render_canon", "Canonical Mismatch (Raw vs Rendered)", "The canonical changes after rendering", 2, lambda s, pg: _rend(s, "canonical_changed"), "Google gets two canonicals.", "The scripts.", "The same canonical.", "Put it in the server HTML.")
_sc("js", "render_robots", "Noindex/Nofollow Mismatch (Raw vs Rendered)", "Robots directives change after rendering", 3, lambda s, pg: _rend(s, "robots_changed"), "A script can switch noindex on or off.", "The scripts.", "The same directive.", "Put it in the server HTML.")
_sc("js", "render_content", "Rendered Content Dependency", "Most of the text only appears after JavaScript runs", 2, lambda s, pg: _rend(s, "content_dependent"), "Some crawlers and AI tools read only the first HTML.", "The page's rendering method.", "Text in the server HTML.", "Render on the server.")
_sc("js", "render_links", "Rendered Links Dependency", "Most links only appear after JavaScript runs", 2, lambda s, pg: _rend(s, "links_dependent"), "Crawlers that do not run JavaScript cannot follow the links.", "The menus.", "Links in the server HTML.", "Render the menus on the server.")
_sc("i18n", "hl_xdefault", "Language Alternate Same as x-default", "Hreflang is used but there is no x-default", 1, lambda s, pg: _hl(pg, "x_default"), "x-default names the page for visitors from other regions.", "The hreflang links.", "An x-default.", "Add it.")
_sc("i18n", "hl_self", "Hreflang Tags", "Hreflang does not include the page itself", 1, lambda s, pg: _hl(pg, "self"), "Each page must list itself.", "The hreflang links.", "A self-reference.", "Add it.")
_sc("i18n", "hl_relative", "Hreflang Relative URLs", "Hreflang uses relative addresses", 1, lambda s, pg: _hl(pg, "relative"), "Hreflang needs full addresses.", "The hreflang links.", "Absolute URLs.", "Use full addresses.")
_sc("i18n", "hl_return", "Hreflang Return Links", "Hreflang pages do not link back", 2, lambda s, pg: _hl_return(pg), "Google ignores one-way hreflang.", "The hreflang links of both pages.", "Return links.", "Add the return link.")
_sc("i18n", "hl_target", "Hreflang to Noindex or Broken Pages", "Hreflang points to pages that are noindex, redirected or broken", 2, lambda s, pg: _hl_target(s, pg), "The alternates cannot be shown.", "The hreflang links.", "Live indexable targets.", "Point to live pages.")
_sc("i18n", "hl_code", "Hreflang Lang Mismatch", "An hreflang code is not a valid language code", 1, lambda s, pg: _hl(pg, "code"), "Google ignores invalid codes.", "The hreflang links.", "Valid language-REGION codes.", "Correct the codes.")
_sc("geo", "agents_md", "AGENTS.md", "No AGENTS.md describing how an agent should use the site", 0.5, lambda s, pg: _file(s, "agents_md"), "A short guide for AI agents.", "/AGENTS.md.", "An AGENTS.md.", "Publish /AGENTS.md.")
_sc("geo", "mcp", "Well-Known Agent Manifest", "No MCP or agent-card manifest under .well-known", 0.25, lambda s, pg: _file(s, "agent_manifest"), "Lets agents call the site's tools; only for sites that offer them.", "/.well-known/mcp.json.", "A manifest if you offer agent tools.", "Publish it if it applies.")
_sc("geo", "markdown", "Markdown Response", "The site does not answer with a Markdown version", 0.5, lambda s, pg: _file(s, "markdown"), "An agent can read the page without the HTML.", "Accept: text/markdown, or /index.md.", "A Markdown version.", "Serve /index.md.")
_sc("geo", "ai_optout", "Content-Signal Policy", "robots.txt has no Content-Signal line stating how AI may use the content", 0.25, lambda s, pg: _tri(s, "content_signal"), "A Content-Signal line states your AI-use wishes.", "/robots.txt.", "A Content-Signal line.", "Add one if you want to state a policy.")


def _trailing_ok(s, pg):
    urls = [u for u in [*(p["url"] for p in pg), *(s.get("sitemap_urls") or [])] if (urlparse(u).path or "/") != "/" and not urlparse(u).query]
    if len(urls) < 4:
        return True
    slash = sum(1 for u in urls if urlparse(u).path.endswith("/"))
    return slash in (0, len(urls)) or min(slash, len(urls) - slash) < 2


def _sm(site, key, test):
    st = site.get("sitemap_stats")
    return None if not st or st.get(key) is None else bool(test(st[key]))


def _share(site):
    im = site.get("share_image")
    if not im or not im.get("width"):
        return None
    return im["width"] >= 600 and im["height"] >= 315


def _rend(site, key):
    r = site.get("rendered")
    return None if not r or r.get(key) is None else not r[key]


def _file(site, key):
    for f in site.get("files") or []:
        if f.get("key") == key:
            return bool(f["found"])
    return None


def _hl(pg, kind):
    bad = 0
    used = False
    for p in pg:
        links = p.get("hreflang_links") or []
        if not links:
            continue
        used = True
        langs = {l["lang"].lower() for l in links}
        if kind == "x_default" and "x-default" not in langs:
            bad += 1
        if kind == "self" and not any(_norm(l["href"]) == _norm(p["url"]) for l in links):
            bad += 1
        if kind == "relative" and any(not re.match(r"^https?://", l["href"]) for l in links):
            bad += 1
        if kind == "code" and any(l["lang"].lower() != "x-default" and not re.match(r"^[a-z]{2,3}(-[a-z]{4})?(-[a-z]{2}|-\d{3})?$", l["lang"].lower()) for l in links):
            bad += 1
    return True if not used else not bad


def _hl_return(pg):
    by = {_norm(p["url"]): p for p in pg}
    for p in pg:
        for l in p.get("hreflang_links") or []:
            t = by.get(_norm(l["href"]))
            if t is not None and t is not p and not any(_norm(x["href"]) == _norm(p["url"]) for x in t.get("hreflang_links") or []):
                return False
    return True


def _hl_target(s, pg):
    by = {_norm(p["url"]): p for p in pg}
    for p in pg:
        for l in p.get("hreflang_links") or []:
            t = by.get(_norm(l["href"]))
            if t is not None and (t.get("noindex") or (t.get("status") or 200) >= 300):
                return False
    return True


# ---------------- probes
def image_size(data: bytes) -> tuple[int, int] | None:
    """(width, height) read from the first bytes of a PNG, GIF, JPEG or WebP file; None when the format is not recognised."""
    import struct
    try:
        if data[:8] == b"\x89PNG\r\n\x1a\n":
            return struct.unpack(">II", data[16:24])
        if data[:6] in (b"GIF87a", b"GIF89a"):
            return struct.unpack("<HH", data[6:10])
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            kind = data[12:16]
            if kind == b"VP8X":
                return (int.from_bytes(data[24:27], "little") + 1, int.from_bytes(data[27:30], "little") + 1)
            if kind == b"VP8 ":
                w, h = struct.unpack("<HH", data[26:30])
                return (w & 0x3FFF, h & 0x3FFF)
            if kind == b"VP8L":
                b = int.from_bytes(data[21:25], "little")
                return ((b & 0x3FFF) + 1, ((b >> 14) & 0x3FFF) + 1)
        if data[:2] == b"\xff\xd8":
            i = 2
            while i + 9 < len(data):
                if data[i] != 0xFF:
                    i += 1
                    continue
                marker = data[i + 1]
                if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                    h, w = struct.unpack(">HH", data[i + 5:i + 9])
                    return (w, h)
                i += 2 + struct.unpack(">H", data[i + 2:i + 4])[0]
    except (struct.error, IndexError):
        return None
    return None


def robots_facts(text: str) -> dict[str, Any]:
    """Facts from robots.txt: whether it blocks scripts/styles for everyone, sets a crawl delay, or states a Content-Signal."""
    star = False
    blocked = False
    delay = False
    for raw in (text or "").splitlines():
        line = raw.split("#")[0].strip()
        m = re.match(r"(?i)^(user-agent|disallow|crawl-delay)\s*:\s*(.*)$", line)
        if not m:
            continue
        k, v = m.group(1).lower(), m.group(2).strip()
        if k == "user-agent":
            star = v == "*"
        elif star and k == "disallow" and re.search(r"\.(js|css)\b|/wp-includes|/wp-content/(themes|plugins)|^/(assets|static|_next)\b", v):
            blocked = True
        elif star and k == "crawl-delay":
            delay = True
    return {"robots_assets_ok": not blocked, "crawl_delay_ok": not delay, "content_signal": bool(re.search(r"(?im)^content-signal\s*:", text or ""))}


def sitemap_stats(texts: list[tuple[str, int]], host: str) -> dict[str, Any]:
    """Quality of the sitemap(s): [(xml text, size in bytes)] -> address count, size, share with lastmod, whether one date is on all, addresses on other domains."""
    locs: list[str] = []
    mods: list[str] = []
    size = 0
    for t, n in texts:
        size = max(size, n)
        for block in re.findall(r"<url>([\s\S]*?)</url>", t):
            m = re.search(r"<loc>\s*([^<\s]+)", block)
            if m:
                locs.append(m.group(1))
                d = re.search(r"<lastmod>\s*([^<\s]+)", block)
                if d:
                    mods.append(d.group(1)[:10])
    if not locs:
        return {}
    dates = Counter(mods)
    return {"urls": len(locs), "bytes": size, "lastmod_share": round(len(mods) / len(locs), 2),
            "same_date": len(locs) >= 10 and bool(dates) and dates.most_common(1)[0][1] / len(locs) >= 0.9,
            "foreign_hosts": sum(1 for u in locs if _host(u) != host)}


def probes(client, start: str, site: dict[str, Any], pages: list[dict[str, Any]], robots_text: str, sitemap_first: str | None) -> dict[str, Any]:
    """The few site-wide requests: www and http redirects, the 404 page, upper-case address, sitemap quality, share image size, AI files. Each is skipped on error (shown as not measured)."""
    import httpx
    out: dict[str, Any] = {}
    p0 = urlparse(start)
    host = p0.netloc

    def head(url, **kw):
        try:
            return client.get(url, follow_redirects=False, **kw)
        except httpx.HTTPError:
            return None
    alt = host[4:] if host.startswith("www.") else f"www.{host}"
    r = head(f"{p0.scheme}://{alt}/")
    if r is not None:
        loc = r.headers.get("location") or ""
        out["www_redirect"] = r.status_code in (301, 302, 307, 308) and _host(urljoin(f"{p0.scheme}://{alt}/", loc)) == _host(start)
        if r.status_code >= 500:
            out["www_redirect"] = None
    if p0.scheme == "https":
        r = head(f"http://{host}/")
        if r is not None:
            out["http_redirect"] = r.status_code in (301, 302, 307, 308) and (r.headers.get("location") or "").lower().startswith("https://")
    r = head(urljoin(start, "/growzen-no-such-page-4f9a2c"))
    if r is not None and r.status_code in (404, 410):
        out["custom_404"] = len(r.text) > 1500 and len(re.findall(r"<a\s", r.text, re.I)) >= 3
    inner = next((p for p in pages if _inner(p) and re.search(r"[a-z]", urlparse(p["url"]).path)), None)
    if inner:
        u = urlparse(inner["url"])
        r = head(u._replace(path=u.path.upper(), query="").geturl()) if u.path.upper() != u.path else None
        if r is not None:
            out["case_ok"] = r.status_code != 200
    out.update(robots_facts(robots_text) if robots_text else {"robots_assets_ok": True, "crawl_delay_ok": True, "content_signal": False})
    if sitemap_first:
        texts = []
        try:
            first = client.get(sitemap_first)
            texts.append((first.text, len(first.content)))
            kids = re.findall(r"<sitemap>[\s\S]*?<loc>\s*([^<\s]+)", first.text)[:3]
            for k in kids:
                try:
                    kr = client.get(k)
                    texts.append((kr.text, len(kr.content)))
                except httpx.HTTPError:
                    pass
        except httpx.HTTPError:
            texts = []
        st = sitemap_stats(texts, _host(start))
        if st:
            out["sitemap_stats"] = st
    home = pages[0] if pages else {}
    img = home.get("og_image")
    if img:
        try:
            ir = client.get(urljoin(start, img), headers={"Range": "bytes=0-65535"})
            size = image_size(ir.content[:65536])
            ct = (ir.headers.get("content-type") or "").lower()
            total = int((ir.headers.get("content-range") or "/0").rsplit("/", 1)[-1] or 0) or len(ir.content)
            out["share_image"] = {"url": urljoin(start, img), "width": size[0] if size else None, "height": size[1] if size else None, "bytes": total, "type": ct.split(";")[0], "status": ir.status_code}
        except (httpx.HTTPError, ValueError):
            pass
    return out
