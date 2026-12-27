"""The look and structure of the live site, read from its own pages and style sheets (no AI, nothing guessed, nothing changed on the site).

Theme: the colours, fonts and framework the pages really use. Layout: the landmarks and the order of sections on a sample of pages (hero, cards, text, FAQ, call to action, form),
the call-to-action wording the site already uses, and the parts most pages have that one page lacks. Later steps use it so content added to a page matches the page's own pattern.
Kept on the project as seo_autopilot["site_layout"].
"""
from __future__ import annotations

import re
from collections import Counter
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup

from .net import site_client

SAMPLE_PAGES = 8
MAX_CSS_BYTES = 400_000
_HEX = re.compile(r"#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b")
_RGB = re.compile(r"rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})")
_FONT = re.compile(r"font-family\s*:\s*([^;}{]+)", re.I)
_VAR = re.compile(r"(--[a-z0-9-]*(?:primary|secondary|accent|brand|main|background|foreground|text)[a-z0-9-]*)\s*:\s*([^;}{]+)", re.I)
_GENERIC_FONTS = {"inherit", "initial", "unset", "sans-serif", "serif", "monospace", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "cursive", "fantasy", "-apple-system", "blinkmacsystemfont", "segoe ui", "roboto", "helvetica neue", "arial", "helvetica", "apple color emoji", "segoe ui emoji", "segoe ui symbol", "noto color emoji", "liberation mono", "menlo", "monaco", "consolas", "courier new"}
CTA_WORDS = re.compile(r"contact|call|book|get|start|request|quote|enquir|inquir|order|buy|shop|talk|schedule|free|learn more|view|explore|join|sign", re.I)


def _norm_hex(h: str) -> str:
    h = h.lower()
    return "#" + "".join(c * 2 for c in h[1:]) if len(h) == 4 else h


def _is_plain(h: str) -> bool:
    """white, black and greys carry no brand."""
    r, g, b = int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)
    return max(r, g, b) - min(r, g, b) < 24


def _theme(soup_pages: list[tuple[str, BeautifulSoup]], client) -> dict[str, Any]:
    css = ""
    sheets: list[str] = []
    for url, soup in soup_pages[:3]:
        css += "\n".join(s.get_text() for s in soup.find_all("style"))
        sheets += [urljoin(url, l["href"]) for l in soup.find_all("link", rel=lambda v: v and "stylesheet" in (v if isinstance(v, list) else [v])) if l.get("href")]
    fonts_links = [l["href"] for _, soup in soup_pages[:1] for l in soup.find_all("link", href=True) if "fonts.googleapis.com" in l["href"]]
    for sh in list(dict.fromkeys(sheets))[:6]:
        if len(css) > MAX_CSS_BYTES:
            break
        try:
            r = client.get(sh)
            if r.status_code == 200 and "text/css" in (r.headers.get("content-type") or "text/css"):
                css += "\n" + r.text[:MAX_CSS_BYTES // 2]
        except Exception:  # noqa: BLE001 -- a sheet that does not load only means fewer facts
            continue
    colours = Counter(_norm_hex(h) for h in _HEX.findall(css))
    for r_, g_, b_ in _RGB.findall(css):
        colours[f"#{int(r_):02x}{int(g_):02x}{int(b_):02x}"] += 1
    brand = [(c, n) for c, n in colours.most_common(60) if len(c) == 7 and not _is_plain(c)][:6]
    fonts: Counter = Counter()
    for m in _FONT.finditer(css):
        for f in m.group(1).split(","):
            f = f.strip().strip("'\"").strip()
            if f and f.lower() not in _GENERIC_FONTS and not f.startswith("var(") and len(f) < 40:
                fonts[f] += 1
    for href in fonts_links:  # families named in the Google Fonts link
        for fam in re.findall(r"family=([^:&]+)", href):
            fonts[fam.replace("+", " ")] += 1
    variables = {}
    for name, val in _VAR.findall(css):
        variables.setdefault(name, val.strip()[:40])
    meta_color = next((m.get("content") for _, s in soup_pages[:1] for m in s.find_all("meta", attrs={"name": "theme-color"}) if m.get("content")), None)
    html0 = str(soup_pages[0][1]) if soup_pages else ""
    framework = ("WordPress" if "wp-content" in html0 else "Next.js" if "/_next/" in html0 else "Vite/React" if re.search(r'type="module"[^>]*src="/assets/|/assets/index-', html0) else "Shopify" if "cdn.shopify.com" in html0 else None)
    tailwind = bool(re.search(r'class="[^"]*\b(?:flex|grid|px-\d|py-\d|text-(?:sm|lg|xl)|bg-\w+-\d{3})\b', html0))
    return {"colours": [{"hex": c, "uses": n} for c, n in brand], "fonts": [f for f, _ in fonts.most_common(4)], "variables": dict(list(variables.items())[:8]), "theme_color": meta_color,
            "framework": framework, "tailwind": tailwind, "stylesheets_read": len(sheets[:6])}


def _kind(sec) -> str:
    """What kind of block a section is, from what is inside it."""
    text = sec.get_text(" ", strip=True)
    words = len(text.split())
    if sec.find("form"):
        return "form"
    low = text.lower()
    heads = " ".join(h.get_text(" ", strip=True).lower() for h in sec.find_all(["h2", "h3"])[:3])
    if re.search(r"faq|frequently|questions", heads) or sec.find("details"):
        return "faq"
    kids = [c for c in sec.find_all(recursive=True) if c.name in ("article", "li") or (c.name == "div" and c.get("class"))]
    cls = Counter(tuple(c.get("class") or []) for c in sec.find_all("div", class_=True))
    if any(n >= 3 and k for k, n in cls.items()) or len(sec.find_all("article")) >= 3:
        return "cards"
    if sec.find_all("li") and len(sec.find_all("li")) >= 4:
        return "list"
    if sec.find("h1"):
        return "hero"
    links = sec.find_all("a")
    if words < 45 and links and any(CTA_WORDS.search(a.get_text(" ", strip=True)) for a in links):
        return "cta"
    if sec.find("img") and words < 120:
        return "media"
    return "text" if words >= 40 else "banner"


def _sections(soup: BeautifulSoup) -> list[dict[str, Any]]:
    root = soup.find("main") or soup.body or soup
    for t in root.find_all(["script", "style", "noscript"]):
        t.decompose()
    top = [c for c in root.find_all(recursive=False) if c.name in ("section", "div", "article", "aside")]
    while len(top) == 1:  # a single wrapper: look inside
        inner = [c for c in top[0].find_all(recursive=False) if c.name in ("section", "div", "article", "aside")]
        if not inner:
            break
        top = inner
    out = []
    for s in top[:20]:
        text = s.get_text(" ", strip=True)
        if len(text) < 2 and not s.find("img"):
            continue
        h = s.find(["h1", "h2", "h3"])
        out.append({"kind": _kind(s), "heading": (h.get_text(" ", strip=True)[:80] if h else ""), "words": len(text.split())})
    return out


def analyse_page(html: str, url: str) -> dict[str, Any]:
    soup = BeautifulSoup(html or "", "html.parser")
    ctas = []
    for a in soup.find_all(["a", "button"]):
        t = a.get_text(" ", strip=True)
        if 2 <= len(t) <= 40 and CTA_WORDS.search(t) and (a.name == "button" or re.search(r"btn|button|cta", " ".join(a.get("class") or []), re.I)):
            ctas.append(t)
    nav = soup.find("nav") or soup.find("header")
    return {"url": url, "header": bool(soup.find("header")), "nav": bool(soup.find("nav")), "main": bool(soup.find("main")), "footer": bool(soup.find("footer")),
            "nav_items": [a.get_text(" ", strip=True)[:30] for a in (nav.find_all("a") if nav else [])][:12], "sections": _sections(soup), "ctas": ctas[:8],
            "h2": len(soup.find_all("h2")), "paragraph_words": round(sum(len(p.get_text(" ", strip=True).split()) for p in soup.find_all("p")) / max(1, len(soup.find_all("p"))))}


def _signature(sections: list[dict[str, Any]]) -> str:
    out: list[str] = []
    for s in sections:
        if not out or out[-1] != s["kind"]:
            out.append(s["kind"])
    return " > ".join(out[:10])


def build(site_url: str, urls: list[str]) -> dict[str, Any]:
    """Reads the home page and a sample of the given pages. Raises nothing for a page that does not load."""
    home = site_url if site_url.startswith("http") else "https://" + site_url
    pick = [home] + [u for u in urls if u.rstrip("/") != home.rstrip("/") and "?" not in u][: SAMPLE_PAGES - 1]
    client = site_client(15)
    pages, soups = [], []
    try:
        for u in pick:
            try:
                r = client.get(u)
            except Exception:  # noqa: BLE001
                continue
            if r.status_code != 200 or "html" not in (r.headers.get("content-type") or "html"):
                continue
            soups.append((u, BeautifulSoup(r.text, "html.parser")))
            pages.append(analyse_page(r.text, u))
        theme = _theme(soups, client) if soups else {}
    finally:
        client.close()
    if not pages:
        return {}
    kinds = Counter(k for p in pages[1:] or pages for k in {s["kind"] for s in p["sections"]})
    comparable = max(1, len(pages[1:] or pages))
    common = [k for k, n in kinds.items() if n / comparable >= 0.5 and k not in ("banner", "text")]
    gaps = []
    for p in pages[1:]:
        have = {s["kind"] for s in p["sections"]}
        miss = [k for k in common if k not in have]
        if miss:
            gaps.append({"url": p["url"], "missing": miss})
    cta_words = Counter(c for p in pages for c in p["ctas"])
    nav_links = [urljoin(home, a["href"]) for a in (soups[0][1].find("nav") or soups[0][1].find("header") or soups[0][1]).find_all("a", href=True)] if soups else []
    contact = next((urlparse(u).path or "/" for u in [*nav_links, *urls] if urlparse(u).netloc.replace("www.", "") == urlparse(home).netloc.replace("www.", "") and re.search(r"contact|get-in-touch|quote|enquir|inquir|book", urlparse(u).path, re.I) and "?" not in u), None)
    cta_label = next((w for w, _ in cta_words.most_common(5) if 3 <= len(w) <= 30), None)
    para = [p["paragraph_words"] for p in pages if p["paragraph_words"]]
    return {"at": datetime.now(timezone.utc).isoformat(), "pages_read": len(pages), "theme": theme,
            "landmarks": {k: sum(1 for p in pages if p[k]) for k in ("header", "nav", "main", "footer")},
            "nav": pages[0]["nav_items"], "patterns": Counter(_signature(p["sections"]) for p in pages).most_common(4),
            "common_sections": common, "cta_wording": [w for w, _ in cta_words.most_common(5)], "cta_target": ({"label": cta_label, "path": contact} if cta_label and contact else None), "paragraph_words": round(sum(para) / len(para)) if para else None,
            "pages": [{"url": p["url"], "pattern": _signature(p["sections"]), "sections": p["sections"][:12]} for p in pages], "section_gaps": gaps[:40]}


def missing(b) -> dict[str, list[str]]:
    """path -> the section kinds most pages have that this page lacks (from the last read of the site)."""
    lay = ((getattr(b, "seo_autopilot", None) or {}).get("site_layout")) or {}
    return {(urlparse(g["url"]).path or "/").rstrip("/") or "/": list(g["missing"]) for g in lay.get("section_gaps") or []}


def cta_target(b) -> dict[str, str] | None:
    """The call-to-action wording the site already uses and the contact page it points to, both read from the live site; None when either was not found."""
    return (((getattr(b, "seo_autopilot", None) or {}).get("site_layout")) or {}).get("cta_target")


def style_brief(b) -> str:
    """One short paragraph for the prompts of the steps that write content: the site's own pattern, so what is added looks like the rest of the page."""
    lay = ((getattr(b, "seo_autopilot", None) or {}).get("site_layout")) or {}
    if not lay:
        return ""
    bits = []
    if lay.get("cta_wording"):
        bits.append("Calls to action on this site read: " + ", ".join(f'"{w}"' for w in lay["cta_wording"][:4]) + ".")
    if lay.get("paragraph_words"):
        bits.append(f"Its paragraphs are about {lay['paragraph_words']} words long.")
    if lay.get("common_sections"):
        bits.append("Its pages are built from: " + ", ".join(lay["common_sections"]) + " sections.")
    return " ".join(bits)


def record(db, b, urls: list[str]) -> dict[str, Any]:
    rep = build(b.website, urls)
    if rep:
        b.seo_autopilot = {**(b.seo_autopilot or {}), "site_layout": {**rep, "patterns": [[s, n] for s, n in rep["patterns"]]}}
        db.commit()
    return rep
