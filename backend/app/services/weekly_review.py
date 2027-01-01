"""The operator's weekly review: for each project, where it stands on the SEO journey, what the autopilot did, what waits for a person, what failed, and what moved since last week.

Everything is read from the project's own records (journey, autopilot runs, approval queues, scheduled jobs, rank checks, links, indexing). A figure that is not measured is None and the page says
"not measured". A snapshot of the headline figures is kept each week (inside the project's SEO autopilot record) so that "since last week" is a real comparison, never an estimate.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import Integer, func, select
from sqlalchemy.orm import Session

from ..db import release_connection
from ..models import AgentTask, Business, IndexPage, Keyword, Schedule, SiteChange, SocialPost
from .task_kinds import DECISION

logger = logging.getLogger("seo.weekly_review")
SNAP_EVERY_DAYS = 6
KEEP = 12


def _now() -> datetime:
    return datetime.now(timezone.utc)


def headline(db: Session, b: Business) -> dict[str, Any]:
    """The few figures a week is judged by. None = not measured."""
    kws = list(db.execute(select(Keyword.rank, Keyword.rank_checked_at).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))))
    ranked = [r for r, _ in kws if r]
    out: dict[str, Any] = {"tracked_keywords": len(kws), "ranking_keywords": len(ranked), "top10": sum(1 for r in ranked if r <= 10), "avg_position": round(sum(ranked) / len(ranked), 1) if ranked else None,
                           "backlinks": None, "referring_domains": None, "indexed_pages": None, "pages_known": None, "organic_clicks_28d": None}
    try:
        from ..backlinks import hub
        if hub.own_domain(db, b.id):
            c = hub.counts(db, b)
            out["backlinks"], out["referring_domains"] = c["backlinks"], c["referring_domains"]
    except Exception:  # noqa: BLE001
        pass
    n, ok = db.execute(select(func.count(IndexPage.id), func.sum(func.cast(IndexPage.g_state == "indexed", Integer))).where(IndexPage.business_id == b.id)).one()
    if n:
        out["pages_known"], out["indexed_pages"] = int(n), int(ok or 0)
    try:
        from ..backlinks.overview import _gsc_clicks_of, _gsc_context
        ctx = _gsc_context(db, b)  # reads `db` for the connected account and property
        release_connection(db)  # the context is read: no connection is held while Search Console answers on a cache miss
        out["organic_clicks_28d"] = _gsc_clicks_of(ctx)
    except Exception:  # noqa: BLE001
        pass
    return out


def _snapshot(db: Session, b: Business, now_vals: dict[str, Any]) -> dict[str, Any] | None:
    """Keeps this week's figures once every SNAP_EVERY_DAYS days and answers the newest snapshot that is at least that old (None while there is none)."""
    cur = dict(b.seo_autopilot or {})
    snaps = list(cur.get("snapshots") or [])
    cut = (_now() - timedelta(days=SNAP_EVERY_DAYS)).isoformat()
    older = [s for s in snaps if s["at"] <= cut]
    if not snaps or snaps[0]["at"] <= cut:
        snaps.insert(0, {"at": _now().isoformat(), "v": now_vals})
        cur["snapshots"] = snaps[:KEEP]
        b.seo_autopilot = cur
        db.add(b)
        db.commit()
    return older[0] if older else None


def history(b: Business, now_vals: dict[str, Any]) -> list[dict[str, Any]]:
    """The saved weekly figures, oldest first, ending with today's: what the inline progress charts draw. Only real snapshots, never filled in."""
    snaps = list((b.seo_autopilot or {}).get("snapshots") or [])
    pts = [{"at": s["at"], "v": s.get("v") or {}} for s in reversed(snaps)]
    pts.append({"at": _now().isoformat(), "v": now_vals})
    return pts


def project(db: Session, b: Business) -> dict[str, Any]:
    from . import flow, seo_autopilot
    j = flow.evaluate(db, b)
    st = seo_autopilot.settings(b)
    now = headline(db, b)
    before = _snapshot(db, b, now)
    moves = {}
    if before:
        for k, v in now.items():
            p = before["v"].get(k)
            moves[k] = None if v is None or p is None else round(v - p, 1)
    week_ago = _now() - timedelta(days=7)
    # six counts in ONE query (each count on its own is a round trip to the database)
    cnt = lambda q: q.scalar_subquery()  # noqa: E731
    row = db.execute(select(
        cnt(select(func.count(AgentTask.id)).where(AgentTask.business_id == b.id, AgentTask.kind == "keyword_add", AgentTask.status == "pending")),
        cnt(select(func.count(AgentTask.id)).where(AgentTask.business_id == b.id, AgentTask.kind.in_(("gbp_post", "review_reply", "profile_edit", "gbp_photo")), AgentTask.status == "pending", DECISION)),
        cnt(select(func.count(SiteChange.id)).where(SiteChange.business_id == b.id, SiteChange.status.in_(("pending", "manual")))),
        cnt(select(func.count(SocialPost.id)).where(SocialPost.business_id == b.id, SocialPost.status == "draft")),
        cnt(select(func.count(SocialPost.id)).where(SocialPost.business_id == b.id, SocialPost.status == "posted", SocialPost.posted_at >= week_ago)),
        cnt(select(func.count(SiteChange.id)).where(SiteChange.business_id == b.id, SiteChange.status == "verified", SiteChange.verified_at >= week_ago)),
    )).one()
    waiting = {"keywords": int(row[0] or 0), "google_posts": int(row[1] or 0), "website_changes": int(row[2] or 0), "social_posts": int(row[3] or 0)}
    published, applied = int(row[4] or 0), int(row[5] or 0)
    problems = []
    last = st.get("last_run") or {}
    for s in last.get("steps") or []:
        if s.get("status") == "failed":
            problems.append({"what": f"Autopilot: {s['label']}", "why": s.get("note"), "to": f"/seo-autopilot"})
    for c in db.scalars(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.status == "failed").order_by(SiteChange.id.desc()).limit(30)):
        if len([p for p in problems if p["what"].startswith("Website change not working")]) >= 5:
            break
        later = db.scalar(select(SiteChange.id).where(SiteChange.business_id == b.id, SiteChange.url == c.url, SiteChange.id > c.id, SiteChange.status.in_(("applied", "verified", "pending", "manual"))).limit(1))
        if later:  # a newer attempt for the same page went through (or is waiting): the old failure is history, not a problem
            continue
        problems.append({"what": f"Website change not working: {c.url}", "why": c.note, "to": "/seo-autopilot"})
    for p in db.scalars(select(SocialPost).where(SocialPost.business_id == b.id, SocialPost.status == "failed", SocialPost.updated_at >= week_ago).limit(5)):
        problems.append({"what": f"{p.network} post failed", "why": p.error, "to": "/seo-autopilot"})
    for s in db.scalars(select(Schedule).where(Schedule.business_id == b.id, Schedule.last_status == "failed")):
        problems.append({"what": f"Scheduled job failed: {s.job}", "why": s.last_error, "to": "/seo-autopilot"})
    if not st["enabled"]:
        problems.append({"what": "The SEO autopilot is off", "why": "Nothing runs on its own for this project.", "to": "/seo-autopilot"})
    return {"id": b.id, "name": b.name, "website": b.website, "autopilot_on": st["enabled"], "stage": j.get("stage"), "done": j["done"], "total": j["total"], "next": j.get("next"),
            "last_run_at": last.get("at"), "did": [s["label"] for s in (last.get("steps") or []) if s.get("status") == "done"], "waiting": waiting, "waiting_total": sum(waiting.values()),
            "problems": problems, "now": now, "history": history(b, now), "moved": moves, "compared_with": before["at"] if before else None, "week": {"website_changes_confirmed": applied, "social_posts_published": published},
            "rhythm_due": [r["title"] for r in j.get("rhythm", []) if r.get("due") and r.get("unlocked")]}


def digest_text(p: dict[str, Any]) -> tuple[str, str]:
    """The weekly email for one project: plain text."""
    lines = [f"{p['name']}: {p['stage']} ({p['done']} of {p['total']} journey steps done)", ""]
    n = p["now"]
    fmt = lambda v: "not measured" if v is None else v  # noqa: E731
    lines += ["This week:", f"- Tracked keywords: {n['tracked_keywords']}, ranking: {n['ranking_keywords']}, in the top 10: {n['top10']}, average position: {fmt(n['avg_position'])}",
              f"- Backlinks: {fmt(n['backlinks'])} from {fmt(n['referring_domains'])} sites", f"- Pages indexed in Google: {fmt(n['indexed_pages'])} of {fmt(n['pages_known'])}",
              f"- Google clicks, last 28 days: {fmt(n['organic_clicks_28d'])}", f"- Website changes confirmed live: {p['week']['website_changes_confirmed']}; social posts published: {p['week']['social_posts_published']}", ""]
    if p["did"]:
        lines += ["The autopilot did: " + ", ".join(p["did"]), ""]
    if p["waiting_total"]:
        w = p["waiting"]
        lines += [f"Waiting for you: {w['keywords']} keywords, {w['website_changes']} website changes, {w['social_posts']} social posts, {w['google_posts']} Google items.", ""]
    if p["problems"]:
        lines += ["Needs attention:"] + [f"- {x['what']}" + (f": {x['why']}" if x.get("why") else "") for x in p["problems"][:8]] + [""]
    return f"Weekly SEO review: {p['name']}", "\n".join(lines)


def send_digest(db: Session, b: Business) -> int:
    from .notify import send_email
    to = [e for e in ((b.seo_autopilot or {}).get("digest_to") or []) if e]
    if not to:
        return 0
    subject, body = digest_text(project(db, b))
    return sum(1 for e in to if send_email(e, subject, body))
