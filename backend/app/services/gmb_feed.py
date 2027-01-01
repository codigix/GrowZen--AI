"""What happened on one Google profile, newest first, in plain sentences: the runs and their steps, what was written, approved, sent or refused. Read from the activity log."""
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import ActivityLog, AgentTask, Business
from . import autopilot as ap

KIND = {"gbp_post": "Post", "gbp_photo": "Photo", "review_reply": "Review reply", "profile_edit": "Profile change", "keyword_add": "Search"}
STEP = {"sync": "Read Google", "audit": "Checked the profile", "maps": "Read Maps positions", "areas": "Looked at your areas", "competitors": "Compared competitors", "citations": "Checked citations", "website": "Read the website", "drafts": "Wrote what is missing", "photos": "Looked for missing photos", "ask": "Looked whom to ask for a review", "report": "Prepared the report"}
TONE = {"ok": "ok", "waiting": "wait", "failed": "bad"}
TASK = {"task_approved": ("ok", "Approved"), "task_rejected": ("info", "Rejected"), "task_applied": ("ok", "Done on Google"), "task_failed": ("bad", "Could not be sent"), "autopilot_scheduled": ("ok", "Approved"),
        "auto_approved": ("ok", "Approved by your rule"), "autopilot_unscheduled": ("info", "Taken back"), "autopilot_moved": ("info", "Moved to another day"), "task_needs_approval_again": ("wait", "Needs approval again"), "task_blocked": ("bad", "Held back"),
        "task_outcome_unknown": ("wait", "Google did not answer, checking")}
OTHER = ("gmb_run", "gmb_step", "post_drafted", "post_created", "post_picture_changed", "keywords_followed", "autopilot_settings", "gmb_strategy_changed", "draft_blocked", "gbp_sync_failed", "gbp_synced", "review_customers_added", "review_requests_changed")


def _line(a: ActivityLog, t: AgentTask | None) -> tuple[str, str, str | None] | None:
    """tone, title, detail"""
    d = a.detail or {}
    if a.action in TASK:
        kind = t.kind if t else d.get("kind")
        if kind not in ap.GATED_KINDS:
            return None  # another department's task
        tone, word = TASK[a.action]
        if a.action == "task_applied" and kind == "keyword_add":
            word = "Now followed"
        return tone, f"{word}: {KIND[kind].lower()}", str(d.get("why") or d.get("error") or (t.title if t else d.get("title") or ""))[:160] or None
    if a.action == "gmb_run":
        n = len(d.get("plan") or [])
        return "info", "Automatic run started" if a.actor == "automatic" else "Run started", f"{n} step{'s' if n != 1 else ''}"
    if a.action == "gmb_step":
        return TONE.get(d.get("status"), "info"), STEP.get(d.get("step"), "Step"), d.get("note")
    if a.action == "gbp_synced":
        return None if a.actor == "automatic" else ("ok", "Read Google", None)  # the automatic one is a step already
    if a.action == "autopilot_settings":
        return "info", "Sending paused" if d.get("paused") else "Automation is on" if d.get("enabled") else "Automation switched off", "Settings saved"
    if a.action == "gmb_strategy_changed":
        return ("info", "Opening hours confirmed", None) if d.get("confirm") == "open24" else ("info", "Areas the map does not know left out", None) if d.get("confirm") else ("info", "Areas or searches chosen", ", ".join(d.get("searches") or [])[:160] or None)
    if a.action == "review_customers_added":
        return "ok", f"{d.get('added')} customer{'s' if d.get('added') != 1 else ''} added to ask for a review", None
    if a.action == "review_requests_changed":
        return "info", "Review requests switched off" if d.get("on") is False else "Review requests switched on" if d.get("on") else "Review request message or timing changed", None
    if a.action == "keywords_followed":
        words = d.get("keywords") or []
        return "info", f"Following {len(words)} new search{'es' if len(words) != 1 else ''}", ", ".join(words)[:160]
    return {"post_drafted": ("info", "Post written", None), "post_created": ("info", "Post written", None), "post_picture_changed": ("info", "Picture changed for a post", None), "draft_blocked": ("wait", "A draft was not used", d.get("why")),
            "gbp_sync_failed": ("bad", "Google could not be read", d.get("error"))}.get(a.action)


def feed(db: Session, b: Business, limit: int = 30) -> list[dict[str, Any]]:
    rows = list(db.scalars(select(ActivityLog).where(ActivityLog.business_id == b.id, ActivityLog.action.in_((*TASK, *OTHER))).order_by(ActivityLog.id.desc()).limit(limit * 2)))
    ids = {a.detail.get("task_id") for a in rows if a.action in TASK and a.detail and a.detail.get("task_id")}
    tasks = {t.id: t for t in db.scalars(select(AgentTask).where(AgentTask.id.in_(ids)))} if ids else {}
    out: list[dict[str, Any]] = []
    for a in rows:
        line = _line(a, tasks.get((a.detail or {}).get("task_id")))
        if line is None:
            continue
        by = None if a.actor in ("automatic", "assistant", "scheduler", "autopilot") or a.actor.startswith("scheduled:") else a.actor.removeprefix("auto: ")
        out.append({"id": str(a.id), "at": ap._iso(a.created_at), "tone": line[0], "title": line[1], "text": line[2], "by": by})
        d = a.detail or {}
        if a.action == "gmb_run" and d.get("ended"):
            res = [r.get("status") for r in (d.get("results") or {}).values()]
            bad, wait = res.count("failed"), res.count("waiting")
            text = ", ".join(x for x in (f"{res.count('ok')} done", f"{wait} need you" if wait else "", f"{bad} did not finish" if bad else "") if x)
            out.append({"id": f"{a.id}e", "at": d["ended"], "tone": "bad" if bad else "wait" if wait else "ok", "title": "Run stopped" if d.get("state") == "stopped" else "Run finished", "text": text, "by": None})
    return sorted(out, key=lambda x: datetime.fromisoformat(x["at"]), reverse=True)[:limit]
