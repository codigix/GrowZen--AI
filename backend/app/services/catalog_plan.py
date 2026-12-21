"""Keywords and page meta for a shop that rents MANY kinds of things (a catalogue site), from the shop's real categories.

The site's own category and product lists (read only) say what is for rent. The home page and the product list page are about the whole shop, so their main
keyword is the general one ("clothes on rent in <area>"), never one garment. Each category that has items gets its own tracked keyword aimed at its own address.
Nothing here is invented: kinds of clothes come from the site's categories, the place from the project's profile; the AI only words the titles and descriptions inside those facts."""
from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import quote

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business, Keyword, PagePlan
from . import ai, guards, site_changes as sc

PAGES = ("/", "/products", "/jewellery", "/gallery", "/how-it-works", "/about", "/blog", "/contact")


def catalog(b: Business) -> dict[str, Any]:
    base = (b.website or "").rstrip("/")
    with httpx.Client(timeout=25, follow_redirects=True) as c:
        cats = c.get(base + "/api/categories").json()
        prods = c.get(base + "/api/products").json()
    count: dict[str, int] = {}
    for p in prods:
        count[p.get("category") or ""] = count.get(p.get("category") or "", 0) + 1
    return {"categories": [{"name": x["name"], "items": count.get(x["name"], 0)} for x in cats if x.get("status") == "active"], "products": len(prods)}


def _place(b: Business) -> str:
    m = re.search(r"\b(wagholi|kharadi|hinjewadi|baner|mundhwa)\b", (b.address or "") + " " + (b.description or ""), re.I)
    return (m.group(1).title() if m else (b.city or "").title()) or ""


def build(db: Session, b: Business) -> dict[str, Any]:
    cat = catalog(b)
    place, city = _place(b), (b.city or "Pune").title()
    area = f"{place}, {city}" if place and place.lower() != city.lower() else city
    have = [c["name"] for c in cat["categories"] if c["items"]]
    ask = {"business": b.name, "area": area, "about": (b.description or "")[:400], "categories_with_items": have, "all_categories": [c["name"] for c in cat["categories"]], "pages": list(PAGES)}
    out = ai.complete_json(
        "You plan keywords and search titles for a SHOP THAT RENTS MANY KINDS OF CLOTHES AND JEWELLERY (not one garment). "
        "Rules: the home page and /products are about the WHOLE shop: their main keyword is general (like 'clothes on rent in <area>' or 'outfit rental in <area>') and must NOT name one garment such as lehenga. "
        "Each page gets a different main keyword and a different title. Titles are 30 to 60 characters, no site name, no quotes; descriptions 110 to 160 characters, say what the visitor finds and where, name at most three garment kinds taken from the categories given, never invent prices, discounts or services. "
        "/jewellery is about jewellery rental; /gallery about looks; /how-it-works about the rental steps; /about about the shop; /blog about guides; /contact about reaching the shop. "
        "For each category in categories_with_items give a short keyword '<garment, singular, plain English> on rent in <area's first place>' (e.g. 'saree on rent in wagholi pune'; for 'Suits & Tuxedos' use 'suit and tuxedo on rent in wagholi pune'). "
        'Reply with JSON only: {"pages":[{"url":"/","keyword":"...","secondary":["...","..."],"title":"...","description":"...","h1":"..."}],"categories":[{"name":"<exact category name>","keyword":"..."}]}',
        json.dumps(ask, ensure_ascii=False), max_tokens=3000)
    pages = {("/" + str(x.get("url", "")).strip("/")).rstrip("/") or "/": x for x in out.get("pages", [])}
    good, problems = {}, []
    titles: set[str] = set()
    for u in PAGES:
        x = pages.get(u)
        if not x:
            problems.append(f"{u}: no answer")
            continue
        t, d, kw = " ".join(str(x.get("title", "")).split()), " ".join(str(x.get("description", "")).split()), " ".join(str(x.get("keyword", "")).lower().split())
        ok, why = guards.meta_ok({"title": t, "description": d})
        if u in ("/", "/products") and re.search(r"lehenga|saree|sherwani|gown", f"{t} {kw}", re.I):
            ok, why = False, "names one garment on a whole-shop page"
        if t.lower() in titles:
            ok, why = False, "same title as another page"
        if not ok or not kw:
            problems.append(f"{u}: {why or 'no keyword'}")
            continue
        titles.add(t.lower())
        good[u] = {"keyword": kw, "secondary": [" ".join(str(s).lower().split()) for s in (x.get("secondary") or [])][:6], "title": t, "description": d, "h1": " ".join(str(x.get("h1", "")).split())}
    cats = []
    for x in out.get("categories", []):
        if x.get("name") in have and 2 <= len(str(x.get("keyword", "")).split()) <= 8:
            cats.append({"name": x["name"], "keyword": " ".join(str(x["keyword"]).lower().split())})
    return {"pages": good, "categories": cats, "problems": problems, "area": area}


def apply(db: Session, b: Business, plan: dict[str, Any]) -> dict[str, int]:
    """Writes the plan: the page plans (so Website changes puts the titles on the pages), the tracked keywords and where each is aimed."""
    base = (b.website or "").rstrip("/")
    n_pages = n_kw = 0
    for u, x in plan["pages"].items():
        url = base + u if u != "/" else base + "/"
        row = db.scalar(select(PagePlan).where(PagePlan.business_id == b.id, PagePlan.url.in_([url, url + "/", url.rstrip("/")])))
        if row is None:
            continue
        old = row.plan or {}
        row.plan = {**old, "primary": {"keyword": x["keyword"], "volume": 0, "competition": "UNSPECIFIED"}, "secondary": [{"keyword": s, "volume": 0, "competition": "UNSPECIFIED"} for s in x["secondary"]],
                    "title": x["title"], "description": x["description"], "h1": x["h1"] or old.get("h1"), "limits": {"title_ok": True, "description_ok": True},
                    "source": "Catalogue plan: the shop's own categories, the project's profile and AI wording"}
        db.add(row)
        n_pages += 1
        _keyword(db, b, x["keyword"], row.url, "primary")
        n_kw += 1
    for c in plan["categories"]:
        target = f"{base}/products/?category={quote(c['name'])}"
        _keyword(db, b, c["keyword"], target, "primary")
        n_kw += 1
    for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword.ilike("%lehenga%"))):
        if k.target_url and k.target_url.rstrip("/") == base and "lehenga" in k.keyword:  # a lehenga keyword belongs to the Lehengas category, not the whole-shop home page
            k.target_url = f"{base}/products/?category=Lehengas"
    db.commit()
    return {"pages": n_pages, "keywords": n_kw}


def _keyword(db: Session, b: Business, kw: str, url: str, role: str) -> None:
    row = db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == kw))
    if row is None:
        row = Keyword(business_id=b.id, keyword=kw, tracked=True, priority="High" if role == "primary" else "Medium", source={"kind": "catalogue", "label": "From the shop's categories"})
        db.add(row)
    row.target_url, row.role, row.tracked = url, role, True
