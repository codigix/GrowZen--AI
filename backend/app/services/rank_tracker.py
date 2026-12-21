"""Day-by-day position tracking from Google Search Console, per keyword and per page.

Search Console gives a position for every day a page was shown for a search. This reads the last 90 days with the date as a dimension (it can fill the history at once,
because Google keeps it), and saves one row per tracked keyword per day (KeywordRankLog) and one per page per day (PageRankLog). A day with no row means the page was not
shown for that search that day: it is "not measured", never a made-up number. Search Console data is 2 to 3 days late, so the newest day is about 3 days back."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business, Keyword, KeywordRankLog, PageRankLog
from . import google_rank, gsc, gsc_access, market


def _norm_url(u: str) -> str:
    p = urlsplit(u)
    return f"{p.scheme}://{p.netloc}{p.path.rstrip('/') or '/'}"


def sync(db: Session, b: Business, days: int = 90) -> dict[str, Any]:
    host = google_rank.host_of(b.website)
    if not host:
        raise google_rank.RankCheckError("Add the project's website first.")
    state, message, sc, site = gsc_access.search_console(db, b, host)
    if state != "ok":
        raise google_rank.RankCheckError(message)
    end = date.today() - timedelta(days=gsc.LAG_DAYS)
    start = end - timedelta(days=days - 1)
    rows = sc.query(site, gsc._body(start, end, ["date", "query", "page"], 25000, market.serp_country(b)))
    kws = {google_rank.norm(k.keyword): k.keyword for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True)))}
    per_kw: dict[tuple[str, str], dict] = defaultdict(lambda: {"imp": 0.0, "px": 0.0, "clicks": 0, "pages": defaultdict(float)})
    per_page: dict[tuple[str, str], dict] = defaultdict(lambda: {"imp": 0.0, "px": 0.0, "clicks": 0, "queries": defaultdict(float)})
    for r in rows:
        day, q, page = (r.get("keys") or ["", "", ""])[:3]
        imp, pos, clk = float(r.get("impressions") or 0), float(r.get("position") or 0), int(r.get("clicks") or 0)
        if imp <= 0:
            continue
        if google_rank.norm(q) in kws:
            d = per_kw[(day, kws[google_rank.norm(q)])]
            d["imp"] += imp; d["px"] += pos * imp; d["clicks"] += clk; d["pages"][page] += imp
        d = per_page[(day, _norm_url(page))]
        d["imp"] += imp; d["px"] += pos * imp; d["clicks"] += clk; d["queries"][q] += imp
    n_kw = n_pg = 0
    for (day, kw), d in per_kw.items():
        pos = round(d["px"] / d["imp"], 1)
        dt = date.fromisoformat(day)
        row = db.scalar(select(KeywordRankLog).where(KeywordRankLog.business_id == b.id, KeywordRankLog.keyword == kw, KeywordRankLog.day == dt))
        pages = sorted(d["pages"], key=lambda x: -d["pages"][x])
        vals = {"rank": max(1, round(pos)), "position": pos, "clicks": d["clicks"], "impressions": int(d["imp"]), "url": pages[0], "own_urls": pages[:10], "source": "search_console"}
        if row is None:
            db.add(KeywordRankLog(business_id=b.id, keyword=kw, day=dt, **vals))
        else:
            for k, v in vals.items():
                setattr(row, k, v)
        n_kw += 1
    for (day, url), d in per_page.items():
        dt = date.fromisoformat(day)
        top = max(d["queries"], key=lambda x: d["queries"][x])
        vals = {"position": round(d["px"] / d["imp"], 1), "clicks": d["clicks"], "impressions": int(d["imp"]), "queries": len(d["queries"]), "top_query": top[:255]}
        row = db.scalar(select(PageRankLog).where(PageRankLog.business_id == b.id, PageRankLog.url == url, PageRankLog.day == dt))
        if row is None:
            db.add(PageRankLog(business_id=b.id, url=url, day=dt, **vals))
        else:
            for k, v in vals.items():
                setattr(row, k, v)
        n_pg += 1
    # the keyword's current rank: its newest measured day
    for kw in kws.values():
        k = db.scalar(select(Keyword).where(Keyword.business_id == b.id, Keyword.keyword == kw))
        logs = list(db.scalars(select(KeywordRankLog).where(KeywordRankLog.business_id == b.id, KeywordRankLog.keyword == kw, KeywordRankLog.rank.is_not(None)).order_by(KeywordRankLog.day.desc()).limit(2)))
        if k is not None and logs:
            k.rank, k.prev_rank, k.rank_checked_at = logs[0].rank, (logs[1].rank if len(logs) > 1 else k.prev_rank), logs[0].day
    db.commit()
    return {"keyword_days": n_kw, "page_days": n_pg, "from": start.isoformat(), "to": end.isoformat(), "keywords": len(kws), "newest": max((d for d, _ in per_page), default=None)}


def _series(rows: list, field: str, days: int, upto: date) -> list[dict[str, Any]]:
    by = {r.day: getattr(r, field) for r in rows}
    return [{"day": (upto - timedelta(days=i)).isoformat(), "v": by.get(upto - timedelta(days=i))} for i in range(days - 1, -1, -1)]


def overview(db: Session, b: Business, days: int = 30) -> dict[str, Any]:
    """What the rankings page shows: every tracked keyword and every page with its latest measured position, the change, and its daily line. Only real rows; a gap is a gap."""
    today = date.today()
    since = today - timedelta(days=days + 30)
    klogs: dict[str, list] = defaultdict(list)
    for r in db.scalars(select(KeywordRankLog).where(KeywordRankLog.business_id == b.id, KeywordRankLog.day >= since).order_by(KeywordRankLog.day)):
        klogs[r.keyword].append(r)
    plogs: dict[str, list] = defaultdict(list)
    for r in db.scalars(select(PageRankLog).where(PageRankLog.business_id == b.id, PageRankLog.day >= since).order_by(PageRankLog.day)):
        plogs[r.url].append(r)
    keywords = []
    for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True)).order_by(Keyword.id)):
        rows = [r for r in klogs.get(k.keyword, []) if r.position is not None or r.rank is not None]
        last = rows[-1] if rows else None
        prev = rows[-2] if len(rows) > 1 else None
        pos = (last.position if last and last.position is not None else (last.rank if last else None))
        ppos = (prev.position if prev and prev.position is not None else (prev.rank if prev else None))
        keywords.append({"keyword": k.keyword, "url": k.target_url, "role": k.role, "position": pos, "day": last.day.isoformat() if last else None,
                         "change": round(ppos - pos, 1) if pos is not None and ppos is not None else None,
                         "best": min((r.position if r.position is not None else r.rank) for r in rows) if rows else None,
                         "impressions": sum(r.impressions or 0 for r in rows[-28:]), "clicks": sum(r.clicks or 0 for r in rows[-28:]),
                         "line": _series([r for r in rows], "position", days, today)})
    pages = []
    for url, rows in plogs.items():
        last = rows[-1]
        prev = rows[-2] if len(rows) > 1 else None
        recent = [r for r in rows if r.day > today - timedelta(days=28)]
        pages.append({"url": url, "path": urlsplit(url).path or "/", "position": last.position, "day": last.day.isoformat(), "change": round(prev.position - last.position, 1) if prev and prev.position and last.position else None,
                      "impressions": sum(r.impressions or 0 for r in recent), "clicks": sum(r.clicks or 0 for r in recent), "top_query": last.top_query,
                      "keywords": sum(1 for k in keywords if k["url"] and _norm_url(k["url"]) == url), "line": _series(rows, "position", days, today)})
    keywords.sort(key=lambda x: (x["position"] is None, x["position"] or 0))
    pages.sort(key=lambda x: -x["impressions"])
    newest = max([k["day"] for k in keywords if k["day"]] + [p["day"] for p in pages], default=None)
    return {"keywords": keywords, "pages": pages, "newest": newest, "days": days, "note": "Positions come from Google Search Console and are 2 to 3 days late. An empty day means the page was not shown for that search that day."}
