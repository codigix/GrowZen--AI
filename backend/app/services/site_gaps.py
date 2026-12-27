"""What is missing on the site and where it belongs, from the crawl of the live pages (nothing guessed, nothing written to the site here).

Per page: the parts a page that should rank needs and does not have (one H1, sub-headings, enough text, structured data, a way to contact the business,
image descriptions, share image). Site-wide: the standard pages no crawled page or link points to (About, Contact, Services, Privacy, Terms, FAQ, Blog).
The site-wide ones are only proposals: a new page is never made without a person (the agent writes blog posts, not new page types).
The report is kept on the project (seo_autopilot["site_gaps"]); later steps and the Autopilot page read it.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

THIN_WORDS = 300
MAX_PAGES_LISTED = 150

# Which part of the autopilot acts on a gap by itself. A gap with no entry has no fixer yet: it is for a person.
HANDLED_BY = {
    "no_share_image": "Apply SEO changes (the page's head tags)",
    "no_schema": "Apply SEO changes (the page's head tags)",
    "no_internal_links": "Answers for AI search (related pages, from the page plans)",
    "no_contact": "Answers for AI search (the phone and e-mail from the profile)",
    "no_lang": "Code fixes (the language the project profile names)",
    "many_h1": "Code fixes (a second H1 in the page's own file becomes an H2)",
    "alt": "Code fixes (alt text for pictures written in the page code, 24 a run)",
    "thin": "Answers for AI search (this page is done first)",
    "no_h2": "Answers for AI search (this page is done first)",
}
CONTENT_GAPS = ("thin", "no_h2")

# (code, what is missing, where it goes)
PAGE_CHECKS = [
    ("no_h1", "No H1 heading", "The main heading at the top of the page: one H1 that says what the page is about."),
    ("many_h1", "More than one H1", "Keep one H1; make the other big headings H2."),
    ("no_h2", "No sub-headings (H2)", "Split the text into sections with H2 headings: readers, Google and AI answers all use them."),
    ("thin", f"Under {THIN_WORDS} words", "The body text: answer what a visitor to this page wants to know."),
    ("no_schema", "No structured data", "A JSON-LD block in the head that matches the page (Organization, Service, Article, FAQPage)."),
    ("no_contact", "No phone or e-mail on the page", "A contact line or button near the top and in the footer."),
    ("alt", "Images without a description", "The alt text of each image."),
    ("no_share_image", "No share image", "The og:image tag in the head: the picture shown when the link is shared."),
    ("no_lang", "No page language", "The lang attribute on the <html> tag."),
    ("no_internal_links", "Hardly any links to other pages", "Links in the text to the related service, blog post and contact pages."),
]

# standard pages: (code, label, pattern on the address path, why it matters)
STANDARD = [
    ("about", "About", r"about|who-we-are|our-story|company", "Shows who is behind the business: a trust signal for visitors and for Google (E-E-A-T)."),
    ("contact", "Contact", r"contact|get-in-touch|reach-us", "The page people and local search look for: address, phone, form."),
    ("services", "Services", r"service|solution|what-we-do|offering", "A page for what is sold, so the services can rank."),
    ("privacy", "Privacy policy", r"privacy", "Required by many ad and analytics tools and expected by visitors."),
    ("terms", "Terms", r"terms|conditions", "Sets out the rules of use; expected on any site that takes enquiries."),
    ("faq", "FAQ", r"faq|questions", "The questions customers ask, in a form AI assistants can quote."),
    ("blog", "Blog", r"blog|news|articles|insights", "Where new keywords are written for; keeps the site fresh."),
]


def _gaps_of(p: dict[str, Any]) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    h1 = p.get("h1_count")
    flags = {
        "no_h1": h1 == 0, "many_h1": (h1 or 0) > 1, "no_h2": (p.get("h2_count") or 0) == 0 and (p.get("word_count") or 0) >= 150,
        "thin": 0 < (p.get("word_count") or 0) < THIN_WORDS, "no_schema": not p.get("schema_types"), "no_contact": not p.get("mentions_contact"),
        "alt": (p.get("images_missing_alt") or 0) > 0, "no_share_image": not p.get("og_image"), "no_lang": not p.get("lang"),
        "no_internal_links": sum(1 for l in (p.get("links") or []) if l.get("internal", True) and l.get("href")) < 3 and bool(p.get("links") is not None),
    }
    for code, what, where in PAGE_CHECKS:
        if flags.get(code):
            out.append({"code": code, "what": what, "where": where, "handled_by": HANDLED_BY.get(code) or "A person: no automatic fixer yet"})
    return out


def codes_for(b) -> dict[str, set[str]]:
    """path -> the gap codes the last report found on that page."""
    rep = ((getattr(b, "seo_autopilot", None) or {}).get("site_gaps")) or {}
    return {(urlparse(r["url"]).path or "/").rstrip("/") or "/": {g["code"] for g in r["gaps"]} for r in rep.get("page_gaps") or []}


def priority(b) -> dict[str, int]:
    """path -> how many of the text gaps (thin, no sub-headings) the last report found on that page. The answers step does these pages first."""
    rep = ((getattr(b, "seo_autopilot", None) or {}).get("site_gaps")) or {}
    out: dict[str, int] = {}
    for r in rep.get("page_gaps") or []:
        n = sum(1 for g in r["gaps"] if g["code"] in CONTENT_GAPS)
        if n:
            out[(urlparse(r["url"]).path or "/").rstrip("/") or "/"] = n
    return out


def build(pages: list[dict[str, Any]], site: str | None = None) -> dict[str, Any]:
    """The report for these crawled pages (each a dict as the crawler returns it)."""
    live = [p for p in pages if p.get("status") == 200 and not p.get("noindex") and "?" not in str(p.get("url") or "")]
    rows = []
    totals: dict[str, int] = {}
    for p in live:
        if p.get("javascript_only"):
            continue  # an empty page shell says nothing about the real page: it is not judged
        g = _gaps_of(p)
        for x in g:
            totals[x["code"]] = totals.get(x["code"], 0) + 1
        if g:
            rows.append({"url": p["url"], "gaps": g})
    rows.sort(key=lambda r: -len(r["gaps"]))
    paths = [(urlparse(str(p.get("url") or "")).path or "/").lower() for p in live]
    linked: set[str] = set()
    for p in live:  # a page counts as present when it is crawled or when a page links to it
        for l in p.get("links") or []:
            linked.add((urlparse(str(l.get("href") or "")).path or "/").lower())
    site_rows = []
    for code, label, pat, why in STANDARD:
        rx = re.compile(pat)
        if any(rx.search(x) for x in paths) or any(rx.search(x) for x in linked):
            continue
        site_rows.append({"code": code, "label": label, "why": why, "action": "Proposal: a person decides whether the page is made (the agent never creates a page type on its own)."})
    return {"at": datetime.now(timezone.utc).isoformat(), "pages": len(live), "pages_with_gaps": len(rows), "totals": totals, "page_gaps": rows[:MAX_PAGES_LISTED], "site_gaps": site_rows}


def record(db, b, pages: list[dict[str, Any]]) -> dict[str, Any]:
    rep = build(pages, b.website)
    b.seo_autopilot = {**(b.seo_autopilot or {}), "site_gaps": rep}
    db.commit()
    return rep
