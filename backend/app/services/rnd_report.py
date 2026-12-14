"""The R&D audit of a project: the website audit, the market, the competitors, the keywords and a 90-day plan, in the sections of an SEO research document.
Every figure is read from what the project already holds (its latest website audit, its saved competitors and keywords, its country profile). The plan is built
from those findings, never from a template of numbers. A part that has no data yet says so, and the report lists what is missing."""
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Audit, Business, Competitor, Keyword
from . import apify_metrics as am
from . import countries, crawler, quick_report

REVIEW_CAP = 6  # competitor sites crawled per report
STOP = {"the", "and", "for", "with", "our", "your", "home", "page", "best", "from", "about", "contact", "us", "in", "of", "to", "a"}

RTL = ("arab", "hebrew", "persian", "farsi", "urdu")
# What is measured, where, and how often: the reporting framework of the document. Which source each KPI needs is fixed; the values come from those sources.
KPIS = [
    ("Organic clicks", "Google Search Console", "Monthly"), ("Search impressions", "Google Search Console", "Monthly"), ("Click-through rate", "Google Search Console", "Monthly"),
    ("Average position", "Google Search Console", "Monthly"), ("Organic sessions", "Google Analytics 4", "Monthly"), ("Priority keyword rankings", "Position tracking", "Weekly or monthly"),
    ("Indexing status", "Google Search Console", "Weekly during implementation"), ("Technical issues resolved", "Website audit", "Weekly"), ("Content published", "Content calendar", "Monthly"),
    ("Relevant referring domains", "Backlink monitoring", "Monthly"), ("Qualified enquiries", "CRM or enquiry log", "Monthly"), ("Quotations and orders", "Sales records", "Monthly"),
]


def _host(url: str | None) -> str:
    return (urlsplit(url if url and "//" in url else f"//{url or ''}").hostname or "").removeprefix("www.")


def latest_audit(db: Session, b: Business) -> Audit | None:
    return db.scalars(select(Audit).where(Audit.kind == "website", Audit.status == "done", Audit.workspace_id == b.id).order_by(Audit.id.desc()).limit(1)).first()


def _market(b: Business) -> dict[str, Any]:
    c = countries.code(b.country)
    langs = [x.strip() for x in str(b.languages or "").replace("/", ",").split(",") if x.strip()]
    return {"country": countries.name(c), "code": c, "city": b.city, "area": b.area, "service_area": b.service_area, "languages": langs or ["English"],
            "rtl": any(any(k in x.lower() for k in RTL) for x in langs), "audience": b.target_audience, "category": b.primary_category,
            "dial": (countries.info(c) or {}).get("dial"),
            "listing_sites": [{"name": n, "domain": d} for n, d in countries.listing_sites(b.primary_category, c)][:14]}


def _competitors(db: Session, b: Business) -> list[dict[str, Any]]:
    rows = list(db.scalars(select(Competitor).where(Competitor.business_id == b.id).order_by(Competitor.id)))
    doms = [d for d in (_host(r.website) for r in rows) if d]
    try:
        known = am.cached(doms) if doms else {}
    except Exception:  # noqa: BLE001 - authority figures are a bonus: a data service that is down never stops the report
        known = {}
    out = []
    for r in rows[:15]:
        d = _host(r.website)
        au = known.get(d) or None
        out.append({"name": r.name, "website": r.website, "domain": d or None, "address": r.address, "rating": r.rating, "reviews": r.reviews, "source": r.source,
                    "da": au.get("da") if au else None, "referring_domains": au.get("rd") if au else None, "ranking_keywords": au.get("rk") if au else None})
    return out


def _review_one(c: dict[str, Any]) -> dict[str, Any]:
    """Crawl a few pages of one competitor site and keep only what was measured. A site that cannot be reached says so."""
    out: dict[str, Any] = {"name": c["name"], "domain": c["domain"], "reachable": False}
    try:
        site = crawler.crawl(c["website"], max_pages=6, timeout=8)
    except Exception as e:  # noqa: BLE001 - one unreachable competitor never stops the report
        out["error"] = str(e)[:120]
        return out
    pages = [p for p in site.get("pages") or [] if p.get("status") == 200]
    if not pages:
        return out
    home = pages[0]
    langs = sorted({(p.get("lang") or "").lower() for p in pages if p.get("lang")})
    out.update(reachable=True, title=home.get("title"), languages=langs, hreflang=any(p.get("hreflang") for p in pages), schema_types=sorted({s for p in pages for s in p.get("schema_types") or []}),
               faq_pages=sum(1 for p in pages if p.get("question_headings")), contact_shown=any(p.get("mentions_contact") for p in pages), https=site.get("https"),
               sitemap_pages=site.get("sitemap_pages"), llms_txt=site.get("llms_txt"), words=home.get("word_count"),
               topics=[p.get("h1") or p.get("title") for p in pages[1:] if (p.get("h1") or p.get("title"))][:6])
    return out


def _reviews(comps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    todo = [c for c in comps if c.get("website")][:REVIEW_CAP]
    if not todo:
        return []
    with ThreadPoolExecutor(max_workers=min(3, len(todo))) as ex:
        return list(ex.map(_review_one, todo))


def _own_site(a: Audit | None, b: Business) -> dict[str, Any]:
    """Priority categories read from the project's own site structure (first path segment of the crawled and sitemap pages) and its saved services."""
    res = (a.result or {}) if a else {}
    crawl = res.get("crawl") or {}
    urls = [p.get("url") for p in crawl.get("pages") or [] if p.get("status") == 200] + list(crawl.get("sitemap_urls") or [])
    seg: dict[str, int] = {}
    for u in urls:
        parts = [x for x in urlsplit(u or "").path.split("/") if x]
        if parts and not parts[0].startswith(("_", "wp-")):
            seg[parts[0]] = seg.get(parts[0], 0) + 1
    cats = [{"name": k.replace("-", " ").replace("_", " ").title(), "path": f"/{k}/", "pages": n} for k, n in sorted(seg.items(), key=lambda kv: -kv[1])][:10]
    titles = " ".join(str(p.get("title") or "") + " " + str(p.get("h1") or "") for p in crawl.get("pages") or []).lower()
    services = [s.get("name") for s in (b.services or []) + (b.products or []) if isinstance(s, dict) and s.get("name")]
    return {"categories": cats, "services_without_page": [s for s in services if s.lower() not in titles][:12]}


def _calendar(kw: dict[str, Any], own: dict[str, Any], reviews: list[dict[str, Any]], a: Audit | None) -> list[dict[str, Any]]:
    """Content to write: keywords with no page, services whose name appears on no crawled page, and competitor topics whose words appear nowhere on the own site."""
    items: list[dict[str, Any]] = [{"topic": k, "why": "Saved keyword with no page yet"} for k in kw["unmapped"][:8]]
    items += [{"topic": s, "why": "Saved service not found in any crawled page title or heading"} for s in own["services_without_page"][:6]]
    crawl = ((a.result or {}).get("crawl") or {}) if a else {}
    mine = " ".join(str(p.get("title") or "") + " " + str(p.get("h1") or "") for p in crawl.get("pages") or []).lower()
    seen = set()
    for r in reviews:
        for tpc in r.get("topics") or []:
            words = [w for w in re.findall(r"[a-z؀-ۿ]{4,}", str(tpc).lower()) if w not in STOP]
            if words and not any(w in mine for w in words) and tpc.lower() not in seen:
                seen.add(tpc.lower())
                items.append({"topic": str(tpc)[:90], "why": f"Covered by {r['name']}, not found on this site"})
    return items[:20]


def _keywords(db: Session, b: Business) -> dict[str, Any]:
    rows = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id).order_by(Keyword.volume.desc().nullslast(), Keyword.keyword)))
    groups: dict[str, list[dict[str, Any]]] = {}
    for k in rows:
        groups.setdefault(k.cluster or "Ungrouped", []).append({"keyword": k.keyword, "intent": k.intent, "volume": k.volume, "difficulty": k.difficulty, "rank": k.rank,
                                                                "target_url": k.target_url, "priority": k.priority})
    ordered = sorted(groups.items(), key=lambda kv: (kv[0] == "Ungrouped", -len(kv[1]), kv[0]))
    return {"total": len(rows), "with_volume": sum(1 for k in rows if k.volume), "mapped": sum(1 for k in rows if k.target_url), "ranking": sum(1 for k in rows if k.rank),
            "groups": [{"name": n, "keywords": v[:40], "count": len(v)} for n, v in ordered[:12]], "unmapped": [k.keyword for k in rows if not k.target_url][:30]}


def _plan(b: Business, site: dict[str, Any] | None, kw: dict[str, Any], comps: list[dict[str, Any]], market: dict[str, Any]) -> list[dict[str, Any]]:
    """Twelve weeks in three months. Each task names what was found (a page, a keyword, a competitor, a number), so the plan changes with the project."""
    issues = (site or {}).get("technical", {}).get("issues") or []
    high = [i for i in issues if i["priority"] == "High"]
    mid = [i for i in issues if i["priority"] == "Medium"]
    onpage = [p for p in ((site or {}).get("onpage") or {}).get("pages_to_fix") or []]
    perf = (site or {}).get("performance") or {}
    dev = perf.get(perf.get("primary") or "") or {}
    speed = [o["title"] for o in (dev.get("opportunities") or [])][:4]
    au = ((site or {}).get("offpage") or {}).get("authority")
    health = (site or {}).get("health")

    def week(n: int, title: str, tasks: list[str], deliverable: str) -> dict[str, Any]:
        return {"week": n, "title": title, "tasks": tasks or ["Nothing was found to fix in this step: review it again after the next audit."], "deliverable": deliverable}

    base = [f"Record the baseline: website health {health if health is not None else 'not measured'}, " + (f"domain authority {au['da']}" if au else "domain authority not measured") + f", {kw['total']} keyword(s) saved, {kw['ranking']} ranking.",
            "Confirm Google Search Console, Google Analytics 4 and conversion tracking are connected.", "Record the URL inventory from the audit and the current sitemap and robots.txt."]
    plan = [
        week(1, "Audit and baseline", base, "SEO audit, baseline figures and URL inventory"),
        week(2, "Technical corrections", [f"{i['title']} ({i['pages']} page{'s' if i['pages'] != 1 else ''})" for i in high[:6]] + [f"{i['title']}" for i in mid[:3]], "Technical issue log with owner and status"),
        week(3, "On-page fixes", [f"{p['url']}: {'; '.join(p['items'][:3])}" for p in onpage[:6]], "Corrected titles, descriptions, headings and content"),
        week(4, "Speed and mobile", speed + ([f"Fix {perf.get('primary')} Core Web Vitals marked 'needs improvement' or 'poor'."] if any((v.get('status') or 'good') != 'good' for v in dev.get('vitals', [])) else []), "Faster pages and a re-run of the speed test"),
        week(5, "Keyword to page mapping", ([f"Map {len(kw['unmapped'])} keyword(s) that have no page yet, starting with: {', '.join(kw['unmapped'][:5])}."] if kw["unmapped"] else (["Review the keyword to page map."] if kw["total"] else ["Build the keyword pool: none is saved for this project yet."])), "Approved keyword to page map"),
        week(6, "Content", [f"Write or improve content for the keyword group \"{g['name']}\" ({g['count']} keywords)." for g in kw["groups"][:4] if g["name"] != "Ungrouped"], "Content calendar and first articles"),
        week(7, "Competitor gaps", [f"Review {c['name']}" + (f" ({c['domain']})" if c['domain'] else "") + (f": authority {c['da']}" if c.get("da") is not None else "") + "." for c in comps[:5]], "Competitor comparison and the gaps to close"),
        week(8, "Language and regions", ([f"Check right-to-left layout, language versions and hreflang for: {', '.join(market['languages'])}."] if market["rtl"] or len(market["languages"]) > 1 else [f"Content is in {market['languages'][0]}: add other languages only where customers search in them."]), "Language checklist"),
        week(9, "Local presence", [f"Check the business details (name, address, phone) on: {', '.join(s['name'] for s in market['listing_sites'][:6])}." if market["listing_sites"] else "Review the business listings.",
                                   "Set up a process for asking genuine customers for reviews."], "Local SEO checklist and verified business information"),
        week(10, "Authority", ([f"Domain authority is {au['da']}" + (f" with {au['rd']} referring domains" if au.get('rd') is not None else "") + ": earn relevant links from suppliers, partners and local directories."] if au else ["Domain authority was not measured: connect the authority service, then plan outreach."]), "Outreach list and first placements"),
        week(11, "Performance review", ["Find pages with many impressions and a low click-through rate, and improve their titles and descriptions.", "Re-run the audit and compare it with the baseline."], "Search performance review"),
        week(12, "Final review and next quarter", ["Compare the results with the week-1 baseline.", "List what worked and prepare the next 90-day roadmap."], "Final report and next-quarter plan"),
    ]
    return plan


def build(db: Session, b: Business, authority: bool = True, review: bool = False) -> dict[str, Any]:
    a = latest_audit(db, b)
    site = quick_report.build(db, a, authority) if a else None
    market = _market(b)
    comps = _competitors(db, b)
    kw = _keywords(db, b)
    reviews = _reviews(comps) if review else []
    own = _own_site(a, b)
    missing = []
    if not site:
        missing.append("Website audit: none has been run for this project yet")
    elif not (site.get("offpage") or {}).get("authority"):
        missing.append("Domain authority and referring domains")
    if not comps:
        missing.append("Competitors: none are saved for this project")
    if not kw["total"]:
        missing.append("Keywords: none are saved for this project")
    elif not kw["with_volume"]:
        missing.append("Search volume for the saved keywords")
    if comps and not reviews:
        missing.append("Competitor website review: not run for this report")
    missing += ["Keyword rankings and search volume from Search Console", "Market size (supply it if you have a verified figure)"]
    return {
        "project": {"id": b.id, "name": b.name, "website": b.website, "description": b.description, "address": b.address, "services": [s.get("name") for s in (b.services or []) if isinstance(s, dict) and s.get("name")][:12],
                    "products": [s.get("name") for s in (b.products or []) if isinstance(s, dict) and s.get("name")][:12], "duration_days": 90},
        "audit": {"id": a.id, "finished_at": a.finished_at.isoformat() if a.finished_at else None} if a else None,
        "market": market, "website": site, "competitors": comps, "keywords": kw,
        "reviews": reviews, "own_site": own, "calendar": _calendar(kw, own, reviews, a),
        "plan": _plan(b, site, kw, comps, market), "kpis": [{"kpi": k, "source": s, "frequency": f} for k, s, f in KPIS], "not_measured": missing,
    }
