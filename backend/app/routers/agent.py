"""AI agent: the approval queue, activity log and playbook."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import User, current_user, require_admin
from ..db import get_db
from ..deps import get_business, my_business_ids, owned_business
from ..models import ActivityLog, AgentTask, Business, Review
from ..schemas import DecisionIn, PlaybookIn
from ..serialize import row, rows
from ..services import activity as activity_log, agent, copilot, preflight
from ..services.playbook import get_playbook
from ..services.task_kinds import DECISION, GMB_KINDS

router = APIRouter(tags=["agent"])


def _scope(db: Session, user: User, q, col, business_id: int | None = None):
    """Limit a query to one of the user's projects (404 if it is not theirs), or to all of theirs."""
    if business_id:
        owned_business(db, user, business_id)
        return q.where(col == business_id)
    ids = my_business_ids(db, user)
    return q if ids is None else q.where(col.in_(ids))




@router.get("/tasks/counts")
def task_counts(business_id: int | None = None, agents: str | None = None, decisions: bool = False, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """How many tasks there are in each status. The list is loaded in slabs, so its length is no longer the total."""
    q = select(AgentTask.status, func.count(AgentTask.id)).group_by(AgentTask.status)
    q = _scope(db, user, q, AgentTask.business_id, business_id)
    if agents:
        q = q.where(AgentTask.agent.in_(agents.split(",")))
    if decisions:
        q = q.where(DECISION)
    return {s: n for s, n in db.execute(q).all()}


@router.get("/tasks")
def list_tasks(status: str | None = "pending", business_id: int | None = None, agents: str | None = None, decisions: bool = False, offset: int = 0, limit: int = 300, db: Session = Depends(get_db), user: User = Depends(current_user)):
    q = select(AgentTask).order_by(AgentTask.created_at.desc()).offset(max(0, offset)).limit(max(1, min(limit, 300)))
    if status:
        q = q.where(AgentTask.status == status)
    q = _scope(db, user, q, AgentTask.business_id, business_id)
    if agents:  # e.g. "gbp,review": only those assistants' tasks
        q = q.where(AgentTask.agent.in_(agents.split(",")))
    if decisions:  # only what can really be approved, not the findings of an audit
        q = q.where(DECISION)
    found = list(db.scalars(q))
    # Tasks planned before drafts existed get the rule-based draft (no AI call here, so the list stays fast).
    missing = [t for t in found if t.status == "pending" and not (t.detail or {}).get("draft")]
    for t in missing:
        copilot.draft_for(db, db.get(Business, t.business_id), t, use_ai=False)
    if missing:
        db.commit()
    out = rows(found)
    guards: dict[int, preflight.Guard] = {}
    for t, r in zip(found, out):  # what goes to Google carries its risk as it is now, not as it was when it was written
        if t.kind in GMB_KINDS and t.status in ("pending", "scheduled", "failed") and not (t.kind == "profile_edit" and (t.detail or {}).get("source") != "autopilot"):
            guard = guards.get(t.business_id) or guards.setdefault(t.business_id, preflight.Guard(db, db.get(Business, t.business_id)))
            r["risk"], r["risk_why"] = guard.risk(t)
            if t.kind == "review_reply" and (rev := db.get(Review, (t.detail or {}).get("review_id"))) is not None:
                r["review"] = {"author": rev.author, "rating": rev.rating, "text": rev.body}  # a reply is judged beside its review
    return out


class FollowUpIn(BaseModel):
    kind: Literal["website_fix", "profile_edit"]
    title: str = Field(min_length=3, max_length=300)
    fix: str = Field(default="", max_length=1000)
    code: str = Field(default="", max_length=60)
    impact: Literal["High", "Medium", "Low"] = "Medium"


@router.post("/businesses/{business_id}/tasks", status_code=201)
def add_follow_ups(body: list[FollowUpIn], b: Business = Depends(get_business), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Fixes found outside the app while onboarding (on the business's website or Google profile), added to the
    to-do list so they are followed up. A task already pending with the same title is not added twice."""
    pending = {t.title for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.status == "pending"))}
    added = []
    for f in body[:20]:
        if f.title in pending:
            continue
        t = AgentTask(business_id=b.id, agent="gbp" if f.kind == "profile_edit" else "audit", kind=f.kind, title=f.title, impact=f.impact,
                      detail={"fix": f.fix, "code": f.code, "source": "onboarding"}, requires_approval=True)
        db.add(t)
        db.flush()
        copilot.draft_for(db, b, t, use_ai=False)
        pending.add(f.title)
        added.append(t)
    if added:
        activity_log.log(db, user.name, "Onboarding follow-ups", b.id, added=len(added), titles=[t.title for t in added])
    db.commit()
    return {"added": len(added), "tasks": rows(added)}


@router.post("/tasks/approve-low-risk")
def approve_low_risk(business_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Approve every pending task the copilot rated low risk (text and markup fixes, thank-you replies).
    Profile edits never count as low risk, so they always wait for a person."""
    q = _scope(db, user, select(AgentTask).where(AgentTask.status == "pending"), AgentTask.business_id, business_id)
    done = [agent.decide(db, t, True, user.name) for t in db.scalars(q).all() if (t.detail or {}).get("risk") == "low" and not (t.detail or {}).get("risk_flags") and t.kind not in agent.ALWAYS_ASK]
    return {"approved": len(done), "tasks": rows(done)}


class BulkIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=200)
    action: Literal["approve", "reject"]


@router.post("/tasks/bulk")
def bulk(body: BulkIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Approve or reject several pending changes at once. Profile edits can't be approved in bulk: they always wait for a person."""
    done, skipped = [], 0
    for t in db.scalars(_scope(db, user, select(AgentTask).where(AgentTask.id.in_(body.ids), AgentTask.status == "pending"), AgentTask.business_id)):
        if body.action == "approve" and t.kind in agent.ALWAYS_ASK:
            skipped += 1
            continue
        done.append(agent.decide(db, t, body.action == "approve", user.name))
    return {"done": len(done), "skipped": skipped, "action": body.action}


@router.post("/tasks/triage")
def triage(business_id: int | None = None, approve_low_risk: bool = False, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Clean the queue: close the changes the latest audit no longer reports (fixed), reject exact duplicates, and
    rank what is left by impact and age. With approve_low_risk, the changes rated low risk are approved too."""
    from ..services import audits as audit_service  # noqa: PLC0415

    q = _scope(db, user, select(Business), Business.id, business_id)
    resolved = duplicates = 0
    for b in db.scalars(q):
        latest = audit_service.latest(db, b)
        done = [a for a in latest.values() if a and a.status == "done"]
        if done:
            resolved += agent.reconcile(db, b, [i for a in done for i in (a.issues or [])], [a.kind for a in done])
        seen: dict[tuple, AgentTask] = {}
        for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.status == "pending").order_by(AgentTask.created_at.desc())):
            key = (t.kind, " ".join(t.title.lower().split()))
            if key in seen:
                t.status, t.result = "rejected", {"note": "Duplicate of a newer change.", "by": "triage"}
                duplicates += 1
            else:
                seen[key] = t
    db.commit()
    pending = list(db.scalars(_scope(db, user, select(AgentTask).where(AgentTask.status == "pending"), AgentTask.business_id, business_id)))
    weight = {"High": 3, "Medium": 2, "Low": 1}
    ranked = sorted(pending, key=lambda t: (-weight.get(t.impact, 1), t.created_at))
    approved = 0
    if approve_low_risk:
        approved = len([agent.decide(db, t, True, user.name) for t in pending if (t.detail or {}).get("risk") == "low" and not (t.detail or {}).get("risk_flags") and t.kind not in agent.ALWAYS_ASK])
    activity_log.log(db, user.name, "tasks_triaged", business_id, resolved=resolved, duplicates=duplicates, approved=approved)
    db.commit()
    return {"resolved": resolved, "duplicates_rejected": duplicates, "approved_low_risk": approved, "remaining": len(pending) - approved,
            "top": [{"id": t.id, "title": t.title, "impact": t.impact, "business_id": t.business_id} for t in ranked[:10]]}


@router.post("/tasks/{task_id}/redraft")
def redraft(task_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Draft the change again (with AI when it's set up)."""
    t = _task(db, task_id, user)
    copilot.draft_for(db, db.get(Business, t.business_id), t)
    db.commit()
    return row(t)


def _task(db: Session, task_id: int, user: User) -> AgentTask:
    t = db.get(AgentTask, task_id)
    if not t:
        raise HTTPException(404, "Task not found")
    owned_business(db, user, t.business_id)
    if t.status != "pending":
        raise HTTPException(409, f"Task is already {t.status}")
    return t


@router.post("/tasks/{task_id}/approve")
def approve(task_id: int, body: DecisionIn | None = None, db: Session = Depends(get_db), user: User = Depends(current_user)):
    from ..services.autopilot import AutopilotError
    t = _task(db, task_id, user)
    try:
        return row(agent.decide(db, t, True, user.name))
    except AutopilotError as exc:
        raise HTTPException(409, str(exc)) from exc


@router.post("/tasks/{task_id}/reject")
def reject(task_id: int, body: DecisionIn | None = None, db: Session = Depends(get_db), user: User = Depends(current_user)):
    t = agent.decide(db, _task(db, task_id, user), False, user.name)
    if body and body.note:  # read by the AI before it writes the next one for this project
        from ..services import lessons
        lessons.keep(t, body.note)
        db.commit()
    return row(t)


@router.get("/activity")
def activity(business_id: int | None = None, limit: int = 100, since: str | None = None, until: str | None = None, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """The activity log, newest first. `since` and `until` (YYYY-MM-DD, until is exclusive) cut it to a period, e.g. one month."""
    q = select(ActivityLog).order_by(ActivityLog.created_at.desc())
    from datetime import datetime, timezone
    for raw, op in ((since, "ge"), (until, "lt")):
        if raw:
            try:
                d = datetime.fromisoformat(raw[:10]).replace(tzinfo=timezone.utc)
            except ValueError:
                raise HTTPException(422, "Use dates like 2026-11-01.")
            q = q.where(ActivityLog.created_at >= d if op == "ge" else ActivityLog.created_at < d)
    q = q.limit(min(limit, 1000))
    q = _scope(db, user, q, ActivityLog.business_id, business_id)
    return rows(db.scalars(q))


@router.get("/playbook")
def read_playbook(db: Session = Depends(get_db), user: User = Depends(current_user)):
    out = row(get_playbook(db))
    return out if user.is_admin else {**out, "learnt": []}  # old notes name the reviewers and items of every owner's projects; the new ones stay with their project (services/lessons.py)


@router.put("/playbook")
def write_playbook(body: PlaybookIn, db: Session = Depends(get_db), user: User = Depends(require_admin)):
    pb = get_playbook(db)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(pb, k, v)
    db.commit()
    return row(pb)
