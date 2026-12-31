"""Why the owner rejected earlier drafts, given to the AI the next time it writes the same kind of text for the same project.
The reason stays on the rejected item itself, so it belongs to one project only and is never shown to, or used for, another."""
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AgentTask


def keep(task: AgentTask, note: str | None) -> None:
    """Save the reason on the rejected item. The caller commits."""
    if words := " ".join((note or "").split())[:300]:
        task.detail = {**(task.detail or {}), "reject_note": words}


def recent(db: Session, business_id: int, kind: str | None = None, limit: int = 5) -> list[dict[str, Any]]:
    """The newest reasons of this project, each one once."""
    reason = AgentTask.detail["reject_note"].as_string()
    q = select(AgentTask.id, AgentTask.kind, AgentTask.title, AgentTask.decided_by, AgentTask.decided_at, reason).where(AgentTask.business_id == business_id, AgentTask.status == "rejected", reason.is_not(None))
    if kind:
        q = q.where(AgentTask.kind == kind)
    out: list[dict[str, Any]] = []
    for tid, of, title, by, at, note in db.execute(q.order_by(AgentTask.decided_at.desc(), AgentTask.id.desc()).limit(40)):
        if all(note.lower() != x["note"].lower() for x in out):
            out.append({"id": tid, "kind": of, "title": title, "note": note, "by": by, "at": at.isoformat() if at else None})
        if len(out) >= limit:
            break
    return out


def for_prompt(db: Session, business_id: int, kind: str) -> str:
    """The lines to add to a prompt; empty when nothing was rejected with a reason."""
    rows = recent(db, business_id, kind)
    return "\n\nThe owner rejected earlier drafts for these reasons. Do not repeat them (the rules above still apply):\n" + "\n".join(f"- {x['note']}" for x in rows) if rows else ""
