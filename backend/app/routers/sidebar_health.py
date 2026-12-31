"""GET /businesses/{id}/sidebar-health: a small health reading for the SEO pages that have one, so the sidebar can show it beside the page name (stored data only).

Each page answers {tone: 'bad' | 'warn' | 'good', label: a few words, tip: one sentence}. A page with nothing to say is left out.
"""
from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_business
from ..db import utcnow
from ..models import Post, Review, GeoPrompt, GeoResult, Lead, PageXRayRun, SearchSnapshot, Article, Audit, BacklinkCheck, Business, Competitor, CompetitorKeyword, IndexPage, Keyword, KeywordCandidate, WorkItem
from ..services.review_counts import UNANSWERED

import threading
import time

_lock = threading.Lock()
_warming: set[int] = set()  # projects whose Backlink Audit reading is being worked out
_KEPT: dict[int, tuple[float, dict[str, Any]]] = {}  # project -> (when it was worked out, the answer)
FRESH, STALE = 15.0, 1800.0  # seconds an answer is used as it is, and how long an old one may still be shown while a new one is worked out
_refreshing: set[int] = set()

router = APIRouter(prefix="/businesses/{business_id}/sidebar-health", tags=["flow"])


def warm_imports() -> None:
    """Pay, once at start-up, the one import this endpoint cannot avoid: `backlink_checker` (link categorizing, used by every live-backlinks
    reading) pulls in BeautifulSoup, the competitor crawler and an httpx client (whose first SSL context build alone costs ~400ms on Windows).
    Without this, whichever request first reaches a backlinks reader after a process start pays that cost instead of the user. Every other
    heavy import this endpoint used to trigger (the OpenAI SDK, the page crawler) was optional for these readers and has been moved to the
    few functions that actually use it, so it no longer loads here at all."""
    from ..services import backlink_checker  # noqa: F401,PLC0415


def _own_website_audits(b: Business):
    """The finished website audits of this project's own site. A Website Audit page scan is stored against the project it was run from (workspace_id) and carries the audited address,
    so it counts when that address is the project's website; scheduled audits are stored with business_id."""
    from urllib.parse import urlparse  # noqa: PLC0415
    from sqlalchemy import or_  # noqa: PLC0415
    host = (urlparse(b.website if (b.website or "").startswith("http") else f"https://{b.website or ''}").hostname or "").removeprefix("www.")
    mine = Audit.business_id == b.id
    if host:
        mine = or_(mine, (Audit.workspace_id == b.id) & Audit.target.ilike(f"%{host}%"))
    return select(Audit).where(mine, Audit.kind == "website", Audit.status == "done")


def _website_audit(db: Session, b: Business) -> dict[str, Any] | None:
    """The same count the SEO Autopilot shows: the latest on-page, technical and backlink audits, critical and serious problems counted apart (a serious problem is not a critical one)."""
    from ..services import seo_autopilot  # noqa: PLC0415
    audits = seo_autopilot._latest_audits(db, b)
    done = [a for k, a in audits.items() if k in seo_autopilot.WEBSITE_AUDITS and a.status == "done"]
    if not done:
        a = db.scalars(_own_website_audits(b).order_by(Audit.id.desc()).limit(1)).first()
        if a is None:
            return {"tone": "warn", "label": "Not run", "tip": "The website audit has not been run yet."}
        done = [a]
    issues = [i for a in done for i in (a.issues or []) if isinstance(i, dict) and i.get("area") != "GBP"]
    crit = sum(1 for i in issues if i.get("level") == "critical")
    serious = sum(1 for i in issues if i.get("level") == "serious")
    from ..services import audits as _audits  # noqa: PLC0415
    score = _audits.overall(db, b)
    if crit:
        return {"tone": "bad", "label": f"{crit} critical", "tip": f"{crit} critical and {serious} serious problem{'' if serious == 1 else 's'} on the website" + (f" (score {score})." if score is not None else ".")}
    if serious:
        return {"tone": "warn", "label": f"{serious} serious", "tip": f"No critical problem; {serious} serious problem{'' if serious == 1 else 's'} on the website" + (f" (score {score})." if score is not None else ".")}
    if score is None:
        return None
    return {"tone": "bad" if score < 50 else "warn" if score < 80 else "good", "label": f"Score {score}", "tip": f"Website audit score {score} out of 100."}


def _indexing(db: Session, b: Business) -> dict[str, Any] | None:
    from ..services import indexing as _ix  # noqa: PLC0415
    rows = [(g, t) for u, g, t in db.execute(select(IndexPage.url, IndexPage.g_state, IndexPage.tech).where(IndexPage.business_id == b.id)).all() if _ix.needs_index(u)]  # the same pages the Page Indexing list shows
    if not rows:
        return None
    total = len(rows)
    blocked = sum(1 for g, t in rows if g == "blocked" or (t or {}).get("verdict") == "blocked")
    not_indexed = sum(1 for g, t in rows if g == "not_indexed")
    unchecked = sum(1 for g, t in rows if g is None)
    problems = blocked + not_indexed
    if problems:
        share = problems / total
        return {"tone": "bad" if share >= 0.3 or blocked else "warn", "label": f"{problems} not indexed" if not blocked else f"{blocked} blocked", "tip": f"{not_indexed} of {total} pages are not in Google" + (f", {blocked} are blocked" if blocked else "") + "."}
    if unchecked == total:
        return {"tone": "warn", "label": "Not checked", "tip": "Google has not been asked about these pages yet."}
    return {"tone": "good", "label": "OK", "tip": f"All {total - unchecked} checked pages can be found in Google."}


def _site_totals(db: Session, b: Business) -> dict[str, Any] | None:
    """How big the website is and how many errors it has, from the latest audits: pages found by the crawl (the admin area and copies that name another
    address as canonical are not counted, the same rule as the audit score), pages that answer an error (4xx/5xx), and the problems by level."""
    from ..services import seo_autopilot  # noqa: PLC0415
    import re  # noqa: PLC0415
    audits = seo_autopilot._latest_audits(db, b)
    on = audits.get("onpage")
    done = [a for k, a in audits.items() if k in seo_autopilot.WEBSITE_AUDITS and a.status == "done"]
    if not done:
        return None
    pages = [p for p in ((on.result or {}).get("pages") or []) if isinstance(p, dict) and p.get("status") is not None] if on is not None and on.status == "done" else []
    def own(p: dict) -> bool:
        u = (p.get("url") or "").split("#")[0]
        if re.search(r"^https?://[^/]+/(admin|adminlogout)(/|$)", u, re.I):
            return False
        c = (p.get("canonical") or "").split("#")[0].rstrip("/").lower()
        return not c or c == u.rstrip("/").lower()
    counted = [p for p in pages if own(p)]
    broken = [p["url"] for p in pages if (p.get("status") or 0) >= 400 and not re.search(r"^https?://[^/]+/admin", p.get("url") or "", re.I)]
    issues = [i for a in done for i in (a.issues or []) if isinstance(i, dict) and i.get("area") != "GBP"]
    lv = {x: sum(1 for i in issues if i.get("level") == x) for x in ("critical", "serious", "warning")}
    at = max((a.finished_at for a in done if a.finished_at), default=None)
    rank = {"critical": 0, "serious": 1, "warning": 2}
    probs = [{"level": i.get("level"), "title": str(i.get("title") or "")[:140], "url": i.get("url") or None, "fix": str(i.get("fix") or "")[:160], "count": i.get("count")}
             for i in sorted((i for i in issues if i.get("level") in rank), key=lambda i: rank[i["level"]])][:30]
    probs = [{"level": "critical", "title": "Page does not load (error status)", "url": u, "fix": "Restore the page, or remove the links and sitemap entry that point to it.", "count": None} for u in broken[:10]] + probs
    return {"problems": probs, "pages": len(counted) or None, "crawled": len(pages), "broken": len(broken), "broken_urls": broken[:5], **lv, "errors": lv["critical"] + lv["serious"], "at": at.isoformat() if at else None}


def _kept_health(db: Session, b: Business) -> dict[str, Any] | None:
    """The Backlink Audit's reading, only if it is already kept (a day at most). Working it out costs a whole audit, so when it is missing it is started in the background and the
    sidebar simply shows nothing for those pages this time."""
    import threading
    from ..backlinks import audit
    from ..services import provider_cache
    kept = provider_cache.get(audit.HEALTH_KIND, str(b.id), 1.0)
    if kept is not None and not kept.get("stale"):
        return {k: v for k, v in kept.items() if k != "saved_at"}
    with _lock:
        if b.id in _warming:
            return None
        _warming.add(b.id)

    def warm(bid: int = b.id) -> None:
        from ..db import SessionLocal
        try:
            with SessionLocal() as s2:
                biz = s2.get(Business, bid)
                if biz is not None:
                    audit.health(s2, biz)
        except Exception:  # noqa: BLE001
            pass
        finally:
            with _lock:
                _warming.discard(bid)
    threading.Thread(target=warm, daemon=True, name=f"audit-health-{b.id}").start()
    return None


def _backlink_audit(db: Session, b: Business) -> dict[str, Any] | None:
    h = _kept_health(db, b)
    if not h:
        return None
    risk = h.get("risk")
    if not risk:
        return None
    waiting = h.get("review_toxic") or 0
    label = f"{risk} · {waiting}" if waiting and risk != "Low" else risk
    return {"tone": "bad" if risk == "High" else "warn" if risk == "Medium" else "good", "label": label,
            "tip": f"{h.get('toxic_share')}% of your backlinks come from toxic sites." + (f" {waiting} toxic site{'' if waiting == 1 else 's'} still need a decision." if waiting else "")}


def _outreach(db: Session, b: Business) -> dict[str, Any] | None:
    from ..backlinks import playbook
    items = playbook.plan(db, b).get("items", [])
    if not items:
        return {"tone": "warn", "label": "Not started", "tip": "No site is in the outreach plan yet."}
    due = sum(1 for x in items if x.get("follow_up_due"))
    emailed = sum(1 for x in items if x.get("emailed_at"))
    live = sum(1 for x in items if x.get("status") == "live")
    if due:
        return {"tone": "warn", "label": f"{due} follow up", "tip": f"{due} site{'' if due == 1 else 's'} did not reply for over a week."}
    if not emailed:
        return {"tone": "warn", "label": "None sent", "tip": f"{len(items)} site{'' if len(items) == 1 else 's'} in the plan, no email sent yet."}
    return {"tone": "good", "label": f"{emailed} emailed", "tip": f"{emailed} emailed, {live} got the link."}


def _count(db: Session, model, *where) -> int:
    return int(db.scalar(select(func.count()).select_from(model).where(*where)) or 0)


def _competitors(db: Session, b: Business) -> dict[str, Any] | None:
    n = _count(db, Competitor, Competitor.business_id == b.id, Competitor.selected.isnot(False))  # only the chosen ones: found-but-not-chosen rows are not "saved"
    return {"tone": "warn", "label": "None added", "tip": "No competitor is chosen yet: tick the ones to compare."} if not n else {"tone": "good", "label": f"{n} saved", "tip": f"{n} competitor{'' if n == 1 else 's'} saved."}


def _competitor_keywords(db: Session, b: Business) -> dict[str, Any] | None:
    n = _count(db, CompetitorKeyword, CompetitorKeyword.business_id == b.id)
    return {"tone": "warn", "label": "No data", "tip": "No competitor keyword has been read yet."} if not n else {"tone": "good", "label": f"{n} keywords", "tip": f"{n} keywords your competitors rank for."}


def _find_keywords(db: Session, b: Business) -> dict[str, Any] | None:
    n = _count(db, KeywordCandidate, KeywordCandidate.business_id == b.id, KeywordCandidate.dismissed.is_(False))
    picked = _count(db, KeywordCandidate, KeywordCandidate.business_id == b.id, KeywordCandidate.picked.is_(True))
    if not n:
        return {"tone": "warn", "label": "None found", "tip": "No keyword has been found yet."}
    return {"tone": "good", "label": f"{n} found", "tip": f"{n} keywords found, {picked} picked."}


def _my_keywords(db: Session, b: Business) -> dict[str, Any] | None:
    n = _count(db, Keyword, Keyword.business_id == b.id, Keyword.tracked.is_(True))
    return {"tone": "warn", "label": "None tracked", "tip": "No keyword is tracked yet."} if not n else {"tone": "good", "label": f"{n} tracked", "tip": f"{n} keywords tracked."}


def _mapping(db: Session, b: Business) -> dict[str, Any] | None:
    n = _count(db, Keyword, Keyword.business_id == b.id, Keyword.tracked.is_(True))
    if not n:
        return None
    mapped = _count(db, Keyword, Keyword.business_id == b.id, Keyword.tracked.is_(True), Keyword.target_url.is_not(None))
    share = mapped / n
    return {"tone": "good" if share >= 0.8 else "warn", "label": f"{mapped}/{n} mapped", "tip": f"{mapped} of {n} tracked keywords have a page."}


def _rankings(db: Session, b: Business) -> dict[str, Any] | None:
    rows = db.execute(select(Keyword.rank, Keyword.prev_rank).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))).all()
    if not rows:
        return None
    ranked = [r for r in rows if r[0] is not None]
    if not ranked:
        return {"tone": "warn", "label": "Not checked", "tip": "Positions have not been checked yet."}
    dropped = sum(1 for r, pr in ranked if pr is not None and r > pr)
    top10 = sum(1 for r, _ in ranked if r <= 10)
    if dropped:
        return {"tone": "warn", "label": f"{dropped} dropped", "tip": f"{dropped} keyword{'' if dropped == 1 else 's'} lost positions at the last check. {top10} are in the top 10."}
    return {"tone": "good", "label": f"{top10} in top 10", "tip": f"{top10} of {len(ranked)} ranked keywords are in the top 10; none dropped."}


def _articles(db: Session, b: Business) -> dict[str, Any] | None:
    failed = _count(db, Article, Article.business_id == b.id, Article.status == "failed")
    total = _count(db, Article, Article.business_id == b.id)
    if failed:
        return {"tone": "bad", "label": f"{failed} failed", "tip": f"{failed} article{'' if failed == 1 else 's'} could not be written."}
    if not total:
        return {"tone": "warn", "label": "None yet", "tip": "No article has been written yet."}
    return {"tone": "good", "label": f"{total} articles", "tip": f"{total} article{'' if total == 1 else 's'} written."}


def _open_work(db: Session, b: Business, *area) -> tuple[int, int]:
    where = [WorkItem.business_id == b.id, *area]
    open_n = _count(db, WorkItem, *where, WorkItem.status.in_(("todo", "doing")))
    total = _count(db, WorkItem, *where, WorkItem.status != "backlog")
    return open_n, total


def _fix_plan(db: Session, b: Business) -> dict[str, Any] | None:
    open_n, total = _open_work(db, b)
    if not total:
        return None
    if not open_n:
        return {"tone": "good", "label": "All done", "tip": f"All {total} planned fixes are done."}
    return {"tone": "warn", "label": f"{open_n} to do", "tip": f"{open_n} of {total} planned fixes are still open."}


def _link_tasks(db: Session, b: Business) -> dict[str, Any] | None:
    open_n, total = _open_work(db, b, WorkItem.area == "backlinks")
    if not total:
        return None
    return {"tone": "good", "label": "All done", "tip": f"All {total} link-building tasks are done."} if not open_n else {"tone": "warn", "label": f"{open_n} to do", "tip": f"{open_n} of {total} link-building tasks are open."}


def _checker(db: Session, b: Business) -> dict[str, Any] | None:
    rows = db.execute(select(BacklinkCheck.state, func.count()).where(BacklinkCheck.business_id == b.id).group_by(BacklinkCheck.state)).all()
    by = {st: n for st, n in rows}
    if not by:
        return {"tone": "warn", "label": "Not used", "tip": "No page has been checked yet."}
    bad = by.get("link_missing", 0) + by.get("page_error", 0)
    if bad:
        return {"tone": "bad" if bad >= by.get("working", 0) else "warn", "label": f"{bad} broken", "tip": f"{bad} checked page{'' if bad == 1 else 's'} have no working link; {by.get('working', 0)} work."}
    return {"tone": "good", "label": f"{by.get('working', 0)} working", "tip": f"All {by.get('working', 0)} checked links work."}


def _backlinks(db: Session, b: Business) -> dict[str, Any] | None:
    from ..backlinks import hub  # noqa: PLC0415
    if not hub.own_domain(db, b.id):
        return None
    c = hub.counts(db, b)  # the same figures as the Backlink Overview
    if not c["backlinks"]:
        return {"tone": "warn", "label": "No links yet", "tip": "Our crawler has not found backlinks for this site yet."}
    return {"tone": "good", "label": f"{c['backlinks']} links", "tip": f"{c['backlinks']} live backlinks from {c['referring_domains']} sites."}


def _domains(db: Session, b: Business) -> dict[str, Any] | None:
    from ..backlinks import hub  # noqa: PLC0415
    if not hub.own_domain(db, b.id):
        return None
    n = hub.counts(db, b)["referring_domains"]
    return {"tone": "good" if n else "warn", "label": f"{n} sites", "tip": f"{n} sites link to you."}


def _score(label: str, score: int | None, none_tip: str) -> dict[str, Any]:
    if score is None:
        return {"tone": "warn", "label": "Not run", "tip": none_tip}
    return {"tone": "bad" if score < 50 else "warn" if score < 80 else "good", "label": f"{label} {score}", "tip": f"{label} score {score} out of 100."}


def _latest_xray(db: Session, b: Business) -> PageXRayRun | None:
    return db.scalars(select(PageXRayRun).where(PageXRayRun.business_id == b.id).order_by(PageXRayRun.id.desc()).limit(1)).first()


def _xray(db: Session, b: Business) -> dict[str, Any] | None:
    r = _latest_xray(db, b)
    return _score("SEO", r.seo_score if r else None, "No page has been X-Rayed yet.")


def _aeo(db: Session, b: Business) -> dict[str, Any] | None:
    r = _latest_xray(db, b)
    return _score("AEO", r.aeo_score if r else None, "No page has been X-Rayed yet: its AEO score comes from the Page X-Ray.")


def _geo(db: Session, b: Business) -> dict[str, Any] | None:
    r = _latest_xray(db, b)
    return _score("GEO", r.geo_score if r else None, "No page has been X-Rayed yet: its GEO score comes from the Page X-Ray.")


def _onpage(db: Session, b: Business) -> dict[str, Any] | None:
    a = db.scalars(select(Audit).where(Audit.business_id == b.id, Audit.kind == "onpage", Audit.status == "done").order_by(Audit.id.desc()).limit(1)).first()
    return _score("Score", a.score if a else None, "The on-page audit has not been run yet.")


def _ai_visibility(db: Session, b: Business) -> dict[str, Any] | None:
    total = _count(db, GeoResult, GeoResult.business_id == b.id)
    if not total:
        return {"tone": "warn", "label": "Not tracked", "tip": "No AI answer has been checked yet: add prompts and run them."}
    cited = _count(db, GeoResult, GeoResult.business_id == b.id, GeoResult.mentioned.is_(True))
    rate = round(100 * cited / total)
    return {"tone": "bad" if rate < 20 else "warn" if rate < 50 else "good", "label": f"{rate}% cited", "tip": f"The business is named in {cited} of {total} AI answers checked."}


def _ai_prompts(db: Session, b: Business) -> dict[str, Any] | None:
    n = _count(db, GeoPrompt, GeoPrompt.business_id == b.id, GeoPrompt.active.is_(True))
    return {"tone": "warn", "label": "No prompts", "tip": "No prompt is tracked yet."} if not n else {"tone": "good", "label": f"{n} prompts", "tip": f"{n} prompt{'' if n == 1 else 's'} tracked in AI answers."}


def _search_insights(db: Session, b: Business) -> dict[str, Any] | None:
    at = db.scalar(select(func.max(SearchSnapshot.fetched_at)).where(SearchSnapshot.business_id == b.id))
    if not at:
        return {"tone": "warn", "label": "Not read", "tip": "Search Console has not been read for this project yet."}
    age = (utcnow() - (at if at.tzinfo else at.replace(tzinfo=utcnow().tzinfo))).days
    return {"tone": "good" if age <= 7 else "warn", "label": "Fresh" if age <= 7 else f"{age}d old", "tip": f"Search data was read {age} day{'' if age == 1 else 's'} ago."}


def _leads(db: Session, b: Business) -> dict[str, Any] | None:
    n = _count(db, Lead, Lead.business_id == b.id, Lead.created_at >= utcnow() - timedelta(days=30))
    return {"tone": "warn", "label": "No leads", "tip": "No lead was recorded in the last 30 days."} if not n else {"tone": "good", "label": f"{n} leads", "tip": f"{n} lead{'' if n == 1 else 's'} in the last 30 days."}


def _gbp_audit(db: Session, b: Business) -> dict[str, Any] | None:
    a = db.scalars(select(Audit).where(Audit.business_id == b.id, Audit.kind == "gbp", Audit.status == "done").order_by(Audit.id.desc()).limit(1)).first()
    return _score("Score", a.score if a else None, "The Google Business Profile audit has not been run yet.")


def _citations_audit(db: Session, b: Business) -> dict[str, Any] | None:
    from .citations_manage import overview  # noqa: PLC0415
    s = overview(b, db)["summary"]
    if s["inconsistent"]:
        return {"tone": "bad", "label": f"{s['inconsistent']} to fix", "tip": f"{s['inconsistent']} listing{'' if s['inconsistent'] == 1 else 's'} with details that differ from the profile."}
    return {"tone": "good" if s["verified"] == s["total"] else "warn", "label": f"{s['verified']}/{s['total']}", "tip": f"{s['verified']} of {s['total']} listing sites confirmed on the listing page."}


def _reviews(db: Session, b: Business) -> dict[str, Any] | None:
    total = _count(db, Review, Review.business_id == b.id, Review.gone_at.is_(None))
    if not total:
        return {"tone": "warn", "label": "No reviews", "tip": "No review has been read for this profile yet."}
    open_n = _count(db, Review, Review.business_id == b.id, *UNANSWERED)
    if open_n:
        return {"tone": "bad" if open_n >= 5 else "warn", "label": f"{open_n} to reply", "tip": f"{open_n} of {total} reviews have no reply yet."}
    return {"tone": "good", "label": "All replied", "tip": f"All {total} reviews have a reply."}


def _posts(db: Session, b: Business) -> dict[str, Any] | None:
    at = db.scalar(select(func.max(Post.published_at)).where(Post.business_id == b.id, Post.status == "published"))
    if not at:
        return {"tone": "warn", "label": "No posts", "tip": "No Google post has been published yet."}
    age = (utcnow() - (at if at.tzinfo else at.replace(tzinfo=utcnow().tzinfo))).days
    return {"tone": "good" if age <= 14 else "warn", "label": "Recent" if age <= 14 else f"{age}d ago", "tip": f"The last post was published {age} day{'' if age == 1 else 's'} ago."}


READERS = {
    "/website-audit": _website_audit, "/page-indexing": _indexing,
    "/competitor-finder": _competitors, "/competitor-finder?tab=keywords": _competitor_keywords,
    "/keyword-management/workspace": _find_keywords, "/keyword-management/prepare": _my_keywords, "/keyword-management/tracked": _my_keywords, "/keyword-management/mapping": _mapping,
    "/ai-content-generation/blog": _articles, "/fix-plan": _fix_plan,
    "/rank-tracking/landscape": _rankings, "/keyword-management/status": _rankings,
    "/backlinks/overview": _backlinks, "/backlinks/domains": _domains, "/backlink-audit": _backlink_audit, "/off-page-seo/outreach": _outreach, "/off-page-seo/tasks": _link_tasks, "/backlink-checker": _checker,
    "/page-xray": _xray, "/gmb-profile/aeo": _aeo, "/gmb-profile/geo": _geo, "/on-page-seo": _onpage,
    "/geo-optimization": _ai_visibility, "/ai/visibility": _ai_visibility, "/geo-optimization/prompts": _ai_prompts, "/ai/prompts": _ai_prompts, "/search-insights": _search_insights, "/leads": _leads,
    "/gmb-profile/gmb-audit": _gbp_audit, "/off-page-seo/citations": _citations_audit, "/reviews": _reviews, "/google-posts": _posts,
}


def _crawler_sync(db: Session, b: Business):
    from ..models import BiBotConfig  # noqa: PLC0415
    return db.scalar(select(BiBotConfig.last_run_at).where(BiBotConfig.business_id == b.id))


def _website_audit_at(db: Session, b: Business):
    a = db.scalars(_own_website_audits(b).order_by(Audit.id.desc()).limit(1)).first()
    return (a.finished_at or a.created_at) if a else None


def _audit_at(kind: str):
    return lambda db, b: db.scalar(select(func.max(func.coalesce(Audit.finished_at, Audit.created_at))).where(Audit.business_id == b.id, Audit.kind == kind, Audit.status == "done"))


# When each page's figures were last read, so the page heading can say "Updated <date>". A page not listed here shows no date (nothing is guessed).
STAMPS = {
    "/website-audit": _website_audit_at, "/on-page-seo": _audit_at("onpage"), "/gmb-profile/gmb-audit": _audit_at("gbp"), "/off-page-seo/citations": _audit_at("citations"),
    "/page-indexing": lambda db, b: db.scalar(select(func.max(IndexPage.g_checked_at)).where(IndexPage.business_id == b.id)),
    "/backlinks/overview": _crawler_sync, "/backlinks/domains": _crawler_sync, "/backlink-audit": _crawler_sync,
    "/backlink-checker": lambda db, b: db.scalar(select(func.max(BacklinkCheck.updated_at)).where(BacklinkCheck.business_id == b.id)),
    "/page-xray": lambda db, b: db.scalar(select(func.max(PageXRayRun.created_at)).where(PageXRayRun.business_id == b.id)),
    "/gmb-profile/aeo": lambda db, b: db.scalar(select(func.max(PageXRayRun.created_at)).where(PageXRayRun.business_id == b.id)),
    "/gmb-profile/geo": lambda db, b: db.scalar(select(func.max(PageXRayRun.created_at)).where(PageXRayRun.business_id == b.id)),
    "/search-insights": lambda db, b: db.scalar(select(func.max(SearchSnapshot.fetched_at)).where(SearchSnapshot.business_id == b.id)),
    "/keyword-management/status": lambda db, b: db.scalar(select(func.max(Keyword.rank_checked_at)).where(Keyword.business_id == b.id)),
    "/rank-tracking/landscape": lambda db, b: db.scalar(select(func.max(Keyword.rank_checked_at)).where(Keyword.business_id == b.id)),
    "/ai-content-generation/blog": lambda db, b: db.scalar(select(func.max(Article.updated_at)).where(Article.business_id == b.id)),
    "/geo-optimization": lambda db, b: db.scalar(select(func.max(GeoResult.created_at)).where(GeoResult.business_id == b.id)),
    "/ai/visibility": lambda db, b: db.scalar(select(func.max(GeoResult.created_at)).where(GeoResult.business_id == b.id)),
    "/reviews": lambda db, b: db.scalar(select(func.max(Review.updated_at)).where(Review.business_id == b.id)),
    "/google-posts": lambda db, b: db.scalar(select(func.max(Post.published_at)).where(Post.business_id == b.id)),
    "/leads": lambda db, b: db.scalar(select(func.max(Lead.created_at)).where(Lead.business_id == b.id)),
}


def _compute(business_id: int) -> dict[str, Any]:
    """Every reading, side by side (each in its own database session): the pages answer together instead of one after another."""
    from ..services import parallel_db

    def reader(path: str, read):
        def job(db: Session):
            try:
                b = db.get(Business, business_id)
                out = read(db, b) if b is not None else None
                st = STAMPS.get(path)
                if out and b is not None and st:
                    try:
                        at = st(db, b)
                        if at:
                            out = {**out, "updated": at.isoformat()}
                    except Exception:  # noqa: BLE001 - no date is better than a failed reading
                        db.rollback()
                return out
            except Exception:  # noqa: BLE001 - one page's reading must never hide the others
                db.rollback()
                return None
        return job
    paths = list(READERS)
    got = parallel_db.read([(reader(p, READERS[p]), "call") for p in paths])
    site = None
    try:
        from ..db import SessionLocal  # noqa: PLC0415
        with SessionLocal() as sdb:
            sb = sdb.get(Business, business_id)
            site = _site_totals(sdb, sb) if sb is not None else None
    except Exception:  # noqa: BLE001 - the totals are extra: the sidebar works without them
        site = None
    return {"items": {p: g for p, g in zip(paths, got) if g}, "site": site}


def _refresh(business_id: int) -> None:
    try:
        out = _compute(business_id)
        with _lock:
            _KEPT[business_id] = (time.monotonic(), out)
    except Exception:  # noqa: BLE001
        pass
    finally:
        with _lock:
            _refreshing.discard(business_id)


@router.get("")
def sidebar_health(b: Business = Depends(get_business)) -> dict[str, Any]:
    """Answered from the last reading (a minute old at most, or half an hour old while a new one is worked out behind it): the sidebar asks on every page."""
    now = time.monotonic()
    with _lock:
        hit = _KEPT.get(b.id)
    if hit and now - hit[0] < FRESH:
        return hit[1]
    if hit and now - hit[0] < STALE:
        with _lock:
            start = b.id not in _refreshing
            _refreshing.add(b.id)
        if start:
            threading.Thread(target=_refresh, args=(b.id,), daemon=True, name=f"sidebar-health-{b.id}").start()
        return hit[1]
    out = _compute(b.id)
    with _lock:
        _KEPT[b.id] = (now, out)
    return out
