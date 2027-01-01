"""Tasks for the Google Business Profile on one page: what waits for approval, what is left to do, what goes out by itself and what was done.

GET /businesses/{id}/gbp/tasks

The profile and keyword tasks are worked out from the profile as it is now, so they leave the list by themselves once the work is on the profile. The audit's saved tasks
("Services listed (0 of 5+)") are left out: they repeat the same points with the numbers of the day the audit ran. Decisions go through the autopilot routes, own tasks through the work plan.
"""
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_business
from ..models import AgentTask, Business, WorkItem
from ..services import audits, autopilot, preflight
from ..services.profile_score import score_profile
from ..services.task_kinds import DECISION
from .autopilot import _item
from .gbp_ai import _uses
from .gbp_local_seo import _EDIT, checklist, keyword_plan

router = APIRouter(prefix="/businesses/{business_id}/gbp", tags=["gbp-tasks"])

DONE_DAYS = 30
MAX_KEYWORDS = 8
# The live checklist has these with today's numbers
_COVERED = {"chk:gmb-review-requests", "chk:gmb-photos", "chk:gmb-reply-reviews"}
_LINKS = {"chk:gmb-logo-cover": "/media-management", "chk:gmb-nap": "/off-page-seo/citations", "chk:gmb-hours": f"{_EDIT}&step=location"}
_AREAS = ("gmb", "reviews")


def _iso(d: Any) -> str | None:
    return d.isoformat() if d else None


def _next_step(r: dict[str, Any]) -> tuple[str, str, str] | None:
    """(what to do, why, where) for one keyword: where it is offered first, then where it is talked about."""
    if not r["services"]:
        return "Add it as a service", "No service on your profile has these words. Add it only if you offer it.", f"{_EDIT}&step=services"
    if not r["posts"]:
        return "Write a post about it", "None of your posts is about this yet.", f"/google-posts?topic={quote(r['keyword'])}"
    if not r["description"]:
        return "Mention it in the description", f"Your description does not have: {', '.join(r['missing'])}." if r["missing"] else "Your description does not have these words.", "/gmb-profile/ai"
    if not r["reviews"]:
        return "Get more reviews", "No review has these words yet. Customers often name what they came for by themselves; Google does not allow asking them to.", "/reviews?tab=requests"
    return None


def keyword_tasks(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One next step for each real search, tracked ones first. Two searches with the same meaning are one task; ideas nobody has searched yet are left out."""
    order = {"tracked": 0, "google": 1, "looked_up": 2}
    out, seen = [], set()
    for r in sorted((r for r in rows if r["group"] in order), key=lambda r: (order[r["group"]], -(r.get("impressions") or 0), r["used"])):
        meaning, step = frozenset(r["service_words"]), _next_step(r)
        if not meaning or meaning in seen or not step:
            continue
        seen.add(meaning)
        out.append({"keyword": r["keyword"], "title": step[0], "why": step[1], "to": step[2], "group": r["group"], "impressions": r.get("impressions"), "below": r.get("below"), "maps": r["maps"], "used": r["used"]})
    return out[:MAX_KEYWORDS]


def _searches(text: str, rows: list[dict[str, Any]]) -> list[str]:
    """The searches a prepared text has the words of, one for each meaning: real searches before ideas."""
    found, by = {}, {r["keyword"]: r for r in rows}
    for k in sorted(_uses(text, rows), key=lambda k: by[k]["group"] == "idea"):
        found.setdefault(frozenset(by[k]["service_words"]), k)
    return [k for m, k in found.items() if not any(m < other for other in found)]  # "rental shops" says nothing beside "lehenga on rent"


def _work(i: WorkItem) -> dict[str, Any]:
    d = i.detail or {}
    return {"id": i.id, "title": i.title, "how": d.get("how") or "", "why": d.get("why") or "", "to": _LINKS.get(i.key, _EDIT if i.key.startswith("chk:") else None), "status": i.status, "own": i.source == "manual",
            "due": _iso(i.due_date) if i.source == "manual" else None, "at": _iso(i.completed_at), "verified": bool(i.verified), "note": i.note}


@router.get("/tasks")
def show(b: Business = Depends(get_business), db: Session = Depends(get_db)):
    rows = keyword_plan(b, db)["rows"]
    stats = audits.profile_stats(db, b)
    score = score_profile(b, stats)
    since = datetime.now(timezone.utc) - timedelta(days=DONE_DAYS)

    decisions, guard = [], preflight.Guard(db, b)
    q = select(AgentTask).where(AgentTask.business_id == b.id, DECISION, AgentTask.status.in_(("pending", "scheduled", "failed", "unknown"))).order_by(AgentTask.id.desc())  # the same items GMB Automation counts
    for t in db.scalars(q):
        it = _item(db, b, t, guard)
        changes = it.get("changes") or {}
        text = " ".join([it.get("text") or "", it.get("headline") or "", str(changes.get("description") or ""), *[f"{s.get('name')} {s.get('description')}" for s in it.get("added_services") or [] if isinstance(s, dict)]])
        decisions.append(it | {"uses": _searches(text, rows)[:3]})
    late = "9999"
    by = {s: sorted((i for i in decisions if i["status"] == s), key=lambda i: i["publish_at"] or late) for s in ("pending", "scheduled", "failed", "unknown")}

    work = list(db.scalars(select(WorkItem).where(WorkItem.business_id == b.id, WorkItem.area.in_(_AREAS), WorkItem.source.in_(("manual", "checklist")), WorkItem.status != "carried").order_by(WorkItem.priority, WorkItem.id)))
    todo = [_work(i) for i in work if i.status in ("todo", "doing", "backlog") and i.key not in _COVERED]
    todo.sort(key=lambda x: (not x["own"], x["due"] or late))  # what a person wrote down comes first

    def recent(d: datetime | None) -> bool:
        return d is not None and (d if d.tzinfo else d.replace(tzinfo=timezone.utc)) >= since

    done = [{"id": i.id, "kind": "work", "title": i.title, "at": _iso(i.completed_at or i.updated_at), "status": i.status, "by": "Confirmed by a check" if i.verified else None, "can_reopen": not i.verified, "url": None}
            for i in work if i.status in ("done", "skipped") and recent(i.completed_at or i.updated_at)]
    for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind.in_(autopilot.GATED_KINDS), AgentTask.status == "applied", AgentTask.applied_at >= since)):
        done.append({"id": t.id, "kind": t.kind, "title": t.title, "at": _iso(t.applied_at), "status": "done", "by": t.decided_by, "can_reopen": False, "url": (t.result or {}).get("url")})
    done.sort(key=lambda x: x["at"] or "", reverse=True)

    profile = checklist(b, stats, score.items)
    keywords = keyword_tasks(rows)
    return {"approve": by["pending"], "scheduled": by["scheduled"], "failed": by["failed"], "checking": by["unknown"], "profile": profile, "keywords": keywords, "work": todo, "done": done[:60],
            "score": score.score, "points": round(sum(c["points"] for c in profile)), "days": DONE_DAYS,
            "counts": {"todo": len(profile) + len(keywords) + len(todo), "approve": len(by["pending"]), "low": sum(i["risk"] == "low" for i in by["pending"]), "high": sum(i["risk"] == "high" for i in by["pending"]), "checking": len(by["unknown"]), "scheduled": len(by["scheduled"]), "failed": len(by["failed"]), "done": sum(1 for x in done if x["status"] == "done")}}
