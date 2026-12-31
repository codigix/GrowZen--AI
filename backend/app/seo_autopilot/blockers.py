"""What is holding the SEO automation back for one project, read from the project's own data (nothing guessed): website changes that cannot be applied by the software and why,
a written blog article that is not published, audit problems the code fixer cannot handle, and steps of the last run that skipped their work with a reason.
Each line says who has to act: you, a developer, or nobody (it clears by itself)."""
from __future__ import annotations

import re
from collections import Counter
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business, SiteChange


def _reason(note: str | None) -> str:
    n = re.sub(r"\s+", " ", (note or "").strip())
    n = re.sub(r"^Not applied:\s*", "", n)
    return n[:170] or "No reason was recorded."


def collect(db: Session, b: Business) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    rows = list(db.scalars(select(SiteChange).where(SiteChange.business_id == b.id, SiteChange.status.in_(("manual", "failed"))).order_by(SiteChange.id.desc()).limit(300)))
    newest: dict[str, SiteChange] = {}
    for c in rows:  # the newest row per page: an older failure that a later change fixed is not a blocker
        newest.setdefault(c.url, c)
    later_ok = {u for u in newest if db.scalar(select(SiteChange.id).where(SiteChange.business_id == b.id, SiteChange.url == u, SiteChange.id > newest[u].id, SiteChange.status.in_(("applied", "verified"))).limit(1))}
    groups: dict[tuple[str, str], list[str]] = {}
    for u, c in newest.items():
        if u not in later_ok:
            groups.setdefault((c.status, _reason(c.note)), []).append(u)
    for (status, why), urls in sorted(groups.items(), key=lambda kv: -len(kv[1])):
        out.append({"key": f"changes:{status}:{abs(hash(why)) % 10**6}", "title": f"{len(urls)} website change{'s' if len(urls) != 1 else ''} {('could not be applied' if status == 'failed' else ('needs a person' if len(urls) == 1 else 'need a person'))}", "why": why,
                    "who": "you or a developer" if status == "manual" else "retry", "examples": [re.sub(r"^https?://[^/]+", "", x) or "/" for x in urls[:3]]})
    try:
        from ..services import blog_agent
        for a in blog_agent._mine(db, b):
            if a.status == "completed" and not blog_agent._published(a):
                w, warn = blog_agent._words(a), len(a.warnings or [])
                problems = ([f"{w} words (needs {blog_agent.MIN_WORDS}+)"] if w < blog_agent.MIN_WORDS else []) + ([f"{warn} warnings (the limit is {blog_agent.MAX_WARNINGS})"] if warn > blog_agent.MAX_WARNINGS else [])
                out.append({"key": f"blog:{a.id}", "title": f"“{a.title or a.keyword}” is written but not published", "why": ("It has " + " and ".join(problems) + ". " if problems else "") + "No new article starts until this one is published or removed.", "who": "you", "examples": []})
    except Exception:  # noqa: BLE001 - the list is a help, never an error
        db.rollback()
    try:
        from . import fix_agent
        stuck = [p for p in fix_agent.plan(db, b) if not p["can_fix"] and not p["done"]]
        for p in stuck[:6]:
            out.append({"key": f"code:{p['code']}", "title": p["title"], "why": p["why_not"] or "Needs a developer.", "who": "a developer", "examples": []})
    except Exception:  # noqa: BLE001
        db.rollback()
    last = {s.get("action"): s for s in (((b.seo_autopilot or {}).get("last_run") or {}).get("steps") or [])}
    for key, label in (("ai_pages", "Answers for AI search"), ("link_building", "Backlink outreach")):
        s = last.get(key) or {}
        n = (s.get("note") or "")
        if s.get("status") == "skipped" or re.search(r"no public contact|already has its own|left alone", n):
            out.append({"key": f"step:{key}", "title": f"{label}: skipped in the last run", "why": re.sub(r"\s+", " ", n)[:220], "who": "nobody (clears by itself) or a developer", "examples": []})
    return out
