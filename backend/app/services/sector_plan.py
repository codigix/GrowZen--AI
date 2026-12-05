"""A growth plan for each sector that has real data of its own: Blogs, Traffic, SXO, AI PR and ChatGPT. Ads and Social have no measurements yet.

The numbers are read from what the project already stores (articles, promotions, indexing, outreach, leads, GBP insights, the ChatGPT profile). A measure is
"met" when the figure reaches its target; a task is listed only while its measure is short of the target. Nothing here is invented: a measure that cannot be
read says why. The five search areas (SEO, GMB, AEO, GEO, AIO) keep their plan in services/growth_plan.py.
"""
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import utcnow
from ..models import Article, BlogPromotion, Business, CatalogItem, ChatGPTBusiness, IndexPage, InsightDay, Lead

LABELS = {"blogs": "Blogs", "traffic": "Traffic & Market", "sxo": "Search Experience (SXO)", "aipr": "AI PR", "chatgpt": "ChatGPT", "ads": "Advertising", "social": "Social"}
NOT_MEASURED = {
    "ads": "Nothing is measured for advertising yet: no ad account is connected, so there are no real figures to set targets from.",
    "social": "Nothing is measured for social yet: no social account is connected, so there are no real figures to set targets from.",
}


def _aware(d: datetime | None) -> datetime | None:
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


def _m(key: str, label: str, current: float | None, target: float, unit: str, why: str, link: str, lower: bool = False, note: str | None = None) -> dict[str, Any]:
    """One measure: where it stands against its target. lower=True when a smaller figure is the goal (a backlog)."""
    if current is None:
        return {"key": key, "label": label, "current": None, "target": target, "unit": unit, "status": "blocked", "progress": 0, "why": why, "link": link, "note": note or "Cannot be measured yet."}
    met = current <= target if lower else current >= target
    if met:
        progress = 100
    elif lower:
        progress = round(100 * target / current) if current else 100
    else:
        progress = round(100 * current / target) if target else 0
    return {"key": key, "label": label, "current": round(current, 1), "target": target, "unit": unit, "status": "met" if met else "open", "progress": min(100, progress),
            "why": why, "link": link, "note": note, "lower": lower}


def _blogs(db: Session, b: Business) -> list[dict[str, Any]]:
    since = utcnow() - timedelta(days=30)
    arts = list(db.scalars(select(Article).where(Article.business_id == b.id, Article.status == "completed")))
    written = sum(1 for a in arts if (_aware(a.generated_at or a.created_at) or since) >= since)
    unposted = sum(1 for a in arts if a.wp_status not in ("publish", "scheduled", "future") and a.react_status not in ("publish", "scheduled"))
    promoted = db.scalar(select(func.count(BlogPromotion.id)).where(BlogPromotion.business_id == b.id, BlogPromotion.status.in_(("posted", "verified")), BlogPromotion.posted_at >= since)) or 0
    return [
        _m("written", "Articles written (30 days)", written, 4, "articles", "A steady stream of useful articles is what earns new searches.", "/ai-content-generation/blog"),
        _m("unposted", "Written but not posted", unposted, 0, "articles", "An article nobody can read earns nothing: post what is finished.", "/ai-content-generation/articles", lower=True),
        _m("promoted", "Articles promoted (30 days)", promoted, 4, "posts", "A post on another site that links back is a real backlink.", "/ai-content-generation/promote"),
    ]


def _traffic(db: Session, b: Business) -> list[dict[str, Any]]:
    today = utcnow().date()

    def clicks(a, z):
        rows = list(db.scalars(select(InsightDay).where(InsightDay.business_id == b.id, InsightDay.day >= a, InsightDay.day <= z)))
        return sum(r.website_clicks or 0 for r in rows), len(rows)

    def leads(a, z):
        return db.scalar(select(func.count(Lead.id)).where(Lead.business_id == b.id, Lead.lead_date >= a, Lead.lead_date <= z)) or 0

    now_c, now_n = clicks(today - timedelta(days=27), today)
    prev_c, prev_n = clicks(today - timedelta(days=55), today - timedelta(days=28))
    if now_n >= 14 and prev_n >= 14 and prev_c:
        first = _m("clicks", "Website clicks from Google (28 days)", now_c, round(prev_c * 1.05), "clicks", "Visits from your Google profile: aim 5% above the 28 days before.", "/traffic")
    else:
        first = _m("clicks", "Website clicks from Google (28 days)", None, 0, "clicks", "Visits from your Google profile.", "/traffic", note="Needs 8 weeks of profile data: connect the Google Business Profile and let it sync.")
    l_now, l_prev = leads(today - timedelta(days=29), today), leads(today - timedelta(days=59), today - timedelta(days=30))
    return [first, _m("leads", "Leads (30 days)", l_now, max(3, l_prev + 1), "leads", "Calls, forms and bookings: aim one more than the 30 days before.", "/leads")]


def _sxo(db: Session, b: Business) -> list[dict[str, Any]]:
    rows = list(db.scalars(select(IndexPage).where(IndexPage.business_id == b.id)))
    why = "Pages that are not in Google cannot be found."
    if not rows:
        return [_m("indexed", "Pages Google has indexed", None, 90, "%", why, "/page-indexing", note="No pages are tracked yet: open Page Indexing to read the sitemap.")]
    known = [r for r in rows if r.g_state in ("indexed", "not_indexed", "blocked")]
    if known:
        first = _m("indexed", "Pages Google has indexed", 100 * sum(1 for r in known if r.g_state == "indexed") / len(known), 90, "%", why, "/page-indexing")
    else:
        first = _m("indexed", "Pages Google has indexed", None, 90, "%", why, "/page-indexing", note="Google has not been asked about these pages yet: press Check in Page Indexing.")
    risky = sum(1 for r in rows if isinstance(r.tech, dict) and r.tech.get("verdict") in ("risky", "blocked"))
    unchecked = sum(1 for r in rows if not r.tech)
    return [first,
            _m("risky", "Pages that cannot be indexed properly", risky, 0, "pages", "A noindex tag, an error status or a wrong canonical keeps a page out of Google.", "/page-indexing", lower=True),
            _m("unchecked", "Pages not checked yet", unchecked, 0, "pages", "Each page is opened and tested once, so problems are known.", "/page-indexing", lower=True)]


def _aipr(db: Session, b: Business) -> list[dict[str, Any]]:
    from ..backlinks.models import BiOpportunity  # noqa: PLC0415
    now = utcnow()
    since = now - timedelta(days=30)
    rows = list(db.scalars(select(BiOpportunity).where(BiOpportunity.business_id == b.id)))
    sent = sum(1 for r in rows if r.emailed_at and _aware(r.emailed_at) >= since)
    overdue = sum(1 for r in rows if r.emailed_at and not r.replied_at and r.status != "live" and (now - _aware(r.emailed_at)).days >= 7)
    live = sum(1 for r in rows if r.status == "live")
    return [
        _m("sent", "Outreach emails sent (30 days)", sent, 10, "emails", "Real, personal emails to sites worth a link, never bought.", "/off-page-seo/outreach"),
        _m("followups", "Follow-ups overdue", overdue, 0, "sites", "One short follow-up after a week often gets the reply.", "/off-page-seo/outreach", lower=True),
        _m("links", "Links won", live, live + 1, "links", "Sites that now link to you: aim for one more than today.", "/off-page-seo/outreach"),
    ]


def _chatgpt(db: Session, b: Business) -> list[dict[str, Any]]:
    c = db.scalar(select(ChatGPTBusiness).where(ChatGPTBusiness.business_id == b.id))
    items = db.scalar(select(func.count(CatalogItem.id)).where(CatalogItem.business_id == b.id)) or 0
    filled = 0 if not c else sum(1 for v in (c.business_name, c.category, c.description, c.website_url, c.logo_url, c.delivery_policy, c.return_policy) if v)
    return [
        _m("claimed", "Business claimed in ChatGPT", 1 if c and c.claim_status == "Claim_Approved" else 0, 1, "", "A claimed business can be shown with its real details.", "/chatgpt-business/claim"),
        _m("profile", "Profile details filled", filled, 7, "of 7", "Name, category, description, website, logo and the two policies.", "/chatgpt-business/profile"),
        _m("feed", "Products or services in the feed", items, 5, "items", "What ChatGPT can recommend: list at least five.", "/chatgpt-business/feed"),
    ]


BUILDERS = {"blogs": _blogs, "traffic": _traffic, "sxo": _sxo, "aipr": _aipr, "chatgpt": _chatgpt}


def plan(db: Session, b: Business, sector: str) -> dict[str, Any]:
    label = LABELS.get(sector)
    if not label:
        raise ValueError("Unknown sector")
    if sector in NOT_MEASURED:
        return {"sector": sector, "label": label, "available": False, "note": NOT_MEASURED[sector], "measures": [], "tasks": [], "met": 0, "total": 0}
    measures = BUILDERS[sector](db, b)
    tasks = []
    for m in measures:
        if m["status"] == "met":
            continue
        if m["current"] is None:
            title = f"{m['label']}: {m['note']}"
        else:
            title = f"{m['label']}: {m['current']:g} now, aim {'at most ' if m.get('lower') else ''}{m['target']:g} {m['unit']}".strip()
        tasks.append({"title": title, "why": m["why"], "link": m["link"], "status": m["status"]})
    return {"sector": sector, "label": label, "available": True, "note": None, "measures": measures, "tasks": tasks,
            "met": sum(1 for m in measures if m["status"] == "met"), "total": len(measures)}
